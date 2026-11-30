import { useCallback, useLayoutEffect, useRef } from 'react';
import { shouldFollowRecordBottom } from '../utils/recordScroll';

const BOTTOM_TOLERANCE = 4;

export function useRecordBottom(scope: string | null, sendRequest: number, revealingSearch: boolean) {
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const previous = useRef({ scope: null as string | null, sendRequest, revealingSearch });

  const recordScroll = useCallback(() => {
    const list = listRef.current;
    // Layout/scroll anchoring also dispatch scroll events. Only explicit user input
    // releases following; otherwise late text measurement can strand us above bottom.
    if (list && list.scrollHeight-list.scrollTop-list.clientHeight<=BOTTOM_TOLERANCE) atBottom.current=true;
  }, []);

  useLayoutEffect(() => {
    const update = previous.current.scope !== scope ? 'scope' : previous.current.sendRequest !== sendRequest ? 'send' : 'layout';
    previous.current = { scope, sendRequest, revealingSearch };
    if(revealingSearch){atBottom.current=false;return;}
    const list = listRef.current;
    if (!list || !shouldFollowRecordBottom(update, atBottom.current, false)) return;
    atBottom.current = true;
    list.scrollTop = list.scrollHeight;
  });

  useLayoutEffect(() => {
    const list = listRef.current, content = contentRef.current;
    if (!list || !content) return;
    let frame=0,touchY=0;
    const anchor=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        if(shouldFollowRecordBottom('layout',atBottom.current,previous.current.revealingSearch))list.scrollTop=list.scrollHeight;
      });
    };
    const wheel=(event:WheelEvent)=>{if(event.deltaY<0)atBottom.current=false;};
    const key=(event:KeyboardEvent)=>{
      if(['ArrowUp','PageUp','Home','Tab'].includes(event.key)||(event.key===' '&&event.shiftKey))atBottom.current=false;
    };
    const touchStart=(event:TouchEvent)=>{touchY=event.touches[0]?.clientY??0;};
    const touchMove=(event:TouchEvent)=>{const y=event.touches[0]?.clientY??touchY;if(y>touchY)atBottom.current=false;touchY=y;};
    const pointer=(event:PointerEvent)=>{
      const rect=list.getBoundingClientRect();
      if(event.clientX>=rect.right-16||event.button===1)atBottom.current=false;
    };
    const layout = new ResizeObserver(anchor);
    layout.observe(list);layout.observe(content);
    list.addEventListener('wheel',wheel,{passive:true});list.addEventListener('keydown',key);
    list.addEventListener('touchstart',touchStart,{passive:true});list.addEventListener('touchmove',touchMove,{passive:true});
    list.addEventListener('pointerdown',pointer);
    anchor();
    return () => {
      layout.disconnect();cancelAnimationFrame(frame);
      list.removeEventListener('wheel',wheel);list.removeEventListener('keydown',key);
      list.removeEventListener('touchstart',touchStart);list.removeEventListener('touchmove',touchMove);list.removeEventListener('pointerdown',pointer);
    };
  }, [scope]);

  const stopFollowingBottom = useCallback(() => { atBottom.current = false; }, []);
  return { listRef, contentRef, recordScroll, stopFollowingBottom };
}
