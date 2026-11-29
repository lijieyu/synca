import {forwardRef,useEffect,useImperativeHandle,useRef} from 'react';
import {EditorContent,NodeViewWrapper,ReactNodeViewRenderer,useEditor,type NodeViewProps} from '@tiptap/react';
import {Slice} from '@tiptap/pm/model';
import {TextSelection} from '@tiptap/pm/state';
import type {EditorView} from '@tiptap/pm/view';
import type {SyncaMessage} from '../api/client';
import {OwnedMarkdownImage} from './MarkdownImage';
import {markdownToEditor,editorToMarkdown,type EditorNode} from '../markdown/editorDocument';
import {editorExtensions,OwnedImage,moveImage} from '../markdown/editorExtensions';
import './MarkdownEditor.css';
import {useTranslation} from 'react-i18next';

export interface MarkdownEditorHandle {chooseImages:()=>void;focusMatch:(text:string)=>void}
interface Props {
 value:string;
 onChange:(source:string)=>void;
 onImages:(files:File[])=>Promise<SyncaMessage[]>;
 onError:(error:unknown)=>void;
 disabled?:boolean;
 label:string;
 placeholder:string;
 onCompositionChange?:(active:boolean)=>void;
}
type DropTarget={row:number;mode:'inside'|'before'|'after';index:number;element:HTMLElement};

function imageDropTarget(view:EditorView,event:DragEvent):DropTarget|null {
 const element=(event.target as Element|null)?.closest<HTMLElement>('[data-image-row]');
 if(!element||!view.dom.contains(element))return null;
 const rect=element.getBoundingClientRect();
 const edge=Math.min(24,rect.height*.2);
 const mode=event.clientY<rect.top+edge?'before':event.clientY>rect.bottom-edge?'after':'inside';
 const children=[...element.querySelectorAll<HTMLElement>('[data-scratch-image]')];
 let index=children.findIndex(child=>{const r=child.getBoundingClientRect();return event.clientX<r.left+r.width/2;});
 if(index<0)index=children.length;
 return {row:view.posAtDOM(element,0)-1,mode,index,element};
}

