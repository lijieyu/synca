import {useEffect,useEffectEvent,useState,type RefObject} from 'react';
import {useTranslation} from 'react-i18next';
import {getMarkRange,type Editor} from '@tiptap/core';
import {TextSelection,type Selection,type Transaction} from '@tiptap/pm/state';
import {closeHistory} from '@tiptap/pm/history';
import {api} from '../api/client';
import {canOpenNoteLink} from '../markdown/noteLinks';
import {copyProtectedImage,copyText} from '../utils/clipboard';
import {copyNoteSelection,pasteIntoNote} from '../utils/noteClipboard';
import {imageContextAttachment,imageGallery,openImagePreview} from '../utils/imagePreview';
import {removeEditorImage} from '../utils/editorImageActions';
import {RecordContextMenu,type RecordContextMenuState} from './RecordContextMenu';
import type {RecordMenuItem} from './SettingsPanel';
import {Toast} from './Toast';

interface NoteMenu extends RecordContextMenuState {
 selection:Selection;
 token:string|null;
 image?:HTMLElement;
 linkRange?:{from:number;to:number};
}
interface Props {
 editor:Editor;
 surface:RefObject<HTMLDivElement|null>;
 chooseImage:()=>void;
 linkDialog:RefObject<(()=>void)|null>;
}

function insideSelection(editor:Editor,x:number,y:number){
 const selection=window.getSelection();
 if(!selection?.rangeCount||selection.isCollapsed||!editor.view.dom.contains(selection.anchorNode))return false;
 return Array.from(selection.getRangeAt(0).getClientRects()).some(r=>x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom);
}

function isMac(){
 return window.syncaDesktop?window.syncaDesktop.platform==='macOS':/Mac/.test(navigator.platform);
}

