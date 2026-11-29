import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {recordImageLayout} from '../utils/recordImageLayout';

/** Match widths after late image loads and resizes without changing document order or image nodes. */
export function RecordImageRow({children}:{children:ReactNode}) {
 const root=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  const row=root.current;if(!row)return;let frame=0;
  const measure=()=>{
   const items=[...row.children] as HTMLElement[];
   const available=row.clientWidth,gap=Number.parseFloat(getComputedStyle(row).columnGap)||0;
   const widths=items.map(item=>Number.parseFloat(item.style.getPropertyValue('--image-width'))||160);
   const packed=recordImageLayout(widths,available,gap).flat();
   items.forEach((item,i)=>{const value=`${Math.floor((packed[i]??160)*100)/100}px`;if(item.style.getPropertyValue('--record-image-width')!==value)item.style.setProperty('--record-image-width',value);});
  };
  const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(measure);};
  const observer=new ResizeObserver(schedule);observer.observe(row);
  row.addEventListener('load',schedule,true);measure();
  return()=>{cancelAnimationFrame(frame);observer.disconnect();row.removeEventListener('load',schedule,true);};
 },[children]);
 return <div ref={root} className="markdown-image-row record-image-row">{children}</div>;
}
