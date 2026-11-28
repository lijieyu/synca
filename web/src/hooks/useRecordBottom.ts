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
    if (list) atBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight <= BOTTOM_TOLERANCE;
  }, []);

  useLayoutEffect(() => {
    const update = previous.current.scope !== scope ? 'scope' : previous.current.sendRequest !== sendRequest ? 'send' : 'layout';
    previous.current = { scope, sendRequest, revealingSearch };
    const list = listRef.current;
    if (!list || !shouldFollowRecordBottom(update, atBottom.current, revealingSearch)) return;
    atBottom.current = true;
    list.scrollTop = list.scrollHeight;
  });

  useLayoutEffect(() => {
    const list = listRef.current;
    const content = contentRef.current;
    if (!list || !content) return;
    const layout = new ResizeObserver(() => {
      if (shouldFollowRecordBottom('layout', atBottom.current, previous.current.revealingSearch)) {
        list.scrollTop = list.scrollHeight;
      }
    });
    layout.observe(list);
    layout.observe(content);
    return () => layout.disconnect();
  }, [scope]);

  return { listRef, contentRef, recordScroll };
}
