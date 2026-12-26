import { scheduleWrites } from '../utils/scheduleWrites';
import { SettingsSelect } from './SettingsSelect';
import { DeadlineCalendar } from './DeadlineCalendar';
import { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarDays, Clock, Lock, X } from 'lucide-react';
import { api, type SyncaMessage } from '../api/client';
import './Schedule.css';

const labels = {
  today: ['今天', '今天', 'Today'],
  tomorrow: ['明天', '明天', 'Tomorrow'],
  week: ['本周', '本週', 'This week'],
  nextWeek: ['下周', '下週', 'Next week'],
  month: ['本月', '本月', 'This month'],
  sidebarOverdue: ['逾期', '逾期', 'Overdue'],
  overdue: ['已逾期', '已逾期', 'Overdue'],
  all: ['全部日程', '全部日程', 'All scheduled'],
  agenda: ['日程', '日程', 'Schedule'],
  due: ['截止时间', '截止時間', 'Deadline'],
  remove: ['移除截止时间', '移除截止時間', 'Remove deadline'],
  apply: ['确定', '確定', 'Apply'],
  cancel: ['取消', '取消', 'Cancel'],
  weekEnd: ['本周结束日', '本週結束日', 'Week ends on'],
  friday: ['周五', '週五', 'Friday'],
  sunday: ['周日', '週日', 'Sunday'],
  previous: ['上个月', '上個月', 'Previous month'],
  next: ['下个月', '下個月', 'Next month'],
  quick: ['快捷选择', '快速選擇', 'Quick dates'],
  clearTime: ['清除时间', '清除時間', 'Clear time'],
  china: ['最后一个工作日（中国大陆）', '最後一個工作日（中國大陸）', 'Last working day (mainland China)'],
  chinaHint: [
    '按法定调休安排，周六补班时本周算到周六。',
    '按法定調休安排，週六補班時本週算到週六。',
    'Follows public holidays and adjusted workdays. If Saturday is a make-up workday, the week includes Saturday.',
  ],
  smart: ['AI识别截止时间', 'AI識別截止時間', 'Detect deadlines with AI'],
  badge: ['当前日程', '目前日程', 'Current schedule'],
  allTasks: ['全部待办', '全部待辦', 'All pending'],
  scope: ['徽标计数范围', '徽標計數範圍', 'Badge count'],
  includesLate: ['含逾期', '含逾期', 'Includes overdue tasks'],
  empty: ['这个范围内没有待办', '這個範圍內沒有待辦', 'No tasks in this range'],
  error: ['未能保存，请刷新后重试', '未能儲存，請重新整理後重試', 'Could not save, refresh and try again'],
  time: ['时间', '時間', 'Time'],
  addedTo: ['已添加到{day}', '已新增至{day}', 'Added to {day}'],
  addedTask: ['已添加到待办', '已新增至待辦', 'Added to tasks'],
  unsetTime: ['当天结束', '當天結束', 'End of day'],
  hour: ['小时', '小時', 'Hour'],
  minute: ['分钟', '分鐘', 'Minute'],
};
export function useLabels() {
  const { i18n } = useTranslation();
  const i = i18n.language.startsWith('zh') ? (/Hant|TW|HK/.test(i18n.language) ? 1 : 0) : 2;
  return (name: keyof typeof labels) => labels[name][i];
}
const quickRanges = ['today', 'tomorrow', 'week', 'nextWeek', 'month'] as const;
export const ranges = [...quickRanges, 'overdue', 'all'] as const;
type RangeName = (typeof ranges)[number];
export type Prefs = { scheduleBadge?: boolean; range: RangeName; smart: boolean; china: boolean; friday: boolean; zone: string };
export type Schedule = Prefs & {
  today: string;
  tomorrow: string;
  bounds: Record<RangeName, [string, string]>;
  shortcuts: string[];
};
export function minute(zone: string, now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(now)
    .replace(' ', 'T');
}
export const late = (date: string, now: string) => date < now.slice(0, date.length);
export function deadlineDay(d: string, c: Schedule, locale: string, l: ReturnType<typeof useLabels>) {
  return d === c.today
      ? l('today')
      : d === c.tomorrow
        ? l('tomorrow')
        : new Date(d + 'T12:00Z').toLocaleDateString(locale, {
            timeZone: 'UTC',
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            year: d.slice(0, 4) !== c.today.slice(0, 4) ? 'numeric' : undefined,
          });
}

