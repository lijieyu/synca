import {useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import type {SyncaMessage} from '../api/client';
import {observeFeed} from '../utils/feedViewport';

const groupSize = 16;
const windowThreshold = 96;
const keepState = '[aria-expanded="true"],[data-record-in-use],:focus-within';

type Records = {
  records: readonly SyncaMessage[];
  render: (record: SyncaMessage) => ReactNode;
};

function RecordGroup({records, render, reveal, initial}: Records & {reveal: boolean; initial: boolean}) {
  const {t} = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  // Null mounts the real rows. A positive spacer keeps the last measured
  // height, and zero denotes a group the user has not visited yet.
  const [spacer, setSpacer] = useState<number | null>(initial ? null : 0);
  const focus = useRef<'first' | 'last' | null>(null);
  const mounted = spacer === null || reveal;

  useLayoutEffect(() => {
    const group = ref.current!;
    return observeFeed(group, entry => {
      if (entry.isIntersecting) {
        setSpacer(null);
      } else if (mounted && !reveal) {
        // Never discard a selection, menu, expanded paragraph or pending operation.
        const selection = document.getSelection();
        if (group.matches(':focus-within') || group.querySelector(keepState) ||
            (selection && !selection.isCollapsed && selection.containsNode(group, true))) return;
        setSpacer(entry.boundingClientRect.height);
      }
    });
  }, [mounted, reveal]);

  useLayoutEffect(() => {
    if (!mounted || !focus.current) return;
    const rows = ref.current!.querySelectorAll<HTMLElement>('[data-message-id]');
    const row = rows[focus.current === 'last' ? rows.length - 1 : 0];
    focus.current = null;
    row?.focus();
  }, [mounted]);

  // A focusable placeholder also supports keyboard traversal across an unvisited group.
  return mounted
    ? <div ref={ref}>{records.map(render)}</div>
    : <div ref={ref} tabIndex={0} aria-label={t('message_list.loading')}
        style={{height:spacer || records.reduce((h,m) => h + (m.type === 'image' ? 240 : 110), 0)}}
        onFocus={event => {
          const from = event.relatedTarget;
          const backwards = from instanceof Node &&
            (event.currentTarget.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
          focus.current = backwards ? 'last' : 'first';
          setSpacer(null);
        }}/>;
}

export function FeedRecords({records, render, target, fromTop}: Records & {target?:string; fromTop: boolean}) {
  if (records.length <= windowThreshold || typeof IntersectionObserver === 'undefined') return records.map(render);
  const groups = [];
  for (let start = 0; start < records.length; start += groupSize) {
    const items = records.slice(start, start + groupSize);
    groups.push(<RecordGroup key={start} records={items} render={render}
      initial={fromTop ? start === 0 : start + groupSize + 8 >= records.length}
      reveal={!!target && items.some(item => item.id === target)}/>);
  }
  return groups;
}
