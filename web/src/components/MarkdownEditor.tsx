import {forwardRef,useEffect,useImperativeHandle,useRef,useState} from 'react';
import {EditorContent,NodeViewWrapper,ReactNodeViewRenderer,useEditor,type NodeViewProps} from '@tiptap/react';
import {Slice} from '@tiptap/pm/model';
import {TextSelection} from '@tiptap/pm/state';
import type {EditorView} from '@tiptap/pm/view';
import type {SyncaMessage} from '../api/client';
import {OwnedMarkdownImage} from './MarkdownImage';
import {markdownToEditor,editorToMarkdown,type EditorNode} from '../markdown/editorDocument';
import {editorExtensions,OwnedImage,moveImage} from '../markdown/editorExtensions';
import './MarkdownEditor.css';
import {NoteSearch,noteSearchKey} from '../markdown/editorSearch';
import {imageInsertion} from '../utils/imageGeometry';
import {searchOverlayTop} from '../utils/searchOverlayPlacement';
import {useTranslation} from 'react-i18next';
import {GripVertical,X} from 'lucide-react';
import {deleteOwnedImage} from '../utils/editorImageActions';
import {closeHistory} from '@tiptap/pm/history';

export interface MarkdownEditorHandle {chooseImages:()=>void;setSearch:(text:string)=>boolean;moveSearch:(delta:number)=>void;clearSearch:()=>void}
interface Props {
 value:string;
 onChange:(source:string)=>void;
 onImages:(files:File[])=>Promise<SyncaMessage[]>;
 onError:(error:unknown)=>void;
 disabled?:boolean;
 label:string;
 placeholder:string;
 onSearchState?:(state:{total:number;index:number})=>void;
 onCompositionChange?:(active:boolean)=>void;
}
type DropTarget={row:number;mode:'inside'|'before'|'after';index:number;element:HTMLElement;lineLeft?:number};

function imageDropTarget(view:EditorView,event:DragEvent):DropTarget|null {
 const element=(event.target as Element|null)?.closest<HTMLElement>('[data-image-row]');
 if(!element||!view.dom.contains(element)){
  const at=view.posAtCoords({left:event.clientX,top:event.clientY});if(!at)return null;
  const resolved=view.state.doc.resolve(at.pos);if(!resolved.depth)return null;
  const row=resolved.before(1),block=view.nodeDOM(row);if(!(block instanceof HTMLElement))return null;
  const rect=block.getBoundingClientRect();return {row,mode:event.clientY<rect.top+rect.height/2?'before':'after',index:0,element:block};
 }
 const rect=element.getBoundingClientRect();
 const edge=Math.min(24,rect.height*.2);
 const mode=event.clientY<rect.top+edge?'before':event.clientY>rect.bottom-edge?'after':'inside';
 const children=[...element.querySelectorAll<HTMLElement>('[data-scratch-image]')];
 const {index,left}=imageInsertion(children.map(child=>child.getBoundingClientRect()),event.clientX);
 const row=view.posAtDOM(element,0)-1,at=view.state.doc.resolve(row);
 if(mode!=='inside'&&Array.from({length:at.depth},(_,i)=>at.node(i+1).type.name).some(n=>n==='tableCell'||n==='tableHeader')){
  const outer=view.nodeDOM(at.before(1));if(outer instanceof HTMLElement)return {row:at.before(1),mode,index:0,element:outer};
 }
 return {row,mode,index,element,lineLeft:left-rect.left};
}

