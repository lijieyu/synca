import { useLayoutEffect, useId, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { classifyRecordCopy } from '../utils/imageCopyPolicy';
import {captionFoldHeight,recordFoldHeight} from '../utils/recordFold';

/** Fold measured rendered rows, preserving complete images and a separately readable caption. */
export function ExpandableMessageText({ text, children }: { text: string; children: ReactNode }) {
 const {t}=useTranslation();
 const content=useRef<HTMLDivElement>(null);
 const [expanded,setExpanded]=useState(false);
 const [layout,setLayout]=useState({height:null as number|null,caption:450,overflowing:false});
 const id=useId();
 useLayoutEffect(()=>{
  const element=content.current;if(!element)return;
  let frame=0;
  const measure=()=>{
   const caption=element.querySelector<HTMLElement>('.record-caption');
   const images=[...element.querySelectorAll<HTMLElement>('.markdown-image-row > span')];
   const root=element.getBoundingClientRect();
   const rows:{top:number;bottom:number}[]=[];
   for(const image of images){const rect=image.getBoundingClientRect();const top=rect.top-root.top,bottom=rect.bottom-root.top;
    const row=rows.find(item=>Math.abs(item.top-top)<2);if(row)row.bottom=Math.max(row.bottom,bottom);else rows.push({top,bottom});}
   rows.sort((a,b)=>a.top-b.top);
   const policy=classifyRecordCopy(text);
   const kind=policy.kind==='text'?(images.length?'mixed':'text'):'images';
   const captionLimit=captionFoldHeight(rows[0]?rows[0].bottom-rows[0].top:0);
   const captionOverflow=kind==='mixed'&&!!caption&&caption.scrollHeight>captionLimit+1;
   const height=recordFoldHeight(kind,element.scrollHeight,rows);
   const next={height,caption:captionLimit,overflowing:height!==null||captionOverflow};
   setLayout(old=>old.height===next.height&&old.caption===next.caption&&old.overflowing===next.overflowing?old:next);
  };
  const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(measure);};
  measure();
  const observer=new ResizeObserver(schedule);
  observer.observe(element);
  for(const child of element.querySelectorAll('.message-markdown,.record-caption,.markdown-image-row,.markdown-image-row > span'))observer.observe(child);
  element.addEventListener('load',schedule,true);
  return()=>{cancelAnimationFrame(frame);observer.disconnect();element.removeEventListener('load',schedule,true);};
 },[text,children,expanded]);
 return <>
  <div ref={content} id={id} className={`message-content${expanded?'':' message-content-collapsed'}`}
   style={{'--record-fold-height':layout.height===null?'none':`${layout.height}px`,'--record-caption-height':`${layout.caption}px`} as CSSProperties}
   onFocusCapture={event=>{
    if(expanded||!(event.target instanceof HTMLElement))return;
    const target=event.target.getBoundingClientRect(),bounds=event.currentTarget.getBoundingClientRect();
    const caption=event.target.closest('.record-caption')?.getBoundingClientRect();
    // Visible image clicks must not move their own hit target by expanding the caption.
    if(target.bottom>Math.min(bounds.bottom,caption?.bottom??Infinity)+1||target.top<bounds.top-1)setExpanded(true);
   }}>{children}</div>
  {layout.overflowing&&<button className="message-expand" aria-expanded={expanded} aria-controls={id} onClick={()=>setExpanded(!expanded)}>{t(expanded?'message_bubble.collapse':'message_bubble.expand')}</button>}
 </>;
}
