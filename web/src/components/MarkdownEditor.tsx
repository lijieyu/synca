import {FormatToolbar} from './FormatToolbar';
import {NoteStatistics} from './NoteStatistics';
import {NoteContextMenu} from './NoteContextMenu';
import {createPortal} from 'react-dom';
import {imageRowDrop} from '../utils/imageDropTarget';
import {forwardRef,useEffect,useLayoutEffect,useImperativeHandle,useRef,useState} from 'react';
import {EditorContent,NodeViewWrapper,ReactNodeViewRenderer,useEditor,type NodeViewProps} from '@tiptap/react';
import {Slice} from '@tiptap/pm/model';
import {TextSelection} from '@tiptap/pm/state';
import type {EditorView} from '@tiptap/pm/view';
import type {SyncaMessage} from '../api/client';
import {OwnedMarkdownImage} from './MarkdownImage';
import {markdownToEditor,editorToMarkdown,type EditorNode} from '../markdown/editorDocument';
import {editorExtensions,OwnedImage,moveImage} from '../markdown/editorExtensions';
import {noteLinkEvents} from '../markdown/noteLinks';
import './MarkdownEditor.css';
import {NoteSearch,noteSearchKey} from '../markdown/editorSearch';
import {imageInsertion} from '../utils/imageGeometry';
import {searchOverlayTop} from '../utils/searchOverlayPlacement';
import {useTranslation} from 'react-i18next';
import {GripVertical,Trash2} from 'lucide-react';
import {removeEditorImage} from '../utils/editorImageActions';
import {closeHistory} from '@tiptap/pm/history';
import {NotePlaceholder,isBlankNote} from '../markdown/notePlaceholder';

export interface MarkdownEditorHandle {chooseImages:()=>void;setSearch:(text:string)=>boolean;moveSearch:(delta:number)=>void;clearSearch:()=>void}
interface Props {
 value:string;
 onChange:(source:string)=>void;
 onImages:(files:File[])=>Promise<SyncaMessage[]>;
 onError:(error:unknown)=>void;
 disabled?:boolean;
 showStatistics?:boolean;
 showFormats?:boolean;
 formatHost?:HTMLElement|null;
 record?:{countId:string;overLimit:boolean;submit:()=>void};
 focusRequest?:number;
 label:string;
 placeholder:string;
 onSearchState?:(state:{total:number;index:number})=>void;
 onCompositionChange?:(active:boolean)=>void;
}
type DropTarget={row:number;mode:'inside'|'before'|'after';index:number;element:HTMLElement;lineLeft?:number};

