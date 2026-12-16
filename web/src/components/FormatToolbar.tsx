import {Fragment,useEffect,useRef,useState} from 'react';
import {useEditorState,type Editor} from '@tiptap/react';
import {Ellipsis,Bold,Italic,Underline,Strikethrough,List,ListOrdered,ListChecks,TextQuote,Code,SquareCode,Link2,RemoveFormatting,ChevronDown,Minus,Check,X,Unlink} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import './FormatToolbar.css';

const menuHeadingLevels=[1,2,3,4] as const;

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

export function FormatToolbar({editor,disabled,host}:{editor:Editor;host?:HTMLElement;disabled?:boolean}){
 const {t}=useTranslation();
 const [url,setUrl]=useState<string|null>(null);
 const [width,setWidth]=useState(0);
 const [more,setMore]=useState(false);
 const bar=useRef<HTMLDivElement>(null);
 const trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  const target=host??bar.current;
  if(!target)return;
  const observer=new ResizeObserver(([entry])=>setWidth(entry.contentRect.width));
  observer.observe(target);
  return ()=>observer.disconnect();
 },[host,url===null]);
 useEffect(()=>{
  const target=host??bar.current;
  if(!target||(!more&&url===null))return;
  const outside=(event:Event)=>{
   if(target.isConnected&&!target.contains(event.target as Node)){setMore(false);setUrl(null);}
  };
  document.addEventListener('pointerdown',outside);
  document.addEventListener('focusin',outside);
  return ()=>{
   document.removeEventListener('pointerdown',outside);
   document.removeEventListener('focusin',outside);
  };
 },[host,more,url===null]);
 const state=useEditorState({editor,selector:({editor:e})=>({
  level:Number(e.getAttributes('heading').level??0),
  bold:e.isActive('bold'),italic:e.isActive('italic'),underline:e.isActive('underline'),strike:e.isActive('strike'),
  task:typeof e.getAttributes('listItem').checked==='boolean',
  bullet:e.isActive('bulletList'),ordered:e.isActive('orderedList'),
  quote:e.isActive('blockquote'),code:e.isActive('code'),block:e.isActive('codeBlock'),link:e.isActive('link'),
  cell:e.isActive('tableCell')||e.isActive('tableHeader'),
 })});
 const button=(name:string,Icon:typeof Bold,run:()=>void,pressed?:boolean,blocked=false)=>(
  <button key={name} type="button" disabled={disabled||blocked} title={t('format.'+name)} aria-label={t('format.'+name)}
   aria-pressed={pressed} data-format={name} onMouseDown={e=>e.preventDefault()} onClick={()=>{setMore(false);run();}}><Icon size={16}/><span className="format-name">{t('format.'+name)}</span></button>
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
 const style=<label key="style" className="format-style">
   <select aria-label={t('format.style')} value={state.level} disabled={disabled||state.cell} onChange={e=>{
    setMore(false);
    const level=menuHeadingLevels.find(item=>item===Number(e.target.value));
    if(level)chain().setHeading({level}).run();
    else chain().setParagraph().run();
   }}>
    <option value={0}>{t('format.text')}</option>
    {menuHeadingLevels.map(level=><option key={level} value={level}>{t('format.heading',{level})}</option>)}
    {/* Reflect Markdown-only headings without offering them in the menu. */}
    {(state.level===5||state.level===6)&&<option hidden disabled value={state.level}>{t('format.heading',{level:state.level})}</option>}
   </select><ChevronDown size={13}/>
  </label>;
 const bold=button('bold',Bold,()=>chain().toggleBold().run(),state.bold,state.block||state.code);
 const italic=button('italic',Italic,()=>chain().toggleItalic().run(),state.italic,state.block||state.code);
 const underline=button('underline',Underline,()=>chain().toggleUnderline().run(),state.underline,state.block||state.code);
 const strike=button('strike',Strikethrough,()=>chain().toggleStrike().run(),state.strike,state.block||state.code);
 const bullet=button('bullet',List,()=>toggleList(editor,'bullet'),state.bullet&&!state.task,state.cell);
 const ordered=button('ordered',ListOrdered,()=>toggleList(editor,'ordered'),state.ordered&&!state.task,state.cell);
 const task=button('task',ListChecks,()=>toggleList(editor,'task'),state.task,state.cell);
 const quote=button('quote',TextQuote,()=>chain().toggleBlockquote().run(),state.quote,state.cell);
 const code=button('code',Code,()=>chain().toggleCode().run(),state.code,state.block);
 const block=button('block',SquareCode,()=>chain().toggleCodeBlock().run(),state.block,state.cell);
 const link=button('link',Link2,()=>setUrl(editor.getAttributes('link').href??''),state.link,state.block||state.code);
 const rule=button('rule',Minus,()=>chain().setHorizontalRule().run(),undefined,state.cell);
 const clear=button('clear',RemoveFormatting,()=>chain().unsetAllMarks().clearNodes().run());
 const groups=[[style],[bold],[bullet,ordered,task],[quote,rule],[italic,underline,strike,link,code,block,clear]];
 // Reserve space for the widest localized heading label, separators and More.
 const visible=[148,196,308,388].filter(min=>width>=min).length;
 return <div ref={bar} className="format-bar" role="group" aria-label={t('format.tools')} onKeyDown={event=>{
  if(more&&event.key==='Escape'){
   event.stopPropagation();event.preventDefault();setMore(false);trigger.current?.focus();
  }
 }}>
  {groups.slice(0,visible).map((group,index)=><Fragment key={index}>{index>0&&<span/>}{group}</Fragment>)}
  <div className="format-more">
   <button type="button" ref={trigger} aria-expanded={more} aria-label={t('format.more')} title={t('format.more')}
   onClick={event=>{event.currentTarget.focus();setMore(open=>!open);}}><Ellipsis size={16}/></button>
   {more&&<div className="format-overflow" role="group" aria-label={t('format.more')}>{groups.slice(visible).flat()}</div>}
  </div>
 </div>;
}