export function NoteContextMenu({editor,surface,chooseImage,linkDialog}:Props){
 const {t}=useTranslation();
 const [menu,setMenu]=useState<NoteMenu|null>(null);
 const [notice,setNotice]=useState<{text:string;error?:boolean}>();
 const shortcut=(key:string)=>(isMac()?'⌘':'Ctrl+')+key;

 const show=useEffectEvent((event:MouseEvent|KeyboardEvent)=>{
  const keyboard='key' in event;
  if(keyboard&&(event.isComposing||event.repeat||!(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')))return;
  if(editor.isDestroyed)return;
  const view=editor.view,target=event.target;
  if(!editor.isEditable||view.composing||view.dom.hasAttribute('data-image-dragging')||
    !(target instanceof Element)||target.closest('.note-statistics,input,textarea')||
    ('pointerType' in event&&event.pointerType==='touch'))return;
  const image=target.closest<HTMLElement>('[data-scratch-image]')??undefined;
  if(keyboard&&!image&&target!==view.dom)return;
  event.preventDefault();
  event.stopPropagation();
  const {doc,selection,schema}=view.state;
  const at=keyboard||image?selection.head:view.posAtCoords({left:event.clientX,top:event.clientY})?.pos??doc.content.size;
  const bounds=image?.getBoundingClientRect()??view.coordsAtPos(at);
  const x=keyboard?bounds.left+8:event.clientX;
  const y=keyboard?(image?bounds.top+8:bounds.bottom+4):event.clientY;
  const selected=!selection.empty&&(keyboard||insideSelection(editor,x,y));
  const anchor=target.closest<HTMLAnchorElement>('a[href]');
  const anchorLine=!image&&(keyboard||y>=bounds.top-3&&y<=bounds.bottom+3)?bounds:undefined;
  const linkPos=anchor?view.posAtDOM(anchor,0):at;
  const linkRange=!image&&!selected&&(keyboard||anchor)?getMarkRange(doc.resolve(linkPos),schema.marks.link):undefined;
  const link=linkRange?schema.marks.link.isInSet(doc.resolve(linkRange.from).nodeAfter?.marks??[])?.attrs.href as string|undefined:undefined;
  const attachment=image&&imageContextAttachment(image.querySelector('.owned-image-frame')??image);
  const items:(RecordMenuItem|null)[]=[];
  const add=(id:string,label:string,shortcut?:string,enabled=true)=>items.push({id,label:t(label),shortcut,enabled});
  if(image){
   const ready=Boolean(attachment);
   add('copyImage','image_preview.copy',undefined,ready);
   add('save','image_preview.save',undefined,ready);
   if(window.syncaDesktop?.attachmentAction){
    add('saveAs','message_bubble.save_as',undefined,ready);
    add('reveal',isMac()?'message_bubble.show_in_finder':'desktop_menu.show_folder',undefined,ready);
   }
   if(window.syncaDesktop?.attachmentAction&&isMac())add('preview','message_bubble.open_with_preview',undefined,ready);
   else add('openAttachment','image_preview.open',undefined,ready);
   items.push(null);
   add('delete','note_menu.delete_image');
  }else if(linkRange&&link){
   if(canOpenNoteLink(link,!!window.syncaDesktop))add('openLink','desktop_menu.open_link');
   add('copyLink','desktop_menu.copy_link');
   items.push(null);
   if(linkDialog.current)add('editLink','note_menu.edit_link');
   add('unlink','format.unlink');
  }else{
   if(selected){
    add('cut','note_menu.cut',shortcut('X'));
    add('copy','note_menu.copy',shortcut('C'));
    add('copyPlain','note_menu.copy_plain');
    add('paste','note_menu.paste',shortcut('V'));
    items.push(null);
    if(linkDialog.current&&!editor.isActive('codeBlock')&&!editor.isActive('code')&&selection.$from.sameParent(selection.$to))
     add('addLink',editor.isActive('link')?'note_menu.edit_link':'note_menu.add_link');
    add('clear','format.clear');
   }else{
    if(!keyboard)view.dispatch(view.state.tr.setSelection(TextSelection.near(doc.resolve(at))).setMeta('addToHistory',false));
    add('undo','note_menu.undo',shortcut('Z'),editor.can().undo());
    add('redo','note_menu.redo',isMac()?'⇧⌘Z':'Ctrl+Y',editor.can().redo());
    items.push(null);
    add('paste','note_menu.paste',shortcut('V'));
    add('insertImage','scratch.image');
   }
   items.push(null);
   add('selectAll','note_menu.select_all',shortcut('A'));
  }
  setMenu({scratchpad:true,anchorLine,options:{x,y,items,attachment,link},trigger:image?.querySelector('img')??view.dom,
   token:localStorage.getItem('authToken'),selection:view.state.selection,image,linkRange:linkRange||undefined});
 });

 useEffect(()=>{
  const dom=surface.current;
  if(!dom)return;
  const area=dom.closest<HTMLElement>('.scratch-content')??dom;
  // Keep the range intact until the contextmenu event can hit-test it.
  const preserve=(event:MouseEvent)=>{
   if((event.button===2||event.button===0&&isMac()&&event.ctrlKey)&&dom.contains(event.target as Node))event.preventDefault();
  };
  const dismiss=({transaction}:{transaction:Transaction})=>{if(transaction.docChanged)setMenu(null);};
  area.addEventListener('mousedown',preserve,true);
  area.addEventListener('contextmenu',show,true);
  area.addEventListener('keydown',show,true);
  editor.on('transaction',dismiss);
  return ()=>{
   area.removeEventListener('mousedown',preserve,true);
   area.removeEventListener('contextmenu',show,true);
   area.removeEventListener('keydown',show,true);
   editor.off('transaction',dismiss);
  };
 },[editor,surface]);

 async function act(id:string){
  if(!menu)return;
  const {image,selection,token,linkRange,options:{attachment,link}}=menu;
  const current=()=>!editor.isDestroyed&&editor.isEditable&&editor.state.doc===selection.$from.doc&&
   token===localStorage.getItem('authToken')&&editor.state.selection.eq(selection);
  if(!current())return;
  const view=editor.view;
  const copied=()=>setNotice({text:t('message_bubble.copied')});
  try{
   if(image){
    if(!view.dom.contains(image))return;
    if(id==='delete'){
     const pos=view.posAtDOM(image,0,-1);
     if(!view.nodeDOM(pos)?.contains(image))return;
     removeEditorImage(view,pos);
     return;
    }
    if(!attachment||attachment.url!==imageContextAttachment(image.querySelector('.owned-image-frame')??image)?.url)return;
    const {url,name,expiresAt}=attachment;
    if(id==='copyImage'){await copyProtectedImage(url,expiresAt,token);copied();}
    else if(id==='openAttachment')await openImagePreview(url,expiresAt,imageGallery(image));
    else if(id==='save')await api.downloadProtectedFile(url,name,expiresAt);
    else if(id==='saveAs'||id==='reveal'||id==='preview')await window.syncaDesktop?.attachmentAction?.(id,attachment);
    return;
   }
   view.focus();
   if(link&&linkRange){
    if(id==='openLink')window.open(link,'_blank','noopener,noreferrer');
    else if(id==='copyLink'){await copyText(link);copied();}
    else if(id==='editLink'){editor.commands.setTextSelection(linkRange);linkDialog.current?.();}
    else if(id==='unlink')editor.chain().setTextSelection(linkRange).unsetLink().run();
    return;
   }
   if(id==='copy'||id==='copyPlain'||id==='cut'){
    await copyNoteSelection(editor,id==='copyPlain');
    if(id==='cut'){
     if(current()&&view.hasFocus()){
      view.dispatch(closeHistory(view.state.tr).deleteSelection().scrollIntoView());
      view.dispatch(closeHistory(view.state.tr));
     }
    }else copied();
   }else if(id==='paste')await pasteIntoNote(editor,current);
   else if(id==='insertImage')chooseImage();
   else if(id==='addLink')linkDialog.current?.();
   else if(id==='clear'){
    // Only reset paragraph styles when both boundary blocks are fully selected.
    const {$from,$to}=selection;
    const chain=editor.chain().unsetAllMarks();
    if($from.parentOffset===0&&$to.parentOffset===$to.parent.content.size)chain.clearNodes();
    chain.run();
   }
   else if(id==='undo')editor.commands.undo();
   else if(id==='redo')editor.commands.redo();
   else if(id==='selectAll')editor.commands.selectAll();
  }catch(error){
   if(token!==localStorage.getItem('authToken')||error instanceof DOMException&&error.name==='AbortError')return;
   const message=id==='paste'?t('note_menu.paste_hint',{shortcut:shortcut('V')}):
    id==='cut'||id.startsWith('copy')?t('message_bubble.copy_failed'):t('storage.action_failed');
   setNotice({text:message.replace(/[。.]$/u,''),error:true});
  }
 }

 return <>
  {menu&&<RecordContextMenu state={menu} onClose={()=>setMenu(null)} onAction={id=>void act(id)}/>}
  {notice&&<Toast key={notice.text} message={notice.text} visible variant={notice.error?'error':'success'} onClose={()=>setNotice(undefined)}/>}
 </>;
}
