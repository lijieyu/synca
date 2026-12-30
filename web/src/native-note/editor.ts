import {Editor, Extension} from '@tiptap/core';
import {closeHistory} from '@tiptap/pm/history';
import {Plugin} from '@tiptap/pm/state';
import {Slice} from '@tiptap/pm/model';
import {editorExtensions, OwnedImage, moveImage} from '../markdown/editorExtensions';
import {editorToMarkdown, isOwnedImage, markdownToEditor, type EditorNode} from '../markdown/editorDocument';
import {NoteSearch, noteSearchKey} from '../markdown/editorSearch';
import {noteLinkEvents} from '../markdown/noteLinks';
import {deleteOwnedImage} from '../utils/editorImageActions';
import {imageInsertion} from '../utils/imageGeometry';
import {imageRowDrop} from '../utils/imageDropTarget';

interface Options {source:string; labels:Record<string,string>; session:string}
declare global {
 interface Window {
  webkit:{messageHandlers:{note:{postMessage:(event:Record<string,unknown>)=>void}}};
  startNote:(options:Options)=>void;
  captureNoteAnchor:(id:string)=>{base:string;template:string};
  insertNoteImages:(id:string,ids:string[])=>{base:string;source:string}|null;
  noteAction:(action:string,value?:string)=>void;
 }
}