function imageDropTarget(view:EditorView,event:{clientX:number;clientY:number}):DropTarget|null {
 const rows=[...view.dom.querySelectorAll<HTMLElement>('[data-image-row]')].filter(row=>{const cell=row.closest('td,th');if(!cell)return true;const bounds=cell.getBoundingClientRect();return event.clientX>=bounds.left&&event.clientX<=bounds.right;});
 const hit=imageRowDrop(rows.map(row=>row.getBoundingClientRect()),{x:event.clientX,y:event.clientY});
 if(!hit){
  const at=view.posAtCoords({left:event.clientX,top:event.clientY});if(!at)return null;
  const resolved=view.state.doc.resolve(at.pos);if(!resolved.depth)return null;
  const row=resolved.before(1),block=view.nodeDOM(row);if(!(block instanceof HTMLElement))return null;
  const rect=block.getBoundingClientRect();return {row,mode:event.clientY<rect.top+rect.height/2?'before':'after',index:0,element:block};
 }
 const element=rows[hit.row],rect=element.getBoundingClientRect(),mode=hit.mode;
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
 const headingLabel=useRef((level:number)=>t(`scratch.heading_placeholder.${level}`));
 headingLabel.current=level=>t(`scratch.heading_placeholder.${level}`);
 const latest=useRef(props);latest.current=props;
 const lastEmitted=useRef(props.value);
 const [compositionEpoch,setCompositionEpoch]=useState(0);
 const [initialDocument]=useState(()=>markdownToEditor(props.value));
 const dragged=useRef<number|null>(null);
 const dropIndicator=useRef<HTMLDivElement|null>(null);
 const dragGhost=useRef<HTMLElement|null>(null);
 const pointerCleanup=useRef<(()=>void)|null>(null);
 const suppressImageClick=useRef(false);
 const uploads=useRef(new Set<{pos:number}>());
 const fileInput=useRef<HTMLInputElement>(null);
 const linkDialog=useRef<()=>void>(null);
 const lastFocusRequest=useRef(0);
 const surface=useRef<HTMLDivElement>(null);
 const clearDrop=()=>{if(dropIndicator.current)dropIndicator.current.style.visibility='hidden';};
 const finishDrag=(reconcile=true)=>{const active=dragged.current!==null;dragged.current=null;pointerCleanup.current?.();pointerCleanup.current=null;surface.current?.querySelector('[data-image-dragging]')?.removeAttribute('data-image-dragging');document.body.removeAttribute('data-synca-image-dragging');clearDrop();dragGhost.current?.remove();dragGhost.current=null;if(active&&reconcile)setCompositionEpoch(value=>value+1);};
 const showDrop=(view:EditorView,target:DropTarget)=>{
  const indicator=dropIndicator.current;if(!indicator)return;
  const rect=target.element.getBoundingClientRect(),viewport=view.dom.closest('.scratch-content')?.getBoundingClientRect()??view.dom.getBoundingClientRect();
  const inside=target.mode==='inside';
  const top=inside?Math.max(rect.top,viewport.top+2):target.mode==='before'?rect.top-6:rect.bottom+6;
  const bottom=inside?Math.min(rect.bottom,viewport.bottom-2):top+3;
  if(top<viewport.top||bottom>viewport.bottom||bottom<=top){clearDrop();return;}
  const left=inside?Math.max(viewport.left+2,Math.min(rect.left+(target.lineLeft??0)-1.5,viewport.right-5)):Math.max(rect.left,viewport.left+2);
  Object.assign(indicator.style,{visibility:'visible',left:`${left}px`,top:`${top}px`,width:`${inside?3:Math.min(rect.right,viewport.right-2)-left}px`,height:`${inside?bottom-top:3}px`});
  indicator.dataset.mode=target.mode;
 };
 function ImageView({node,getPos,editor}:NodeViewProps){
  const remove=()=>removeEditorImage(editor.view,getPos());
  const dragHandle=<button type="button" className="image-drag-handle" draggable={false} disabled={!editor.isEditable} aria-label={t('scratch.image_drag')} title={t('scratch.image_drag')} onKeyDown={event=>{
   if(!event.altKey||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
   event.preventDefault();event.stopPropagation();const from=getPos();if(from===undefined)return;
   const at=editor.state.doc.resolve(from),index=at.index(),mode=event.key==='ArrowUp'?'before':event.key==='ArrowDown'?'after':'inside';
   const tr=moveImage(closeHistory(editor.state.tr),from,at.before(),mode,event.key==='ArrowLeft'?Math.max(0,index-1):index+2);if(tr)editor.view.dispatch(tr);
  }}><GripVertical size={16}/></button>;
  const deleteButton=<button type="button" className="image-delete-button" disabled={!editor.isEditable} aria-label={t('scratch.image_delete')} title={t('scratch.image_delete')} onPointerDown={event=>event.stopPropagation()} onClick={event=>{event.stopPropagation();remove();}}><Trash2 size={16}/></button>;
  return <NodeViewWrapper as="div" data-scratch-image="" draggable={false} onDragStartCapture={(event:React.DragEvent)=>event.preventDefault()} onPointerDownCapture={(event:React.PointerEvent)=>{
   if(event.button!==0||event.ctrlKey||event.pointerType==='touch'||!editor.isEditable||!(event.target instanceof Element)||!event.target.closest('.image-drag-handle,.markdown-owned-image'))return;
   const from=getPos();if(from===undefined)return;
   const image=event.currentTarget.querySelector('img');if(!image)return;
   event.preventDefault();event.stopPropagation();finishDrag(false);dragged.current=from;
   const view=editor.view,startX=event.clientX,startY=event.clientY,pointerId=event.pointerId,rect=image.getBoundingClientRect();
   let x=startX,y=startY,active=false,frame=0;
   document.body.setAttribute('data-synca-image-dragging','true');
   view.dom.setAttribute('data-image-dragging','true');
   const update=()=>{
    if(dragGhost.current)dragGhost.current.style.transform=`translate(${x-(startX-rect.left)}px,${y-(startY-rect.top)}px)`;
    const area=view.dom.closest('.scratch-content')?.getBoundingClientRect()??view.dom.getBoundingClientRect();
    if(x<area.left||x>area.right||y<area.top||y>area.bottom){clearDrop();return;}
    const target=imageDropTarget(view,{clientX:x,clientY:y});if(target)showDrop(view,target);else clearDrop();
   };
   const scroll=()=>{
    if(!active)return;
    const pane=view.dom.closest<HTMLElement>('.scratch-content');
    if(pane){const box=pane.getBoundingClientRect(),edge=32;
     if(x>=box.left&&x<=box.right&&y>=box.top&&y<=box.bottom){const delta=y<box.top+edge?-8:y>box.bottom-edge?8:0;if(delta){pane.scrollTop+=delta;update();}}
    }
    frame=requestAnimationFrame(scroll);
   };
   const move=(next:PointerEvent)=>{
    if(next.pointerId!==pointerId)return;
    if(!(next.buttons&1)){finishDrag();return;}
    next.preventDefault();x=next.clientX;y=next.clientY;
    if(!active&&Math.hypot(x-startX,y-startY)>=5){
     active=true;suppressImageClick.current=true;
     const clone=image.cloneNode(true) as HTMLImageElement;clone.removeAttribute('role');clone.removeAttribute('tabindex');clone.setAttribute('aria-hidden','true');clone.className='scratch-image-drag-ghost';
     Object.assign(clone.style,{width:`${rect.width}px`,height:`${rect.height}px`});document.body.appendChild(clone);dragGhost.current=clone;frame=requestAnimationFrame(scroll);
    }
    if(active)update();
   };
   const up=(next:PointerEvent)=>{
    if(next.pointerId!==pointerId)return;
    const source=dragged.current,area=view.dom.closest('.scratch-content')?.getBoundingClientRect()??view.dom.getBoundingClientRect();
    const inside=next.clientX>=area.left&&next.clientX<=area.right&&next.clientY>=area.top&&next.clientY<=area.bottom;
    const target=active&&inside?imageDropTarget(view,next):null;
    finishDrag();
    if(source!==null&&target){const tr=moveImage(closeHistory(view.state.tr),source,target.row,target.mode,target.index);if(tr){view.dispatch(tr);view.dispatch(closeHistory(view.state.tr));}}
   };
   const cancel=(next:PointerEvent)=>{if(next.pointerId===pointerId)finishDrag();};
   window.addEventListener('pointermove',move,{passive:false});window.addEventListener('pointerup',up);window.addEventListener('pointercancel',cancel);
   pointerCleanup.current=()=>{active=false;cancelAnimationFrame(frame);window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',cancel);};
  }} contentEditable={false}>
   <OwnedMarkdownImage node={{type:'image',url:String(node.attrs.src),alt:String(node.attrs.alt),source:'▧'}} controls={{draggable:editor.isEditable,before:dragHandle,after:deleteButton}}/>
  </NodeViewWrapper>;
 }

 const editor=useEditor({
  extensions:[...editorExtensions(t('message_task.label')).map(extension=>!props.record&&extension.name==='ownedImage'?OwnedImage.extend({addNodeView(){return ReactNodeViewRenderer(ImageView);}}):extension),NoteSearch,NotePlaceholder.configure({headingLabel:level=>headingLabel.current(level)})],
  content:initialDocument,
  editable:!props.disabled,
  editorProps:{
   attributes:{class:'message-markdown scratch-editor'+(props.record?' message-editor-input':''),...(props.record?{'data-initial-focus':'','aria-describedby':props.record.countId,'aria-invalid':String(props.record.overLimit)}:{}),role:'textbox','aria-multiline':'true','aria-label':props.label,'data-placeholder':props.placeholder,spellcheck:'true'},
   // Keep the default HTML clipboard payload; plain-text destinations receive Markdown.
   clipboardTextSerializer:slice=>{
    const content=slice.content.toJSON() as EditorNode[]|null;
    if(!content)return '';
    return editorToMarkdown({type:'doc',content:slice.content.firstChild?.isInline?[{type:'paragraph',content}]:content},{clipboard:true});
   },
   handlePaste:(view,event)=>{
    if(latest.current.record){
     const files=[...event.clipboardData?.files??[]].filter(file=>file.type.startsWith('image/'));
     if(files.length){
      void upload(files);
      const text=event.clipboardData?.getData('text/plain');
      if(text)view.dispatch(view.state.tr.insertText(text).scrollIntoView());
      return true;
     }
    }
    if(view.state.selection.$from.parent.type.spec.code)return false;
    // Let ProseMirror restore its own open slice instead of reparsing its Markdown
    // fallback as a whole document (which can change partial-list nesting).
    if(event.clipboardData?.getData('text/html').includes('data-pm-slice='))return false;
    const position=view.state.selection.$from;
    const inCell=Array.from({length:position.depth},(_,index)=>position.node(index+1).type.name).some(name=>name==='tableCell'||name==='tableHeader');
    if(inCell){const text=event.clipboardData?.getData('text/plain');if(text){view.dispatch(view.state.tr.insertText(text).scrollIntoView());return true;}}
    const files=[...(event.clipboardData?.files??[])].filter(f=>f.type.startsWith('image/'));
    if(files.length){void upload(files);return true;}
    const text=event.clipboardData?.getData('text/plain');
    if(text&&/(^|\n)(#{1,6} |[-+*>] |\d+\. |```|\|)|\*\*|!\[/.test(text)){
     const content=editor?.schema.nodeFromJSON(markdownToEditor(text));
     if(content){editor?.view.dispatch(editor.state.tr.replaceSelection(new Slice(content.content,0,0)).scrollIntoView());return true;}
    }
    return false;
   },
   handleKeyDown:(view,event)=>{
    if(latest.current.record&&event.key==='Enter'&&(event.metaKey||event.ctrlKey)){
     if(event.isComposing||view.composing||event.keyCode===229)return false;
     latest.current.record.submit();
     return true;
    }
    const at=view.state.selection.$from;
    if(event.key==='Enter'&&!event.metaKey&&!event.ctrlKey&&Array.from({length:at.depth},(_,i)=>at.node(i+1).type.name).some(n=>n==='tableCell'||n==='tableHeader')){view.dispatch(view.state.tr.insertText('\n'));return true;}
    return false;
   },
   handleClick:(view,pos,event)=>{
    if(!view.editable)return false;
    if(!(event.target instanceof HTMLInputElement)||event.target.type!=='checkbox')return false;
    const at=view.state.doc.resolve(pos);
    for(let d=at.depth;d>0;d--)if(at.node(d).type.name==='listItem'&&typeof at.node(d).attrs.checked==='boolean'){
     event.preventDefault();view.dispatch(view.state.tr.setNodeMarkup(at.before(d),undefined,{...at.node(d).attrs,checked:!at.node(d).attrs.checked}));return true;
    }
    return false;
   },
   handleDOMEvents:{
    ...(!props.record&&noteLinkEvents(url=>window.open(url,'_blank','noopener,noreferrer'),!!window.syncaDesktop)),
    compositionstart:()=>{latest.current.onCompositionChange?.(true);return false;},compositionend:()=>{setTimeout(()=>{if(!editor?.isDestroyed){latest.current.onCompositionChange?.(false);setCompositionEpoch(value=>value+1);}},0);return false;},dragover:(view,event)=>{
    if(dragged.current===null)return false;
    const target=imageDropTarget(view,event);if(target){event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect='move';showDrop(view,target);return true;}clearDrop();return false;
   },dragleave:(view,event)=>{if(event.relatedTarget instanceof Node&&view.dom.contains(event.relatedTarget))return false;const box=view.dom.getBoundingClientRect();if(event.clientX<=box.left||event.clientX>=box.right||event.clientY<=box.top||event.clientY>=box.bottom)clearDrop();return false;},dragend:(view)=>{finishDrag();view.dom.removeAttribute('data-image-dragging');return false;}},
   handleDrop:(view,event)=>{
    clearDrop();view.dom.removeAttribute('data-image-dragging');
    // Canceled internal image drags still carry native image files; never re-import them.
    if(dragged.current===null&&event.dataTransfer?.types.includes('application/x-synca-image')){event.preventDefault();return true;}
    const files=[...(event.dataTransfer?.files??[])].filter(f=>f.type.startsWith('image/'));
    if(files.length&&dragged.current===null){const at=view.posAtCoords({left:event.clientX,top:event.clientY});if(at)view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at.pos))));void upload(files);return true;}
    const from=dragged.current;finishDrag();
    if(from===null)return false;
    const target=imageDropTarget(view,event);
    if(target){event.preventDefault();const tr=moveImage(closeHistory(view.state.tr),from,target.row,target.mode,target.index);if(tr){view.dispatch(tr);view.dispatch(closeHistory(view.state.tr));}return true;}
    return true;
   },
  },
  onCreate:({editor})=>{
   if(!latest.current.record||editor.isDestroyed)return;
   const dialog=editor.view.dom.closest("[role=dialog]");
   if(dialog&&(document.activeElement===dialog||document.activeElement===document.body))editor.view.focus();
  },
  onTransaction:({transaction,editor})=>{
   for(const pending of uploads.current)pending.pos=transaction.mapping.map(pending.pos,1);
   if(dragged.current!==null){const mapped=transaction.mapping.mapResult(dragged.current,1);if(mapped.deleted){finishDrag();editor.view.dom.removeAttribute('data-image-dragging');}else dragged.current=mapped.pos;}
   if(transaction.docChanged||transaction.getMeta(noteSearchKey)){
    const state=noteSearchKey.getState(editor.state);
    if(state)latest.current.onSearchState?.({total:state.matches.length,index:state.index});
   }
  },
  onUpdate:({editor})=>{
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
 // Set the initial caret synchronously so delayed autofocus cannot replace a new selection.
 const recordMode=Boolean(props.record);
 useLayoutEffect(()=>{
  if(!recordMode||!editor||editor.isDestroyed)return;
  const view=editor.view;
  view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)).setMeta('addToHistory',false));
  view.focus();
  view.dom.scrollTop=view.dom.scrollHeight;
 },[editor,recordMode]);
 useEffect(()=>{
  surface.current?.querySelector('.message-editor-input')?.setAttribute('aria-invalid',String(props.record?.overLimit));
 },[editor,props.record?.overLimit]);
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
  const request=props.focusRequest??0;
  if(!editor||editor.isDestroyed||props.disabled||request<=lastFocusRequest.current)return;
  const frame=requestAnimationFrame(()=>{
   if(editor.isDestroyed)return;lastFocusRequest.current=request;
   if(document.querySelector('[role="dialog"],.settings-veil'))return;
   const focused=document.activeElement;
   if(focused instanceof HTMLElement&&!editor.view.dom.contains(focused)&&focused.matches('input,textarea,[contenteditable="true"]'))return;
   if(isBlankNote(editor.state.doc)){
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.atStart(editor.state.doc)).setMeta('addToHistory',false));
   }
   editor.view.focus();
  });
  return()=>cancelAnimationFrame(frame);
 },[editor,props.disabled,props.focusRequest]);
 useEffect(()=>{
  if(!editor||props.value===lastEmitted.current)return;
  // Acknowledge local saves without resetting selection/history; only remote changes replace content.
  if(editor.view.composing)return;
  // A remote revision must never become the save base for a drag of the previous document.
  if(dragged.current!==null){finishDrag();editor.view.dom.removeAttribute('data-image-dragging');}
  lastEmitted.current=props.value;editor.chain().setContent(markdownToEditor(props.value),{emitUpdate:false}).setMeta('addToHistory',false).run();
 },[editor,props.value,compositionEpoch]);
 useEffect(()=>{
  const clearDragging=()=>surface.current?.querySelector('[data-image-dragging]')?.removeAttribute('data-image-dragging');
  const stop=()=>{finishDrag();clearDragging();};
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')stop();};
  const resetClick=()=>{suppressImageClick.current=false;};
  const click=(event:MouseEvent)=>{if(suppressImageClick.current&&event.detail>0){event.preventDefault();event.stopPropagation();suppressImageClick.current=false;}};
  document.addEventListener('pointerdown',resetClick,true);document.addEventListener('click',click,true);
  window.addEventListener('blur',stop);document.addEventListener('dragend',stop);document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',resetClick,true);document.removeEventListener('click',click,true);finishDrag(false);clearDragging();window.removeEventListener('blur',stop);document.removeEventListener('dragend',stop);document.removeEventListener('keydown',escape);};
 },[editor]);
 return <div ref={surface} className={`scratch-editor-surface${props.showStatistics?' scratch-editor-with-statistics':''}`}>
  {createPortal(<div ref={dropIndicator} className="scratch-image-drop-indicator" aria-hidden="true"/>,document.body)}
  {props.formatHost&&editor&&createPortal(<FormatToolbar host={props.formatHost} editor={editor} disabled={props.disabled} linkDialog={linkDialog}/>,props.formatHost)}
  {props.showFormats&&editor&&<FormatToolbar editor={editor} disabled={props.disabled}/>}
  <EditorContent editor={editor}/>
  {!props.record&&!props.disabled&&editor&&<NoteContextMenu editor={editor} surface={surface} chooseImage={()=>fileInput.current?.click()} linkDialog={linkDialog}/>}
  {props.showStatistics&&!props.disabled&&editor&&<NoteStatistics editor={editor}/>}
  {!props.record&&<input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={event=>{void upload([...event.target.files??[]]);event.target.value='';}}/>}
 </div>;
});
