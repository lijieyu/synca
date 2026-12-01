import {createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {ImagePreview} from '../components/ImagePreview';
import type {PreviewImage} from './imagePreview';

export function mountImagePreview(images:PreviewImage[],index:number,token:string,onClosed:()=>void):()=>void {
 const host=document.createElement('div');host.className='image-preview-host';document.body.append(host);
 const root=createRoot(host),focus=document.activeElement instanceof HTMLElement?document.activeElement:null;
 const scroll=[...document.body.querySelectorAll<HTMLElement>('*')].filter(element=>element.scrollTop||element.scrollLeft).map(element=>({element,top:element.scrollTop,left:element.scrollLeft}));
 const viewport={x:window.scrollX,y:window.scrollY};
 const inert=[...document.body.children].filter((child):child is HTMLElement=>child instanceof HTMLElement&&child!==host).map(element=>({element,value:element.inert}));
 const overflow=document.body.style.overflow;document.body.style.overflow='hidden';inert.forEach(({element})=>{element.inert=true;});
 let closed=false;
 const close=()=>{if(closed)return;closed=true;window.removeEventListener('keydown',escape,true);root.unmount();host.remove();inert.forEach(({element,value})=>{element.inert=value;});document.body.style.overflow=overflow;scroll.forEach(({element,top,left})=>{if(element.isConnected){element.scrollTop=top;element.scrollLeft=left;}});window.scrollTo(viewport.x,viewport.y);if(focus?.isConnected)focus.focus({preventScroll:true});onClosed();};
 // Clicking an unfocusable image can move focus to body. Own Escape for the
 // modal's lifetime, before background dialogs and app shortcuts receive it.
 const escape=(event:KeyboardEvent)=>{
  if(event.key!=='Escape'||event.isComposing||event.keyCode===229)return;
  event.preventDefault();event.stopImmediatePropagation();close();
 };
 window.addEventListener('keydown',escape,true);
 root.render(createElement(ImagePreview,{images,initialIndex:index,token,onClose:close}));
 return close;
}

