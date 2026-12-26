import {useEffect,useRef,useState} from 'react';
import type {Editor} from '@tiptap/core';
import {Check,ChevronDown} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {countTextStatistics,editorStatisticsText,type TextStatistics} from '../utils/textStatistics';
import type {EditorNode} from '../markdown/editorDocument';
import './NoteStatistics.css';
const metrics=['words','charactersWithoutSpaces','charactersWithSpaces'] as const;
type Metric=typeof metrics[number];
const preference='synca:note-statistics:metric';
const zero:TextStatistics={words:0,charactersWithoutSpaces:0,charactersWithSpaces:0};
export function NoteStatistics({editor}:{editor:Editor}){
 const {t,i18n}=useTranslation();
 const [metric,setMetric]=useState<Metric>(()=>{try{const saved=localStorage.getItem(preference);return metrics.includes(saved as Metric)?saved as Metric:'words';}catch{return 'words';}});
 const [counts,setCounts]=useState<{total:TextStatistics;selected:TextStatistics|null}>({total:zero,selected:null});
 const [open,setOpen]=useState(false);const root=useRef<HTMLDivElement>(null);const trigger=useRef<HTMLButtonElement>(null);const menu=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  let frame=0,previousDoc:unknown,total=zero;
  const update=()=>{
   if(editor.isDestroyed)return;
   const {doc,selection}=editor.state;
   if(previousDoc!==doc){previousDoc=doc;total=countTextStatistics(editorStatisticsText(doc.toJSON() as EditorNode));}
   const ownsFocus=editor.isFocused||root.current?.contains(document.activeElement)||
    document.activeElement?.closest('.record-context-menu[data-scratchpad]');
   const selected=ownsFocus&&!selection.empty?countTextStatistics(editorStatisticsText({type:'doc',content:selection.content().content.toJSON()??[]})):null;
   setCounts(old=>JSON.stringify(old)===JSON.stringify({total,selected})?old:{total,selected});
  };
  const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(update);};
  update();editor.on('transaction',schedule);editor.on('focus',schedule);editor.on('blur',schedule);
  document.addEventListener('focusin',schedule);document.addEventListener('selectionchange',schedule);
  return()=>{cancelAnimationFrame(frame);editor.off('transaction',schedule);editor.off('focus',schedule);editor.off('blur',schedule);document.removeEventListener('focusin',schedule);document.removeEventListener('selectionchange',schedule);};
 },[editor]);
 useEffect(()=>{
  if(!open)return;
  menu.current?.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus({preventScroll:true});
  const outside=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node))setOpen(false);};
  document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);
 },[open]);
 const format=(value:number)=>value.toLocaleString(i18n.language);
 const value=(key:Metric)=>`${counts.selected?format(counts.selected[key])+' / ':''}${format(counts.total[key])}`;
 const close=()=>{setOpen(false);trigger.current?.focus({preventScroll:true});};
 const unit=t(metric==='words'?'scratch.stats_words_unit':'scratch.stats_characters_unit');
 return <div className="note-statistics" ref={root} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setOpen(false);}}>
  <button ref={trigger} type="button" className="note-statistics-trigger" aria-haspopup="menu" aria-expanded={open}
   aria-label={`${t('scratch.stats_'+metric)}: ${value(metric)} ${unit}`} title={t('scratch.stats_hint')}
   onClick={()=>setOpen(!open)} onKeyDown={event=>{if(event.key==='ArrowUp'||event.key==='ArrowDown'){event.preventDefault();setOpen(true);}}}>
   <span>{value(metric)} {unit}</span><ChevronDown size={12} aria-hidden="true"/>
  </button>
  {open&&<div ref={menu} className="note-statistics-menu" role="menu" aria-label={t('scratch.stats_title')} onKeyDown={event=>{
   const items=[...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')];const at=items.indexOf(document.activeElement as HTMLButtonElement);
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
   if(event.key==='Tab'){close();}
   if(['ArrowUp','ArrowDown','Home','End'].includes(event.key)){event.preventDefault();items[event.key==='Home'?0:event.key==='End'?items.length-1:(at+(event.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus();}
  }}>
   {metrics.map(key=><button type="button" key={key} role="menuitemradio" tabIndex={-1} aria-checked={key===metric} onClick={()=>{
    setMetric(key);try{localStorage.setItem(preference,key);}catch{/* Counting stays available when local storage is blocked. */}close();
   }}><Check size={14} aria-hidden="true" style={{visibility:key===metric?'visible':'hidden'}}/><span>{t('scratch.stats_'+key)}</span><span className="note-statistics-value">{value(key)}</span></button>)}
  </div>}
 </div>;
}
