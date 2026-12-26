import {Fragment,useEffect,useImperativeHandle,useLayoutEffect,useRef,useState,type Ref} from 'react';
import {TextSelection} from '@tiptap/pm/state';
import {getMarkRange} from '@tiptap/core';
import {useEditorState,type Editor} from '@tiptap/react';
import {Ellipsis,Bold,Italic,Underline,Strikethrough,List,ListOrdered,ListChecks,TextQuote,Code,FileCode2,Link2,Eraser,ChevronDown,Check,Minus} from 'lucide-react';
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

function linkDraft(editor:Editor){
 const {doc,schema}=editor.state;
 // Select All can include paragraph boundaries. Only replace the inline text.
 const {$from,$to}=editor.state.selection;
 const selection=TextSelection.between($from,$to);
 const href:string=editor.getAttributes('link').href??'';
 const range=href?getMarkRange(selection.$from,schema.marks.link,{href}):null;
 const {from,to}=range&&selection.to<=range.to?range:selection;
 const text=doc.textBetween(from,to,' ','\uFFFC');
 return {from,to,doc,href,text,original:text,existing:!!href,anchor:selection,
  editable:selection.$from.sameParent(selection.$to)&&!text.includes('\uFFFC')};
}

export function FormatToolbar({editor,disabled,host,linkDialog}:{editor:Editor;host?:HTMLElement;disabled?:boolean;linkDialog?:Ref<()=>void>}){
 const {t}=useTranslation();
 const [draft,setDraft]=useState<ReturnType<typeof linkDraft>|null>(null);
 const form=useRef<HTMLFormElement>(null);
 const [fonts,setFonts]=useState(false);
 const fontTrigger=useRef<HTMLButtonElement>(null);
 const [styles,setStyles]=useState(false);
 const styleTrigger=useRef<HTMLButtonElement>(null);
 const dismiss=()=>{setStyles(false);setMore(false);setFonts(false);setDraft(null);};
 const openLink=()=>{dismiss();setDraft(linkDraft(editor));};
 useImperativeHandle(linkDialog,()=>openLink);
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
 },[host]);
 const anchor=draft?.anchor;
 useLayoutEffect(()=>{
  const panel=form.current;
  if(!panel||!anchor)return;
  const view=editor.view;
  const viewport=view.dom.closest('.scratch-content')??view.dom;
  const gap=8;
  const highlight='synca-link-selection';
  const place=()=>{
   if(editor.isDestroyed||editor.state.doc!==anchor.$from.doc){setDraft(null);return;}
   const start=view.coordsAtPos(anchor.from,1);
   const end=anchor.empty?start:view.coordsAtPos(anchor.to,-1);
   const clip=viewport.getBoundingClientRect();
   const top=Math.max(start.top,clip.top);
   const bottom=Math.min(end.bottom,clip.bottom);
   if(bottom<top){
    // Keep an unfinished link available while the editor scrolls.
    panel.dataset.offscreen='true';
   }else delete panel.dataset.offscreen;
   const x=Math.max(gap,Math.min(start.left,window.innerWidth-panel.offsetWidth-gap));
   const below=Math.max(clip.top,bottom)+gap;
   const above=Math.min(clip.bottom,top)-panel.offsetHeight-gap;
   const y=below+panel.offsetHeight<=window.innerHeight-gap||above<gap?below:above;
   panel.style.left=x+'px';
   panel.style.top=Math.max(gap,Math.min(y,window.innerHeight-panel.offsetHeight-gap))+'px';
   if(anchor.empty){
    panel.style.setProperty('--caret-x',start.left+'px');
    panel.style.setProperty('--caret-y',start.top+'px');
    panel.style.setProperty('--caret-height',start.bottom-start.top+'px');
   }else if(typeof Highlight!=='undefined'&&CSS.highlights){
    const range=document.createRange();
    const first=view.domAtPos(anchor.from,1),last=view.domAtPos(anchor.to,-1);
    range.setStart(first.node,first.offset);
    range.setEnd(last.node,last.offset);
    CSS.highlights.set(highlight,new Highlight(range));
   }
  };
  panel.showPopover?.();
  place();
  panel.querySelector<HTMLInputElement>('[data-link-focus]')?.focus({preventScroll:true});
  const observer=new ResizeObserver(place);
  observer.observe(panel);
  observer.observe(viewport);
  window.addEventListener('resize',place);
  document.addEventListener('scroll',place,true);
  editor.on('update',place);
  return ()=>{
   observer.disconnect();
   editor.off('update',place);
   window.removeEventListener('resize',place);
   document.removeEventListener('scroll',place,true);
   CSS.highlights?.delete(highlight);
   panel.hidePopover?.();
  };
 },[editor,anchor]);
 useEffect(()=>{
  const target=host??bar.current;
  if(!target||(!fonts&&!more&&!draft&&!styles))return;
  const outside=(event:Event)=>{
   if(target.isConnected&&!target.contains(event.target as Node))dismiss();
  };
  document.addEventListener('pointerdown',outside);
  document.addEventListener('focusin',outside);
  return ()=>{
   document.removeEventListener('pointerdown',outside);
   document.removeEventListener('focusin',outside);
  };
 },[host,more,fonts,styles,!!draft]);
 const state=useEditorState({editor,selector:({editor:e})=>({
  level:Number(e.getAttributes('heading').level??0),
  bold:e.isActive('bold'),italic:e.isActive('italic'),underline:e.isActive('underline'),strike:e.isActive('strike'),
  task:typeof e.getAttributes('listItem').checked==='boolean',
  bullet:e.isActive('bulletList'),ordered:e.isActive('orderedList'),
  quote:e.isActive('blockquote'),code:e.isActive('code'),block:e.isActive('codeBlock'),link:e.isActive('link'),
  cell:e.isActive('tableCell')||e.isActive('tableHeader'),
 })});
 const button=(name:string,Icon:typeof Bold,run:()=>void,pressed?:boolean,blocked=false)=>(
  <button key={name} type="button" disabled={disabled||blocked} title={t('format.'+name+(['code','block'].includes(name)?'Hint':''))} aria-label={t('format.'+name)}
   aria-pressed={pressed} data-format={name} onMouseDown={e=>e.preventDefault()} onClick={()=>{dismiss();run();}}><Icon size={16}/><span className="format-name">{t('format.'+name)}</span></button>
 );
 const chain=()=>editor.chain().focus();
 const close=()=>{dismiss();editor.commands.focus();};
 const linkPanel=draft&&<form ref={form} popover="manual" className="format-link" aria-label={t('format.link')} onSubmit={event=>{
  event.preventDefault();
  const href=draft.href.trim();
  if(disabled||editor.state.doc!==draft.doc||!/^(?:https?:\/\/|mailto:|tel:)/i.test(href))return;
  const text=draft.text.trim()||href;
  const edit=chain().setTextSelection({from:draft.from,to:draft.to});
  if(draft.editable&&(draft.from===draft.to||draft.text!==draft.original)){
   edit.command(({tr})=>{
    tr.insertText(text,draft.from,draft.to);
    return true;
   }).setTextSelection({from:draft.from,to:draft.from+text.length});
  }
  if(edit.setLink({href}).run())setDraft(null);
 }}>
  <label>{t('format.displayText')}
   <input data-link-focus={!draft.original&&draft.editable?true:undefined} disabled={disabled||!draft.editable} value={draft.text} placeholder={t('format.textFallback')}
    onChange={event=>setDraft({...draft,text:event.target.value})}/>
  </label>
  <label>{t('format.address')}
   <input data-link-focus={draft.original||!draft.editable?true:undefined} type="url" required pattern="(https?://.+|mailto:.+|tel:.+)" placeholder="https://"
    disabled={disabled} value={draft.href} onChange={event=>setDraft({...draft,href:event.target.value})}/>
  </label>
  <div>
   {draft.existing&&<button type="button" data-format="unlink" disabled={disabled} onClick={()=>{
    if(editor.state.doc===draft.doc)chain().setTextSelection({from:draft.from,to:draft.to}).unsetLink().run();
    setDraft(null);
   }}>{t('format.unlink')}</button>}
   <button type="button" onClick={close}>{t('format.cancel')}</button>
   <button type="submit" disabled={disabled||!draft.href.trim()}>{t('format.apply')}</button>
  </div>
 </form>;
 const styleName=(level:number)=>level?t('format.heading',{level}):t('format.text');
 useLayoutEffect(()=>{
  if(!styles)return;
  const menu=styleTrigger.current?.nextElementSibling;
  (menu?.querySelector<HTMLButtonElement>('[aria-checked=true]')??menu?.querySelector('button'))?.focus();
 },[styles]);
 const style=<div key="style" className="format-style">
  <button ref={styleTrigger} type="button" data-level={state.level} aria-label={t('format.style')+' · '+styleName(state.level)}
   aria-haspopup="menu" aria-expanded={styles} disabled={disabled||state.cell}
   onClick={()=>{setFonts(false);setDraft(null);setStyles(!styles);}}
   onKeyDown={event=>{if(event.key==='ArrowDown'){event.preventDefault();setStyles(true);}}}>
   {styleName(state.level)}<ChevronDown size={13}/>
  </button>
  {styles&&<div role="menu" aria-label={t('format.style')} className="format-overflow" onKeyDown={event=>{
   const items=Array.from(event.currentTarget.querySelectorAll('button'));
   const index=items.findIndex(item=>item===document.activeElement);
   const next=({ArrowDown:index+1,ArrowUp:index-1,Home:0,End:items.length-1} as Record<string,number>)[event.key];
   if(typeof next==='number'){event.preventDefault();items[(next+items.length)%items.length].focus();}
   if(event.key==='Tab')setStyles(false);
  }}>
   {([0,...menuHeadingLevels] as const).map(level=><button key={level} type="button" role="menuitemradio"
    data-level={level} aria-checked={state.level===level} tabIndex={-1} onClick={()=>{
     dismiss();
     if(level)chain().setHeading({level}).run();
     else chain().setParagraph().run();
    }}>{styleName(level)}{state.level===level&&<Check size={14}/>}</button>)}
  </div>}
 </div>;
 const bold=button('bold',Bold,()=>chain().toggleBold().run(),state.bold,state.block||state.code);
 const italic=button('italic',Italic,()=>chain().toggleItalic().run(),state.italic,state.block||state.code);
 const underline=button('underline',Underline,()=>chain().toggleUnderline().run(),state.underline,state.block||state.code);
 const strike=button('strike',Strikethrough,()=>chain().toggleStrike().run(),state.strike,state.block||state.code);
 const bullet=button('bullet',List,()=>toggleList(editor,'bullet'),state.bullet&&!state.task,state.cell);
 const ordered=button('ordered',ListOrdered,()=>toggleList(editor,'ordered'),state.ordered&&!state.task,state.cell);
 const task=button('task',ListChecks,()=>toggleList(editor,'task'),state.task,state.cell);
 const quote=button('quote',TextQuote,()=>chain().toggleBlockquote().run(),state.quote,state.cell);
 const code=button('code',Code,()=>chain().toggleCode().run(),state.code,state.block);
 const block=button('block',FileCode2,()=>chain().toggleCodeBlock().run(),state.block,state.cell);
 const link=button('link',Link2,openLink,state.link,state.block||state.code);
 const rule=button('rule',Minus,()=>chain().setHorizontalRule().run(),undefined,state.cell);
 const clear=button('clear',Eraser,()=>chain().unsetAllMarks().clearNodes().run());
 const variants=[italic,underline,strike];
 const split=<div key="text" className="format-split">
  {bold}
  <button type="button" ref={fontTrigger} aria-expanded={fonts} title={t('format.fonts')} aria-label={t('format.fonts')}
   onClick={event=>{event.currentTarget.focus();dismiss();setFonts(!fonts);}}><ChevronDown size={13}/></button>
  {fonts&&<div className="format-overflow" role="group" aria-label={t('format.fonts')}>{variants}</div>}
 </div>;
 const groups=[[style],[split],[bullet,ordered,task],[quote,rule],[link,code,block,clear]];
 // Leave room for the localized heading, split button, separators and overflow.
 const visible=[148,216,328,408,520].filter(min=>width>=min).length;
 const overflow=groups.slice(visible).flatMap(group=>group[0]===split?[bold,...variants]:group);
 return <div ref={bar} className="format-bar" role="group" aria-label={t('format.tools')} onKeyDown={event=>{
  if(event.key!=='Escape'||event.nativeEvent.isComposing)return;
  if(styles){event.stopPropagation();event.preventDefault();setStyles(false);styleTrigger.current?.focus();}
  else if(draft||fonts){
   event.stopPropagation();event.preventDefault();
   if(draft)close();
   else {setFonts(false);fontTrigger.current?.focus();}
  }else if(more){
   event.stopPropagation();event.preventDefault();setMore(false);trigger.current?.focus();
  }
 }}>
  {groups.slice(0,visible).map((group,index)=><Fragment key={index}>{index>0&&<span/>}{group}</Fragment>)}
  {overflow.length>0&&<div className="format-more">
   <button type="button" ref={trigger} aria-expanded={more} aria-label={t('format.more')} title={t('format.more')}
   onClick={event=>{event.currentTarget.focus();dismiss();setMore(!more);}}><Ellipsis size={16}/></button>
   {more&&<div className="format-overflow" role="group" aria-label={t('format.more')}>{overflow}</div>}
  </div>}
  {linkPanel}
 </div>;
}