window.startNote=({source,labels,session})=>{
 const send=(type:string, fields:Record<string,unknown>={})=>window.webkit.messageHandlers.note.postMessage({type,session,...fields});
 let current=source, composing=false, anchor:number|null=null, editor:Editor;
 let anchorID="", published=source;
 let generation=0;
 const markdownCache=new WeakMap<object,string>();
 const button=(text:string,label:string,action:()=>void)=>{
  const el=document.createElement('button');
  el.type='button';el.textContent=text;el.setAttribute('aria-label',label);el.title=label;
  el.onclick=event=>{event.stopPropagation();action();};
  return el;
 };
 const imageExtension=OwnedImage.extend({draggable:false,addNodeView(){return ({node,getPos,editor})=>{
  const src=String(node.attrs.src);
  const dom=document.createElement('div');dom.className='image-tile';dom.contentEditable='false';
  const id=isOwnedImage(src)?src.slice(12):'';
  const img=document.createElement('img');img.alt=String(node.attrs.alt||labels.image);img.draggable=false;
  // The row is attached after this node view is created. Only a change in
  // siblings (drag, delete, undo, sync) can change its reading resolution.
  const syncSize=()=>{
   const url='synca-note://asset/'+id+(dom.matches(':only-child')?'?layout=single':'');
   if(img.getAttribute('src')!==url)img.src=url;
  };
  const siblings=new MutationObserver(syncSize);
  if(id)queueMicrotask(()=>{
   if(!dom.isConnected||!dom.parentElement)return;
   syncSize();
   siblings.observe(dom.parentElement,{childList:true});
  });
  const preview=button('',labels.image,()=>send('preview',{id}));
  preview.className='picture';preview.append(img);
  dom.append(preview);
  const position=()=>{const at=getPos();return typeof at==='number'?at:null;};
  const dispatch=(tr:ReturnType<typeof moveImage>)=>{if(tr){editor.view.dispatch(tr);editor.view.dispatch(closeHistory(editor.state.tr));}};
  const handle=button('⠿',labels.drag,()=>{});handle.className='handle';
  let drag:{id:number;x:number;y:number;armed:boolean}|null=null;
  let hold:ReturnType<typeof setTimeout>|undefined;
  const cancelDrag=()=>{clearTimeout(hold);drag=null;dom.classList.remove('moving');};
  handle.onpointerdown=e=>{
   if(!editor.isEditable||e.button!==0)return;
   e.preventDefault();e.stopPropagation();handle.setPointerCapture(e.pointerId);drag={id:e.pointerId,x:e.clientX,y:e.clientY,armed:e.pointerType!=='touch'};
   if(!drag.armed)hold=setTimeout(()=>{if(drag){drag.armed=true;dom.classList.add('moving');}},230);
  };
  handle.onpointermove=e=>{
   if(!drag||Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<=5)return;
   if(drag.armed)dom.classList.add('moving');else cancelDrag();
  };
  handle.onpointercancel=cancelDrag;
  handle.onpointerup=e=>{
   const start=drag;cancelDrag();
   if(!start?.armed||Math.hypot(e.clientX-start.x,e.clientY-start.y)<5)return;
   const from=position();if(from===null)return;
   const view=editor.view, rows=[...view.dom.querySelectorAll<HTMLElement>('[data-image-row]')];
   const hit=imageRowDrop(rows.map(el=>el.getBoundingClientRect()),{x:e.clientX,y:e.clientY});
   if(hit){
    const row=rows[hit.row], pos=view.posAtDOM(row,0)-1;
    const boxes=[...row.children].map(el=>el.getBoundingClientRect());
    const closest=boxes.reduce((a,b)=>Math.max(a.top-e.clientY,e.clientY-a.bottom,0)<=Math.max(b.top-e.clientY,e.clientY-b.bottom,0)?a:b);
    const line=boxes.filter(box=>Math.abs(box.top-closest.top)<2);
    const index=boxes.indexOf(line[0])+imageInsertion(line,e.clientX).index;
    dispatch(moveImage(closeHistory(view.state.tr),from,pos,hit.mode,index));
   }else{
    const coords=view.posAtCoords({left:e.clientX,top:e.clientY});if(!coords)return;
    const at=view.state.doc.resolve(coords.pos);if(!at.depth)return;
    const pos=at.before(1),block=view.nodeDOM(pos);if(!(block instanceof HTMLElement))return;
    const r=block.getBoundingClientRect();dispatch(moveImage(closeHistory(view.state.tr),from,pos,e.clientY<r.top+r.height/2?'before':'after',0));
   }
  };
  const menu=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent='•••';summary.setAttribute('aria-label',labels.actions);menu.append(summary);
  const controls=document.createElement('div');controls.className='actions';
  const move=(direction:number)=>{const pos=position();if(pos===null)return;const at=editor.state.doc.resolve(pos);
   dispatch(moveImage(closeHistory(editor.state.tr),pos,at.before(),'inside',at.index()+(direction<0?-1:2)));menu.open=false;};
  controls.append(button(labels.left,labels.left,()=>move(-1)),button(labels.right,labels.right,()=>move(1)),
   button(labels.copy,labels.copy,()=>{menu.open=false;send('copy',{id});}),
   button(labels.remove,labels.remove,()=>{const pos=position();if(pos!==null)dispatch(deleteOwnedImage(closeHistory(editor.state.tr),pos));}));
  menu.append(controls);dom.append(handle,menu);
  return {dom,stopEvent:event=>dom.contains(event.target as Node),ignoreMutation:()=>true,destroy:()=>{siblings.disconnect();cancelDrag();}};
 };}});
 const emitSearch=()=>{const state=noteSearchKey.getState(editor.state);send('hits',{index:state?.index??0,total:state?.matches.length??0});};
 const search=(query:string|undefined,delta=0)=>{
  const state=noteSearchKey.getState(editor.state);
  editor.view.dispatch(editor.state.tr.setMeta(noteSearchKey,{query,index:query===undefined?(state?.index??0)+delta:0}));
  emitSearch();requestAnimationFrame(()=>{
   const match=document.querySelector('.note-match-current');
   match?.scrollIntoView({block:'center',inline:'nearest'});
   const box=match?.getBoundingClientRect();
   send('matchPosition',{offset:box&&box.top<54&&box.bottom>0&&box.right>innerWidth-176?Math.min(box.bottom+8,innerHeight/2):0});
  });
 };
 function create(content:string){
  return new Editor({element:document.getElementById('note')!,injectCSS:false,
   content:markdownToEditor(content),
   extensions:[...editorExtensions(labels.task).filter(ext=>ext.name!=='ownedImage'),imageExtension,NoteSearch,Extension.create({
    name:'serializableNote',addProseMirrorPlugins:()=>[new Plugin({filterTransaction:tr=>{
     if(!tr.docChanged)return true;
     try{markdownCache.set(tr.doc,editorToMarkdown(tr.doc.toJSON()));return true;}catch{send('error');return false;}
    }})]
   })],
   editorProps:{attributes:{role:'textbox','aria-label':labels.editor,'aria-multiline':'true',spellcheck:'true','data-placeholder':labels.placeholder},
    clipboardTextSerializer:slice=>{
     const content=slice.content.toJSON() as EditorNode[]|null;
     return content?editorToMarkdown({type:'doc',content:slice.content.firstChild?.isInline?[{type:'paragraph',content}]:content},{clipboard:true}):'';
    },
    handleDOMEvents:{
     ...noteLinkEvents(url=>send('openLink',{url})),
     compositionstart:()=>{composing=true;send('composition',{active:true});return false;},
     compositionend:()=>{setTimeout(()=>{composing=false;if(published!==current){published=current;send('edit',{source:current,generation});}send('composition',{active:false});},0);return false;}
    },
    handlePaste:(view,event)=>{
     const at=view.state.selection.$from,text=event.clipboardData?.getData('text/plain');
     if(!text||at.parent.type.spec.code)return false;
     if(event.clipboardData?.getData('text/html').includes('data-pm-slice='))return false;
     if(Array.from({length:at.depth},(_,i)=>at.node(i+1).type.name).some(name=>name==='tableCell'||name==='tableHeader')){
      view.dispatch(view.state.tr.insertText(text).scrollIntoView());return true;
     }
     if(/(^|\n)(#{1,6} |[-+*>] |\d+\. |```|\|)|\*\*|!\[/.test(text)){
      const root=view.state.schema.nodeFromJSON(markdownToEditor(text));
      view.dispatch(view.state.tr.replaceSelection(new Slice(root.content,0,0)).scrollIntoView());return true;
     }
     return false;
    },
    handleKeyDown:(view,event)=>{
     if(event.metaKey&&!event.shiftKey&&!event.altKey&&event.key.toLowerCase()==='s'){
      event.preventDefault();if(!composing)send('save');return true;
     }
     const at=view.state.selection.$from;
     if(event.key==='Enter'&&!event.metaKey&&!event.ctrlKey&&Array.from({length:at.depth},(_,i)=>at.node(i+1).type.name).some(name=>name==='tableCell'||name==='tableHeader')){
      view.dispatch(view.state.tr.insertText('\n'));return true;
     }
     return false;
    },
    handleClick:(view,pos,event)=>{
     if(!(event.target instanceof HTMLInputElement)||event.target.type!=='checkbox')return false;
     const at=view.state.doc.resolve(pos);
     for(let d=at.depth;d>0;d--){const item=at.node(d);if(item.type.name==='listItem'&&typeof item.attrs.checked==='boolean'){
      event.preventDefault();view.dispatch(view.state.tr.setNodeMarkup(at.before(d),undefined,{...item.attrs,checked:!item.attrs.checked}));return true;}}
     return false;
    },
   },
   onTransaction:({transaction})=>{if(anchor!==null)anchor=transaction.mapping.map(anchor,1);},
   onUpdate:({editor})=>{try{current=markdownCache.get(editor.state.doc)??editorToMarkdown(editor.getJSON() as Parameters<typeof editorToMarkdown>[0]);if(!composing){published=current;send('edit',{source:current,generation});}emitSearch();}catch{send('error');}},
  });
 }
 editor=create(source);
 const imagePosition=()=>{
  const at=editor.state.selection.$to;
  return Array.from({length:at.depth},(_,i)=>at.node(i+1).type.name).some(n=>n==='tableCell'||n==='tableHeader')?at.after(1):at.pos;
 };
 const insertTransaction=(position:number,ids:string[])=>editor.state.tr.replaceRangeWith(position,position,editor.schema.nodeFromJSON({
  type:'imageRow',content:ids.map(id=>({type:'ownedImage',attrs:{src:'synca-image:'+id}}))
 }));
 window.captureNoteAnchor=id=>{
  if(composing||!isOwnedImage('synca-image:'+id))throw Error('Selection unavailable');
  anchor=imagePosition();anchorID=id;
  return {base:current,template:editorToMarkdown(insertTransaction(anchor,[id]).doc.toJSON())};
 };
 window.insertNoteImages=(id,ids)=>{
  if(!ids.length||anchor===null||anchorID!==id||composing||!ids.every(asset=>isOwnedImage('synca-image:'+asset)))return null;
  const base=current;
  editor.view.dispatch(insertTransaction(anchor,ids));
  anchor=null;anchorID='';
  return {base,source:current};
 };
 window.noteAction=(action,value='')=>{
  switch(action){
   case 'replace':{
    const update=JSON.parse(value) as {source:string;expected:string;generation:number};
    if(composing||current!==update.expected){send('resend',{source:composing?published:current,generation});break;}
    generation=update.generation;
    if(current!==update.source){
     const next=editor.schema.nodeFromJSON(markdownToEditor(update.source)),old=editor.state.doc;
     const start=old.content.findDiffStart(next.content),ends=old.content.findDiffEnd(next.content);
     if(start!==null&&ends){
      // Replace only the changed range. ProseMirror maps the live selection, history
      // and pending photo bookmark through this transaction, retaining keyboard focus.
      const overlap=Math.max(0,start-Math.min(ends.a,ends.b));
      let tr=editor.state.tr;
      try{tr.replace(start,ends.a+overlap,next.slice(start,ends.b+overlap));}
      catch{tr=editor.state.tr.replaceWith(0,old.content.size,next.content);}
      if(!tr.doc.eq(next))tr=editor.state.tr.replaceWith(0,old.content.size,next.content);
      editor.view.dispatch(tr.setMeta('preventUpdate',true).setMeta('addToHistory',false).setMeta('skipTrailingNode',true));
     }
     published=current=update.source;
     emitSearch();
    }
    send('ack',{generation});break;
   }
   case 'appearance':{
    const {scheme,size,linkColor}=JSON.parse(value),style=document.documentElement.style;
    style.colorScheme=scheme;style.fontSize=size+'px';
    if(linkColor)style.setProperty('--link-color',linkColor);
    break;
   }
   case 'assets':for(const img of document.querySelectorAll<HTMLImageElement>('img'))if(img.complete&&!img.naturalWidth){const src=img.src;img.removeAttribute('src');img.src=src;}break;
   case 'search':search(value);break;
   case 'move':search(undefined,Number(value));break;
   case 'undo':editor.commands.undo();break;
   case 'redo':editor.commands.redo();break;
  }
 };
 send('ready');
};
