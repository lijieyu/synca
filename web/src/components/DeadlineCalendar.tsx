import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const asDate = (day: string) => new Date(day + 'T12:00:00Z');
const iso = (date: Date) => date.toISOString().slice(0, 10);
function offset(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(date.getUTCDate() + days);
  return next;
}
function shift(day: string, months: number) {
  const next = asDate(day);
  const preferred = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const last = new Date(next);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  next.setUTCDate(Math.min(preferred, last.getUTCDate()));
  return next;
}
export function DeadlineCalendar({
  value,
  today,
  select,
  locale,
  previous,
  next,
}: {
  value: string;
  today: string;
  select: (day: string) => void;
  locale: string;
  previous: string;
  next: string;
}) {
  // Dates are account-local calendar days, independent of this device's offset.
  const [cursor, move] = useState(value);
  const first = asDate(cursor.slice(0, 7) + '-01');
  const start = offset(first, -((first.getUTCDay() + 6) % 7));
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
  const weekday = format({ weekday: 'narrow' });
  const accessible = format({ dateStyle: 'full' });
  const heading = format({ month: 'long', year: 'numeric' }).format(first);
  const grid = useRef<HTMLDivElement>(null);
  const focus = useRef(false);
  useLayoutEffect(() => {
    if (focus.current) grid.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
    focus.current = false;
  }, [cursor]);
  function navigate(date: Date, keyboard = false) {
    if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return;
    if (keyboard && iso(date) === cursor) {
      grid.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
      return;
    }
    focus.current = keyboard;
    move(iso(date));
  }
  return (
    <div className="deadline-calendar">
      <div className="month-nav">
        <strong aria-live="polite">{heading}</strong>
        <button type="button" aria-label={previous} onClick={() => navigate(shift(cursor, -1))}>
          <ChevronLeft size={16} />
        </button>
        <button type="button" aria-label={next} onClick={() => navigate(shift(cursor, 1))}>
          <ChevronRight size={16} />
        </button>
      </div>
      <div
        className="month-grid"
        ref={grid}
        role="group"
        aria-label={heading}
        onKeyDown={(e) => {
          const active = e.target instanceof HTMLButtonElement ? e.target.dataset.date : undefined;
          if (!active) return;
          const delta: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: 7, ArrowUp: -7 };
          if (e.key in delta) navigate(offset(asDate(active), delta[e.key]), true);
          else if (e.key === 'PageUp' || e.key === 'PageDown')
            navigate(shift(active, e.key === 'PageUp' ? -1 : 1), true);
          else return;
          e.preventDefault();
        }}
      >
        {Array.from({ length: 7 }, (_, i) => (
          <span aria-hidden="true" key={i}>
            {weekday.format(offset(start, i))}
          </span>
        ))}
        {Array.from({ length: 42 }, (_, i) => {
          const d = offset(start, i);
          if (d.getUTCFullYear() < 1 || d.getUTCFullYear() > 9999) return <span key={i} />;
          const key = iso(d);
          return (
            <button
              type="button"
              key={key}
              data-date={key}
              tabIndex={key === cursor ? 0 : -1}
              data-other={d.getUTCMonth() !== first.getUTCMonth() || undefined}
              aria-current={key === today ? 'date' : undefined}
              aria-pressed={key === value}
              aria-label={accessible.format(d)}
              onClick={() => {
                navigate(d);
                select(key);
              }}
            >
              {d.getUTCDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}
