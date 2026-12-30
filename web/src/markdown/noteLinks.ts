import type {EditorProps,EditorView} from '@tiptap/pm/view';

// Keep single-click and context-menu actions on the same protocols as the host.
export function canOpenNoteLink(url:string,httpsOnly=false){
 return httpsOnly ? /^https:\/\//i.test(url) : /^(?:https?:\/\/|mailto:|tel:)/i.test(url);
}

const tapSlop=10;
const longPressMs=450;

function noteLink(target:EventTarget|null){
 return target instanceof Element ? target.closest<HTMLAnchorElement>('a[href]') : null;
}

export function noteLinkEvents(open:(url:string)=>void,httpsOnly=false):NonNullable<EditorProps['handleDOMEvents']>{
 let tap:{link:HTMLAnchorElement;x:number;y:number;time:number}|undefined;
 const activate=(view:EditorView,event:Event,link:HTMLAnchorElement)=>{
  const url=link.getAttribute('href')??'';
  if(!view.editable||view.composing||!event.isTrusted||!view.dom.contains(link)||
     !window.getSelection()?.isCollapsed||!canOpenNoteLink(url,httpsOnly))return false;
  event.preventDefault();
  open(url);
  return true;
 };
 return {
  click(view,event){
   const link=noteLink(event.target);
   if(!link)return false;
   // Touch activation belongs to touchend, including the decision to ignore a long press.
   const fromTouch=event instanceof PointerEvent&&event.pointerType==='touch'&&event.detail>0;
   if(!fromTouch&&event.button===0&&event.detail<=1&&!event.shiftKey&&!event.altKey&&activate(view,event,link))return true;
   event.preventDefault();
   return true;
  },
  // A focused WebKit editor can consume a tap without dispatching a click.
  // Only claim a stationary tap at touchend. Prevent its mouse events and keyboard focus.
  touchstart(_view,event){
   const link=noteLink(event.target),touch=event.touches[0];
   tap=link&&event.touches.length===1?{link,x:touch.clientX,y:touch.clientY,time:event.timeStamp}:undefined;
   return false;
  },
  touchmove(_view,event){
   const touch=event.touches[0];
   if(tap&&(event.touches.length!==1||Math.hypot(touch.clientX-tap.x,touch.clientY-tap.y)>tapSlop))tap=undefined;
   return false;
  },
  touchcancel(){tap=undefined;return false;},
  touchend(view,event){
   const start=tap;tap=undefined;
   if(!start||!event.cancelable||event.touches.length||event.timeStamp-start.time>=longPressMs)return false;
   const end=event.changedTouches[0];
   if(!end||Math.hypot(end.clientX-start.x,end.clientY-start.y)>tapSlop||
      noteLink(document.elementFromPoint(end.clientX,end.clientY))!==start.link)return false;
   return activate(view,event,start.link);
  },
 };
}