export function agendaRows(rows: SyncaMessage[], c: Schedule, now: string) {
  const [a, b] = c.bounds[c.range];
  const key = (d: string) => (d.length === 10 ? d + 'T24:00' : d);
  return rows
    .filter(
      (m) =>
        !m.isDeleted &&
        !m.isCleared &&
        !m.collectedAt &&
        m.deadline &&
        (c.range === 'overdue' ? late(m.deadline, now) : m.deadline >= a && m.deadline <= b + 'T23:59'),
    )
    .sort((a, b) => key(a.deadline!).localeCompare(key(b.deadline!)));
}
function cachedSchedule(cache: string | null): Schedule | undefined {
  if (!cache) return;
  try {
    const data: Schedule | null = JSON.parse(localStorage.getItem(cache) ?? 'null');
    if (
      data &&
      ranges.includes(data.range) &&
      data.bounds?.[data.range]?.length === 2 &&
      quickRanges.every((key) => data.bounds[key]?.[1]) &&
      minute(data.zone).startsWith(data.today)
    ) return data;
  } catch {
    /* Ignore unreadable or stale calendar snapshots. */
  }
}

export function useSchedule(token: string | null | undefined, account?: string | null) {
  const cache = token && account ? 'synca.calendar.' + account : null;
  const [source, setSource] = useState({token, cache});
  const [c, set] = useState(() => cachedSchedule(cache));
  const [now, tick] = useState(() => c ? minute(c.zone) : '');
  const [pending, setPending] = useState<Partial<Prefs>>({});
  const [error, setError] = useState(false);
  // Reset before any child commits. A passive effect would first render the
  // previous account's range and optimistic changes under the new login.
  if (source.token !== token || source.cache !== cache) {
    const restored = cachedSchedule(cache);
    setSource({token, cache});
    set(restored);
    tick(restored ? minute(restored.zone) : '');
    setPending({});
    setError(false);
  }

  const remember = useCallback(
    (data: Schedule) => {
      if (cache)
        try {
          localStorage.setItem(cache, JSON.stringify(data));
        } catch {
          /* Private storage is optional. */
        }
      set(data);
      tick(minute(data.zone));
    },
    [cache],
  );
  const activeRead = useRef<symbol | null>(null);
  const writes = useRef<ReturnType<typeof scheduleWrites<Prefs, Schedule>> | null>(null);
  const refresh = useCallback(async () => {
    if (!token || writes.current?.busy) return;
    const id = Symbol();
    activeRead.current = id;
    try {
      let data = await api.schedule();
      const desktop = window.syncaDesktop;
      if (desktop && cache && id === activeRead.current) {
        try {
          const legacy = await desktop.preferences();
          if (legacy.scheduleBadge && id === activeRead.current) {
            if (data.scheduleBadge == null && localStorage.getItem(cache)) {
              data = await api.schedule({ inheritScheduleBadge: true });
            }
            if (id === activeRead.current) await desktop.change('scheduleBadge', false);
          }
        } catch {
          // Offline migration must not block loading the calendar.
        }
      }
      if (id === activeRead.current) remember(data);
    } catch {
      /* Old servers and offline launches keep the ordinary inbox available. */
    }
  }, [token, remember, cache]);
  useEffect(() => {
    if (!token) return;
    const queue = scheduleWrites<Prefs, Schedule>(
      patch => api.schedule(patch),
      remember,
      (patch, failed) => { setPending(patch); setError(failed); },
    );
    writes.current = queue;
    // A remount or a login change in the same turn cancels the stale read
    // before it can issue a request with a different session.
    queueMicrotask(() => { if (writes.current === queue) void refresh(); });
    window.addEventListener('focus', refresh);
    return () => {
      activeRead.current = null;
      queue.cancel();
      writes.current = null;
      window.removeEventListener('focus', refresh);
    };
  }, [refresh, token, remember]);
  useEffect(() => {
    if (!token) return;
    const id = setInterval(() => {
      if (!c) {
        void refresh();
        return;
      }
      const t = minute(c.zone);
      tick(t);
      if (!t.startsWith(c.today)) void refresh();
    }, 15000);
    return () => clearInterval(id);
  }, [c, refresh, token]);
  function change(patch: Partial<Prefs>) {
    activeRead.current = null;
    return writes.current?.change(patch);
  }
  const visible = c && Object.keys(pending).length ? { ...c, ...pending } : c;
  return { c: visible, now, refresh, change, error };
}
export const ScheduleContext = createContext<ReturnType<typeof useSchedule> | null>(null);
export function ScheduleSettings({ pro, onUpgrade }: { onUpgrade: () => void; pro?: boolean }) {
  const state = useContext(ScheduleContext),
    l = useLabels();
  const { t } = useTranslation();
  const c = state?.c;
  if (!c || !state) return <p role="status">{l('error')}</p>;
  const weekEnd = !c.friday ? 'sunday' : c.china ? 'china' : 'friday';
  return (
    <div className="settings-pref-group agenda-preferences">
      <div className="settings-preference-row agenda-week-end">
        <span>{l('weekEnd')}</span>
        <SettingsSelect
          label={l('weekEnd')}
          value={weekEnd}
          options={(['sunday', 'friday', 'china'] as const).map(value => ({ value, label: l(value) }))}
          onChange={value => {
            if (value !== weekEnd) void state.change({ friday: value !== 'sunday', china: value === 'china' });
          }}
        />
        {weekEnd === 'china' && <small>{l('chinaHint')}</small>}
      </div>
      <div className="settings-preference-row agenda-scope">
        <span>{l('scope')}</span>
        <div role="group" aria-label={l('scope')} className="agenda-week">
          {(['allTasks', 'badge'] as const).map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={!!c.scheduleBadge === (key === 'badge')}
              onClick={() => {
                if (c.scheduleBadge !== (key === 'badge')) void state.change({ scheduleBadge: key === 'badge' });
              }}
            >
              {l(key)}
            </button>
          ))}
        </div>
      </div>
      {pro === false ? (
        <button type="button" className="settings-preference-row agenda-upgrade" onClick={onUpgrade}
          aria-label={l('smart') + ' · ' + t('account_menu.upgrade_pro')}>
          <span className="agenda-smart">
            {l('smart')} <span><Lock size={11} aria-hidden="true" />Pro</span>
          </span>
          <span className="agenda-locked-switch" aria-hidden="true" />
        </button>
      ) : (
        <label className="settings-preference-row">
          <span className="agenda-smart">{l('smart')}</span>
          <input type="checkbox" role="switch" aria-label={l('smart')} checked={c.smart}
            disabled={!pro} onChange={(e) => void state.change({ smart: e.target.checked })} />
        </label>
      )}
      {state.error && <p role="alert">{l('error')}</p>}
    </div>
  );
}
function DeadlineTime({ time, change }: { time: string; change: (value: string) => void }) {
  const l = useLabels();
  const minute = useRef<HTMLInputElement>(null);
  const parts = time.split(':');
  const update = (index: number, value: string) => {
    const next = [...parts];
    next[index] = value;
    change(next.join(':'));
  };
  return (
    <div className="due-fields" role="group" aria-label={l('time')}>
      <span><Clock size={16} aria-hidden />{l('time')}</span>
      {!time ? (
        <button type="button" className="due-unset" onClick={() => change('18:00')}>{l('unsetTime')}</button>
      ) : (
        <>
          <div className="due-clock">
            {parts.map((part, index) => {
              const limit = index === 0 ? 24 : 60;
              return (
                <input
                  key={index}
                  ref={index === 1 ? minute : undefined}
                  autoFocus={index === 0}
                  aria-label={l(index === 0 ? 'hour' : 'minute')}
                  inputMode="numeric"
                  maxLength={2}
                  value={part}
                  onFocus={e => e.currentTarget.select()}
                  onBlur={e => {
                    const value = e.currentTarget.value;
                    if (value.length === 1) update(index, value.padStart(2, '0'));
                  }}
                  onChange={e => {
                    const value = e.target.value;
                    if (!/^\d{0,2}$/.test(value) || Number(value) >= limit) return;
                    update(index, value);
                    if (!index && value.length === 2) minute.current?.focus();
                  }}
                  onKeyDown={e => {
                    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                      e.preventDefault();
                      const step = e.key === 'ArrowUp' ? 1 : -1;
                      update(index, String((Number(part) + step + limit) % limit).padStart(2, '0'));
                    } else if (!index && (e.key === ':' || e.key === 'Enter')) {
                      e.preventDefault();
                      minute.current?.focus();
                    }
                  }}
                />
              );
            })}
          </div>
          <button type="button" className="due-clear-time" title={l('clearTime')}
            aria-label={l('clearTime')} onClick={() => change('')}>
            <X size={14} />
          </button>
        </>
      )}
    </div>
  );
}

