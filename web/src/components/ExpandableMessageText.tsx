import { useLayoutEffect, useId, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { classifyRecordCopy } from '../utils/imageCopyPolicy';
import {recordFoldHeight} from '../utils/recordFold';

/** Measure the natural body separately from its compact preview. */
export function ExpandableMessageText({ text, children }: { text: string; children: ReactNode }) {
 const {t}=useTranslation();
 const content=useRef<HTMLDivElement>(null);
 const body=useRef<HTMLDivElement>(null);
 const [expanded,setExpanded]=useState(false);
 const [layout,setLayout]=useState({height:null as number|null,overflowing:false});
 const id=useId();
 useLayoutEffect(()=>{
  const element=body.current;if(!element)return;
  let frame=0;
  const measure=()=>{
   const images=element.querySelectorAll('.markdown-image-row > span');
   const policy=classifyRecordCopy(text);
   const kind=policy.kind==='text'?(images.length?'mixed':'text'):'images';
   const lineHeight=parseFloat(getComputedStyle(element).lineHeight);
   const height=recordFoldHeight(kind,element.getBoundingClientRect().height,lineHeight);
   const next={height,overflowing:height!==null};
   setLayout(old=>old.height===next.height&&old.overflowing===next.overflowing?old:next);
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
  <div ref={content} id={id} className={`message-content${!expanded&&layout.overflowing?' message-content-collapsed message-content-folded':''}`}
   style={{'--record-fold-height':layout.height===null?'none':`${layout.height}px`} as CSSProperties}
   onFocusCapture={event=>{
    if(expanded||!(event.target instanceof HTMLElement))return;
    const target=event.target.getBoundingClientRect(),bounds=event.currentTarget.getBoundingClientRect();
    const caption=event.target.closest('.record-caption')?.getBoundingClientRect();
    // Visible image clicks must not move their own hit target by expanding the caption.
    if(event.currentTarget.scrollTop>0||target.bottom>Math.min(bounds.bottom,caption?.bottom??Infinity)+1||target.top<bounds.top-1)setExpanded(true);
   }}><div className="record-content-body" ref={body}>{children}</div></div>
  {layout.overflowing&&<button className="message-expand" aria-expanded={expanded} aria-controls={id} onClick={()=>setExpanded(!expanded)}>{t(expanded?'message_bubble.collapse':'message_bubble.expand')}</button>}
 </>;
}