export const MarkdownEditor=forwardRef<MarkdownEditorHandle,Props>(function MarkdownEditor(props,ref){
 const {t}=useTranslation();
 const latest=useRef(props);latest.current=props;
 const lastEmitted=useRef(props.value);
 const [compositionEpoch,setCompositionEpoch]=useState(0);
 const [initialDocument]=useState(()=>markdownToEditor(props.value));
 const dragged=useRef<number|null>(null);
 const dropElement=useRef<HTMLElement|null>(null);
 const uploads=useRef(new Set<{pos:number}>());
 const fileInput=useRef<HTMLInputElement>(null);
 const clearDrop=()=>{dropElement.current?.removeAttribute('data-drop');dropElement.current?.style.removeProperty('--drop-left');dropElement.current=null;};
 function ImageView({node,getPos,editor}:NodeViewProps){
  const remove=()=>{
   const from=getPos();if(from===undefined||!editor.isEditable)return;
   const tr=deleteOwnedImage(closeHistory(editor.state.tr),from);
   if(tr){editor.view.dispatch(tr);editor.view.dispatch(closeHistory(editor.state.tr));editor.view.focus();}
  };
  return <NodeViewWrapper as="div" data-scratch-image="" draggable={false} onDragStartCapture={(event:React.DragEvent)=>{
   if(!(event.target instanceof Element)||!event.target.closest('.image-drag-handle')){event.preventDefault();return;}
   dragged.current=getPos()??null;editor.view.dom.setAttribute('data-image-dragging','true');event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('application/x-synca-image','move');
   event.dataTransfer.setDragImage(event.currentTarget as HTMLElement,12,12);
  }} onDragEnd={()=>{dragged.current=null;clearDrop();editor.view.dom.removeAttribute('data-image-dragging');}} contentEditable={false}>
   <OwnedMarkdownImage node={{type:'image',url:String(node.attrs.src),alt:String(node.attrs.alt),source:'▧'}}/>
   <button type="button" className="image-delete-button" disabled={!editor.isEditable} aria-label={t('scratch.image_delete')} title={t('scratch.image_delete')} onPointerDown={event=>event.stopPropagation()} onClick={event=>{event.stopPropagation();remove();}}><X size={16}/></button>
   <button type="button" className="image-drag-handle" data-drag-handle="" draggable={editor.isEditable} disabled={!editor.isEditable} aria-label={t('scratch.image_drag')} title={t('scratch.image_drag')} onKeyDown={event=>{
    if(!event.altKey||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();event.stopPropagation();const from=getPos();if(from===undefined)return;
    const at=editor.state.doc.resolve(from),index=at.index(),mode=event.key==='ArrowUp'?'before':event.key==='ArrowDown'?'after':'inside';
    const tr=moveImage(closeHistory(editor.state.tr),from,at.before(),mode,event.key==='ArrowLeft'?Math.max(0,index-1):index+2);if(tr)editor.view.dispatch(tr);
   }}><GripVertical size={16}/></button>
  </NodeViewWrapper>;
 }
 const editor=useEditor({
  extensions:[...editorExtensions(t('message_task.label')).map(extension=>extension.name==='ownedImage'?OwnedImage.extend({addNodeView(){return ReactNodeViewRenderer(ImageView);}}):extension),NoteSearch],
  content:initialDocument,
  editable:!props.disabled,
  editorProps:{
   attributes:{class:'message-markdown scratch-editor',role:'textbox','aria-multiline':'true','aria-label':props.label,'data-placeholder':props.placeholder,spellcheck:'true'},
   handlePaste:(view,event)=>{
    if(view.state.selection.$from.parent.type.spec.code)return false;
    const position=view.state.selection.$from;
    const inCell=Array.from({length:position.depth},(_,index)=>position.node(index+1).type.name).some(name=>name==='tableCell'||name==='tableHeader');
    if(inCell){const text=event.clipboardData?.getData('text/plain');if(text){view.dispatch(view.state.tr.insertText(text).scrollIntoView());return true;}}
    const files=[...(event.clipboardData?.files??[])].filter(f=>f.type.startsWith('image/'));
    if(files.length){void upload(files);return true;}
    const text=event.clipboardData?.getData('text/plain');
    if(text&&/(^|\n)(#{1,6} |[-*>] |\d+\. |```|\|)|\*\*|!\[/.test(text)){
     const content=editor?.schema.nodeFromJSON(markdownToEditor(text));
     if(content){editor?.view.dispatch(editor.state.tr.replaceSelection(new Slice(content.content,0,0)).scrollIntoView());return true;}
    }
    return false;
   },
   handleKeyDown:(view,event)=>{
    const at=view.state.selection.$from;
    if(event.key==='Enter'&&!event.metaKey&&!event.ctrlKey&&Array.from({length:at.depth},(_,i)=>at.node(i+1).type.name).some(n=>n==='tableCell'||n==='tableHeader')){view.dispatch(view.state.tr.insertText('\n'));return true;}
    return false;
   },
   handleClick:(view,pos,event)=>{
    if(!(event.target instanceof HTMLInputElement)||event.target.type!=='checkbox')return false;
    const at=view.state.doc.resolve(pos);
    for(let d=at.depth;d>0;d--)if(at.node(d).type.name==='listItem'&&typeof at.node(d).attrs.checked==='boolean'){
     event.preventDefault();view.dispatch(view.state.tr.setNodeMarkup(at.before(d),undefined,{...at.node(d).attrs,checked:!at.node(d).attrs.checked}));return true;
    }
    return false;
   },
   handleDOMEvents:{compositionstart:()=>{latest.current.onCompositionChange?.(true);return false;},compositionend:()=>{setTimeout(()=>{if(!editor?.isDestroyed){latest.current.onCompositionChange?.(false);setCompositionEpoch(value=>value+1);}},0);return false;},dragover:(view,event)=>{
    if(dragged.current===null)return false;
    const target=imageDropTarget(view,event);if(target){event.preventDefault();if(dropElement.current!==target.element)clearDrop();target.element.setAttribute('data-drop',target.mode);if(target.mode==='inside')target.element.style.setProperty('--drop-left',`${target.lineLeft??0}px`);dropElement.current=target.element;return true;}return false;
   },dragleave:(view,event)=>{if(event.relatedTarget instanceof Node&&view.dom.contains(event.relatedTarget))return false;const box=view.dom.getBoundingClientRect();if(event.clientX<=box.left||event.clientX>=box.right||event.clientY<=box.top||event.clientY>=box.bottom)clearDrop();return false;},dragend:(view)=>{clearDrop();dragged.current=null;view.dom.removeAttribute('data-image-dragging');return false;}},
   handleDrop:(view,event)=>{
    clearDrop();view.dom.removeAttribute('data-image-dragging');const files=[...(event.dataTransfer?.files??[])].filter(f=>f.type.startsWith('image/'));
    if(files.length){const at=view.posAtCoords({left:event.clientX,top:event.clientY});if(at)view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at.pos))));void upload(files);return true;}
    const from=dragged.current;dragged.current=null;
    if(from===null)return false;
    const target=imageDropTarget(view,event);
    if(target){const tr=moveImage(view.state.tr,from,target.row,target.mode,target.index);if(tr)view.dispatch(tr);return true;}
    return true;
   },
  },
  onTransaction:({transaction,editor})=>{
   for(const pending of uploads.current)pending.pos=transaction.mapping.map(pending.pos,1);
   if(transaction.docChanged||transaction.getMeta(noteSearchKey)){
    const state=noteSearchKey.getState(editor.state);
    if(state)latest.current.onSearchState?.({total:state.matches.length,index:state.index});
   }
  },
  onCreate:({editor})=>{editor.view.dom.dataset.empty=String(editor.isEmpty);},
  onUpdate:({editor})=>{
   editor.view.dom.dataset.empty=String(editor.isEmpty);
   try{const value=editorToMarkdown(editor.getJSON() as EditorNode);lastEmitted.current=value;latest.current.onChange(value);}catch(error){latest.current.onError(error);}
  },
 });
 async function upload(files:File[]){
  if(!editor||editor.isDestroyed||latest.current.disabled)return;
  const at=editor.state.selection.$to;
  const inCell=Array.from({length:at.depth},(_,i)=>at.node(i+1).type.name).some(n=>n==='tableCell'||n==='tableHeader');
  const pending={pos:inCell?at.after(1):editor.state.selection.to};uploads.current.add(pending);
  try{
   const assets=await latest.current.onImages(files);
   if(editor.isDestroyed||!assets.length)return;
   const chain=editor.chain();if(!latest.current.disabled)chain.focus();chain.insertContentAt(Math.min(pending.pos,editor.state.doc.content.size),{type:'imageRow',content:assets.map(asset=>({type:'ownedImage',attrs:{src:`synca-image:${asset.id}`,alt:asset.fileName??'',title:null}}))}).run();
  }catch(error){if(!editor.isDestroyed)latest.current.onError(error);}finally{uploads.current.delete(pending);}
 }
 const revealMatch=()=>requestAnimationFrame(()=>{
  if(!editor||editor.isDestroyed)return;
  const scope=editor.view.dom.closest('.scratchpad'),overlay=scope?.querySelector<HTMLElement>('.scratch-searchbar'),scroller=scope?.querySelector<HTMLElement>('.scratch-content');
  overlay?.style.removeProperty('top');
  const match=editor.view.dom.querySelector<HTMLElement>('.note-match-current');if(!match)return;
  match.scrollIntoView({block:'nearest',inline:'nearest'});
  if(overlay&&scroller&&scope){
   const box=match.getBoundingClientRect(),cover=overlay.getBoundingClientRect();
   if(box.top<cover.bottom+8&&box.bottom>cover.top&&box.right>cover.left&&box.left<cover.right)scroller.scrollTop-=cover.bottom+8-box.top;
   // At scrollTop=0 there is no room to reveal a first-line match by scrolling.
   const top=searchOverlayTop(match.getBoundingClientRect(),overlay.getBoundingClientRect(),scope.getBoundingClientRect());
   if(top!==null)overlay.style.top=`${top}px`;
  }
 });
 useImperativeHandle(ref,()=>({
  chooseImages:()=>fileInput.current?.click(),
  setSearch:(query:string)=>{
   if(!editor||editor.isDestroyed)return false;
   editor.view.dispatch(editor.state.tr.setMeta(noteSearchKey,{query,index:0}).setMeta('skipTrailingNode',true));revealMatch();return true;
  },
  moveSearch:(delta:number)=>{
   if(!editor||editor.isDestroyed)return;
   const state=noteSearchKey.getState(editor.state);if(!state?.matches.length)return;
   editor.view.dispatch(editor.state.tr.setMeta(noteSearchKey,{index:state.index+delta}).setMeta('skipTrailingNode',true));revealMatch();
  },
  clearSearch:()=>{
   if(!editor||editor.isDestroyed)return;
   editor.view.dispatch(editor.state.tr.setMeta(noteSearchKey,{query:''}).setMeta('skipTrailingNode',true));editor.view.dom.focus({preventScroll:true});
  },
 }),[editor]);
 useEffect(()=>{if(editor)editor.setEditable(!props.disabled,false);},[editor,props.disabled]);
 useEffect(()=>{
  if(!editor||props.value===lastEmitted.current)return;
  // Acknowledge local saves without resetting selection/history; only remote changes replace content.
  if(editor.view.composing)return;
  lastEmitted.current=props.value;editor.chain().setContent(markdownToEditor(props.value),{emitUpdate:false}).setMeta('addToHistory',false).run();editor.view.dom.dataset.empty=String(editor.isEmpty);
 },[editor,props.value,compositionEpoch]);
 return <div className="scratch-editor-surface"><EditorContent editor={editor}/><input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={event=>{void upload([...event.target.files??[]]);event.target.value='';}}/></div>;
});
