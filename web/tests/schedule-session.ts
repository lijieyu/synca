import { createElement, useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { api } from '../src/api/client';
import { useSchedule } from '../src/components/Schedule';

// The acceptance page uses a fixed clock and a synthetic calendar. Record every
// commit so a stale first frame can't hide behind the following network reply.
export async function firstScheduleFrames() {
  const calendar = await api.schedule();
  const root = createRoot(document.createElement('div'));
  const frames: Array<[string | null, string | null]> = [];
  function Probe({ account }: { account: string | null }) {
    const { c } = useSchedule(account && 'fixture-' + account, account);
    useLayoutEffect(() => { frames.push([account, c?.range ?? null]); });
    return null;
  }
  try {
    localStorage.setItem('synca.calendar.alpha', JSON.stringify({ ...calendar, range: 'week' }));
    localStorage.setItem('synca.calendar.beta', JSON.stringify({ ...calendar, range: 'month' }));
    localStorage.setItem('synca.calendar.stale', JSON.stringify({ ...calendar, today: '2020-01-01' }));
    for (const account of ['alpha', 'beta', 'stale', null]) {
      flushSync(() => root.render(createElement(Probe, { account })));
    }
    return frames;
  } finally {
    root.unmount();
    for (const account of ['alpha','beta','stale']) localStorage.removeItem('synca.calendar.' + account);
  }
}
