import type {Editor} from '@tiptap/core';
import {editorStatisticsText} from './textStatistics';
import {copyText} from './clipboard';

export function plainSelection(editor:Editor) {
 const slice=editor.state.selection.content().content;
 return editorStatisticsText({type:slice.firstChild?.isInline?'paragraph':'doc',content:slice.toJSON()??[]});
}

/** Use the same Markdown and rich HTML as the editor's keyboard copy. */
export async function copyNoteSelection(editor:Editor,plain=false) {
 if(plain)return copyText(plainSelection(editor));
 if(window.syncaDesktop||!navigator.clipboard?.write||typeof ClipboardItem==='undefined') {
  // Electron allows the editor copy command but denies browser clipboard permissions.
  if(!document.execCommand('copy'))throw new Error('Copy unavailable');
  return;
 }
 const {dom,text}=editor.view.serializeForClipboard(editor.state.selection.content());
 await navigator.clipboard.write([new ClipboardItem({
  'text/plain':new Blob([text],{type:'text/plain'}),
  'text/html':new Blob([dom.innerHTML],{type:'text/html'}),
 })]);
}

/** Only called by Paste. Feed the existing paste handler, including images and internal slices. */
export async function pasteIntoNote(editor:Editor,stillCurrent:()=>boolean) {
 if(window.syncaDesktop) {
  if(!window.syncaDesktop.pasteIntoNote)throw new Error('Native paste unavailable');
  return window.syncaDesktop.pasteIntoNote();
 }
 const data=new DataTransfer();
 if(navigator.clipboard?.read){
  for(const item of await navigator.clipboard.read()){
   for(const type of ['text/plain','text/html']){
    if(item.types.includes(type))data.setData(type,await (await item.getType(type)).text());
   }
   const mime=item.types.find(type=>/^image\/(png|jpeg|webp|gif)$/.test(type));
   if(mime)data.items.add(new File([await item.getType(mime)],'image.'+mime.split('/')[1],{type:mime}));
  }
 }else{
  data.setData('text/plain',await navigator.clipboard.readText());
 }
 // A permission prompt can outlive the selection, the document or the account.
 if(!stillCurrent()||!editor.view.hasFocus())return;
 const html=data.getData('text/html'),text=data.getData('text/plain');
 if(!html&&!text&&!data.files.length)throw new Error('No supported content');
 const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});
 const pasted=html?editor.view.pasteHTML(html,event):editor.view.pasteText(text,event);
 if(!pasted)throw new Error('Paste unavailable');
}