export const MarkdownEditor=forwardRef<MarkdownEditorHandle,Props>(function MarkdownEditor(props,ref){
 const {t}=useTranslation();
 const latest=useRef(props);latest.current=props;
 const lastEmitted=useRef(props.value);
 const dragged=useRef<number|null>(null);
 const dropElement=useRef<HTMLElement|null>(null);
 const uploads=useRef(new Set<{pos:number}>());
 const fileInput=useRef<HTMLInputElement>(null);
 const clearDrop=()=>{dropElement.current?.removeAttribute('data-drop');dropElement.current=null;};
 function ImageView({node,getPos,editor}:NodeViewProps){
  const lift=()=>{
   const from=getPos();if(from===undefined)return;
   const resolved=editor.state.doc.resolve(from);
   if(resolved.parent.childCount<=1)return;
   const tr=moveImage(editor.state.tr,from,resolved.before(),'after',0);if(tr)editor.view.dispatch(tr);
  };
  return <NodeViewWrapper as="div" data-scratch-image="" data-drag-handle="" draggable onDragStartCapture={(event:React.DragEvent)=>{
   dragged.current=getPos()??null;event.dataTransfer.setData('application/x-synca-image','move');
  }} onDragEnd={()=>{dragged.current=null;clearDrop();}} contentEditable={false}>
   <OwnedMarkdownImage node={{type:'image',url:String(node.attrs.src),alt:String(node.attrs.alt),source:'▧'}}/>
   <button type="button" className="image-row-break" aria-label={t('scratch.image_separate_row')} onClick={lift} title={t('scratch.image_separate_row')}>↵</button>
  </NodeViewWrapper>;
 }
 const editor=useEditor({
  extensions:editorExtensions(t('message_task.label')).map(extension=>extension.name==='ownedImage'?OwnedImage.extend({addNodeView(){return ReactNodeViewRenderer(ImageView);}}):extension),
  content:markdownToEditor(props.value),
  editable:!props.disabled,
  editorProps:{
   attributes:{class:'message-markdown scratch-editor',role:'textbox','aria-multiline':'true','aria-label':props.label,'data-placeholder':props.placeholder,spellcheck:'true'},
   handlePaste:(_view,event)=>{
    const files=[...(event.clipboardData?.files??[])].filter(f=>f.type.startsWith('image/'));
    if(files.length){void upload(files);return true;}
    const text=event.clipboardData?.getData('text/plain');
    if(text&&/(^|\n)(#{1,6} |[-*>] |\d+\. |```|\|)|\*\*|!\[/.test(text)){
     const content=editor?.schema.nodeFromJSON(markdownToEditor(text));
     if(content){editor?.view.dispatch(editor.state.tr.replaceSelection(new Slice(content.content,0,0)).scrollIntoView());return true;}
    }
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
   handleDOMEvents:{compositionstart:()=>{latest.current.onCompositionChange?.(true);return false;},compositionend:()=>{setTimeout(()=>latest.current.onCompositionChange?.(false),0);return false;},dragover:(view,event)=>{
    clearDrop();if(dragged.current===null)return false;
    const target=imageDropTarget(view,event);if(target){event.preventDefault();target.element.setAttribute('data-drop',target.mode);dropElement.current=target.element;}return false;
   },dragleave:()=>{clearDrop();return false;},dragend:()=>{clearDrop();dragged.current=null;return false;}},
   handleDrop:(view,event)=>{
    clearDrop();const files=[...(event.dataTransfer?.files??[])].filter(f=>f.type.startsWith('image/'));
    if(files.length){const at=view.posAtCoords({left:event.clientX,top:event.clientY});if(at)view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at.pos))));void upload(files);return true;}
    const from=dragged.current;dragged.current=null;
    if(from===null)return false;
    const target=imageDropTarget(view,event);
    if(target){const tr=moveImage(view.state.tr,from,target.row,target.mode,target.index);if(tr)view.dispatch(tr);return true;}
    const at=view.posAtCoords({left:event.clientX,top:event.clientY});
    if(at){const resolved=view.state.doc.resolve(at.pos);if(resolved.depth>0){const tr=moveImage(view.state.tr,from,resolved.before(1),'after',0);if(tr)view.dispatch(tr);}}
    return true;
   },
  },
  onTransaction:({transaction})=>{for(const pending of uploads.current)pending.pos=transaction.mapping.map(pending.pos,1);},
  onCreate:({editor})=>{editor.view.dom.dataset.empty=String(editor.isEmpty);},
  onUpdate:({editor})=>{
   editor.view.dom.dataset.empty=String(editor.isEmpty);
   try{const value=editorToMarkdown(editor.getJSON() as EditorNode);lastEmitted.current=value;latest.current.onChange(value);}catch(error){latest.current.onError(error);}
  },
 });
 async function upload(files:File[]){
  if(!editor||editor.isDestroyed||latest.current.disabled)return;
  const pending={pos:editor.state.selection.to};uploads.current.add(pending);
  try{
   const assets=await latest.current.onImages(files);
   if(editor.isDestroyed||!assets.length)return;
   const chain=editor.chain();if(!latest.current.disabled)chain.focus();chain.insertContentAt(Math.min(pending.pos,editor.state.doc.content.size),{type:'imageRow',content:assets.map(asset=>({type:'ownedImage',attrs:{src:`synca-image:${asset.id}`,alt:asset.fileName??'',title:null}}))}).run();
  }catch(error){if(!editor.isDestroyed)latest.current.onError(error);}finally{uploads.current.delete(pending);}
 }
 useImperativeHandle(ref,()=>({chooseImages:()=>fileInput.current?.click(),focusMatch:(text:string)=>{
  if(!editor||!text)return;let plain='';const positions:number[]=[];
  editor.state.doc.descendants((node,pos)=>{
   if(node.isBlock&&plain&&!plain.endsWith('\n')){plain+='\n';positions.push(pos);}
   if(node.isText){plain+=node.text;for(let i=0;i<(node.text?.length??0);i++)positions.push(pos+i);}
  });
  const index=plain.toLocaleLowerCase().indexOf(text.toLocaleLowerCase());
  if(index>=0){editor.commands.setTextSelection({from:positions[index],to:positions[index+text.length-1]+1});editor.commands.scrollIntoView();editor.commands.focus();}
 }}),[editor]);
 useEffect(()=>{if(editor)editor.setEditable(!props.disabled,false);},[editor,props.disabled]);
 useEffect(()=>{
  if(!editor||props.value===lastEmitted.current)return;
  // Acknowledge local saves without resetting selection/history; only remote changes replace content.
  if(editor.view.composing)return;
  lastEmitted.current=props.value;editor.chain().setContent(markdownToEditor(props.value),{emitUpdate:false}).setMeta('addToHistory',false).run();editor.view.dom.dataset.empty=String(editor.isEmpty);
 },[editor,props.value]);
 return <div className="scratch-editor-surface"><EditorContent editor={editor}/><input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={event=>{void upload([...event.target.files??[]]);event.target.value='';}}/></div>;
});
