import {useState} from 'react';
import {useEditorState,type Editor} from '@tiptap/react';
import {Bold,Italic,Underline,Strikethrough,List,ListOrdered,ListChecks,TextQuote,Code,SquareCode,Link2,RemoveFormatting,ChevronDown,Minus,Check,X,Unlink} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import './FormatToolbar.css';

const headingLevels=[1,2,3,4,5,6] as const;

function toggleList(editor:Editor, kind:'bullet'|'ordered'|'task'){
 const chain=editor.chain().focus();
 const task=typeof editor.getAttributes('listItem').checked==='boolean';
 if(kind==='task'){
  if(!editor.isActive('bulletList'))chain.toggleBulletList();
  return chain.updateAttributes('listItem',{checked:task?null:false}).run();
 }
 if(task)chain.updateAttributes('listItem',{checked:null});
 if(kind==='ordered')return chain.toggleOrderedList().run();
 if(!task||!editor.isActive('bulletList'))chain.toggleBulletList();
 return chain.run();
}

export function FormatToolbar({editor,disabled}:{editor:Editor;disabled?:boolean}){
 const {t}=useTranslation();
 const [url,setUrl]=useState<string|null>(null);
 const state=useEditorState({editor,selector:({editor:e})=>({
  level:Number(e.getAttributes('heading').level??0),
  bold:e.isActive('bold'),italic:e.isActive('italic'),underline:e.isActive('underline'),strike:e.isActive('strike'),
  task:typeof e.getAttributes('listItem').checked==='boolean',
  bullet:e.isActive('bulletList'),ordered:e.isActive('orderedList'),
  quote:e.isActive('blockquote'),code:e.isActive('code'),block:e.isActive('codeBlock'),link:e.isActive('link'),
  cell:e.isActive('tableCell')||e.isActive('tableHeader'),
 })});
 const button=(name:string,Icon:typeof Bold,run:()=>void,pressed?:boolean,blocked=false)=>(
  <button type="button" disabled={disabled||blocked} title={t('format.'+name)} aria-label={t('format.'+name)}
   aria-pressed={pressed} data-format={name} onMouseDown={e=>e.preventDefault()} onClick={run}><Icon size={16}/></button>
 );
 const chain=()=>editor.chain().focus();
 const close=()=>{setUrl(null);editor.commands.focus();};
 if(url!==null)return <form className="format-bar format-link" onKeyDown={e=>{
  if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation();close();}
 }} onSubmit={e=>{
  e.preventDefault();
  const href=url.trim();
  if(disabled||!/^(?:https?:\/\/|mailto:|tel:)/i.test(href))return;
  const edit=chain().extendMarkRange('link');
  if(editor.state.selection.empty&&!state.link)edit.insertContent({type:'text',text:href,marks:[{type:'link',attrs:{href}}]});
  else edit.setLink({href});
  if(edit.run())setUrl(null);
 }}>
  <Link2 size={16}/>
  <input autoFocus type="url" required pattern="(https?://.+|mailto:.+|tel:.+)" placeholder="https://" aria-label={t('format.link')} disabled={disabled} value={url} onChange={e=>setUrl(e.target.value)}/>
  {state.link&&button('unlink',Unlink,()=>{chain().extendMarkRange('link').unsetLink().run();setUrl(null);})}
  <button type="submit" aria-label={t('format.apply')} disabled={disabled}><Check size={16}/></button>
  {button('cancel',X,close)}
 </form>;
 return <div className="format-bar" role="group" aria-label={t('format.tools')}>
  <label className="format-style">
   <select aria-label={t('format.style')} value={state.level} disabled={disabled||state.cell} onChange={e=>{
    const level=headingLevels.find(item=>item===Number(e.target.value));
    if(level)chain().setHeading({level}).run();
    else chain().setParagraph().run();
   }}>
    <option value={0}>{t('format.text')}</option>
    {headingLevels.map(level=><option key={level} value={level}>{t('format.heading',{level})}</option>)}
   </select><ChevronDown size={13}/>
  </label>
  <span/>
  {button('bold',Bold,()=>chain().toggleBold().run(),state.bold,state.block||state.code)}
  {button('italic',Italic,()=>chain().toggleItalic().run(),state.italic,state.block||state.code)}
  {button('underline',Underline,()=>chain().toggleUnderline().run(),state.underline,state.block||state.code)}
  {button('strike',Strikethrough,()=>chain().toggleStrike().run(),state.strike,state.block||state.code)}
  <span/>
  {button('bullet',List,()=>toggleList(editor,'bullet'),state.bullet&&!state.task,state.cell)}
  {button('ordered',ListOrdered,()=>toggleList(editor,'ordered'),state.ordered&&!state.task,state.cell)}
  {button('task',ListChecks,()=>toggleList(editor,'task'),state.task,state.cell)}
  <span/>
  {button('quote',TextQuote,()=>chain().toggleBlockquote().run(),state.quote,state.cell)}
  {button('code',Code,()=>chain().toggleCode().run(),state.code,state.block)}
  {button('block',SquareCode,()=>chain().toggleCodeBlock().run(),state.block,state.cell)}
  {button('link',Link2,()=>setUrl(editor.getAttributes('link').href??''),state.link,state.block||state.code)}
  {button('rule',Minus,()=>chain().setHorizontalRule().run(),undefined,state.cell)}
  <span/>
  {button('clear',RemoveFormatting,()=>chain().unsetAllMarks().clearNodes().run())}
 </div>;
}