export function Due({
  value,
  save,
  disabled = false,
}: {
  value?: string | null;
  save: (d: string | null) => Promise<void> | void;
  disabled?: boolean;
}) {
  const state = useContext(ScheduleContext),
    l = useLabels(),
    { i18n } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const [open, show] = useState(false);
  useEffect(() => {
    if (open) ref.current?.showModal();
  }, [open]);
  const [shortcut, setShortcut] = useState<(typeof quickRanges)[number]>();
  const [day, date] = useState(''),
    [time, clock] = useState(''),
    [busy, wait] = useState(false),
    [failed, fail] = useState(false);
  const c = state?.c;
  if (!c) return null;
  const describe = (d: string) => deadlineDay(d, c, i18n.language, l);
  const selectedShortcut = shortcut && c.bounds[shortcut][1] === day
    ? shortcut : quickRanges.find(key => c.bounds[key][1] === day);
  const normalizedTime = time && time.split(':').map(part => part.padStart(2, '0')).join(':');
  const expired = value && late(value, state.now);
  const title = value
    ? (expired ? l('overdue') + ' · ' : '') + describe(value.slice(0, 10)) + ' ' + value.slice(11)
    : '';
  async function submit(next: string | null) {
    wait(true);
    try {
      await save(next);
      ref.current?.close();
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        className="due-chip"
        data-level={expired ? 'late' : value?.startsWith(c.today) ? 'today' : ''}
        title={l('due')}
        aria-label={l('due') + ' ' + title}
        aria-haspopup="dialog"
        onClick={() => {
          setShortcut(undefined);
          date(value?.slice(0, 10) || c.today);
          clock(value?.slice(11) || '');
          fail(false);
          show(true);
        }}
      >
        <CalendarDays size={value ? 14 : 17} />
        {title && <span>{title}</span>}
      </button>
      {open && (
        <dialog
          onClose={() => show(false)}
          ref={ref}
          className="due-dialog"
          aria-label={l('due')}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <strong>{l('due')}</strong>
          <fieldset disabled={busy}>
            <DeadlineCalendar
              value={day}
              today={c.today}
              select={next => { setShortcut(undefined); date(next); }}
              locale={i18n.language}
              previous={l('previous')}
              next={l('next')}
            />
            <DeadlineTime time={time} change={clock} />
            <span className="due-caption">{l('quick')}</span>
            <div className="due-quick" lang={i18n.language}>
              {quickRanges.map((key) => {
                const end = c.bounds[key][1];
                return (
                  <button
                    type="button"
                    key={key}
                    title={describe(end)}
                    aria-pressed={key === selectedShortcut}
                    onClick={() => { setShortcut(key); date(end); }}
                  >
                    {l(key)}
                  </button>
                );
              })}
            </div>
            {failed && <div role="alert">{l('error')}</div>}
            <div className="due-end">
              {value && (
                <button className="due-remove" type="button" onClick={() => void submit(null)}>
                  {l('remove')}
                </button>
              )}
              <button type="button" onClick={() => ref.current?.close()}>
                {l('cancel')}
              </button>
              <button
                type="button"
                disabled={!day || (!!time && time.split(':').includes(''))}
                onClick={() => void submit(day + (normalizedTime ? 'T' + normalizedTime : ''))}
              >
                {l('apply')}
              </button>
            </div>
          </fieldset>
        </dialog>
      )}
    </>
  );
}
