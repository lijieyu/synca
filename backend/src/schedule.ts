import { z } from 'zod';
import { sql } from 'kysely';
import { DEFAULT_TIMEZONE_OFFSET_SECONDS } from './usagePolicy.js';
import { db } from './db.js';
import { nextMessageTimestamp } from './messageRevision.js';

// Calendar dates and minute-precision wall times use the account's IANA zone.
// A date without a time stays pending for the entire local day.
export const deadlineSchema = z
  .union([z.iso.date(), z.iso.datetime({ local: true, precision: -1 }).refine((s) => s.length === 16)])
  .describe('YYYY-MM-DD or YYYY-MM-DDTHH:mm in account local time. A date alone lasts through that day.');
export const ranges = ['today', 'tomorrow', 'week', 'nextWeek', 'month', 'overdue', 'all'] as const;
const defaultRange = 'all' as const;
export const settingsSchema = z
  .object({
    range: z.enum(ranges),
    scheduleBadge: z.boolean().optional(),
    friday: z.boolean(),
    china: z.boolean(),
    smart: z.boolean(),
    zone: z
      .string()
      .max(64)
      .refine((s) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: s });
          return true;
        } catch {
          return false;
        }
      }),
  })
  .strict();
type Settings = z.infer<typeof settingsSchema>;
export function localMinute(zone: string, now = new Date()) {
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
function shift(day: string, n: number) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}
// State Council annual notices, 国办发明电 2025 and 2026. Unknown years use weekdays.
const breaks = [
  ['2026-01-01', '2026-01-03'],
  ['2026-02-15', '2026-02-23'],
  ['2026-04-04', '2026-04-06'],
  ['2026-05-01', '2026-05-05'],
  ['2026-06-19', '2026-06-21'],
  ['2026-09-25', '2026-09-27'],
  ['2026-10-01', '2026-10-07'],
  ['2027-01-01', '2027-01-03'],
  ['2027-02-05', '2027-02-13'],
  ['2027-04-03', '2027-04-05'],
  ['2027-05-01', '2027-05-05'],
  ['2027-06-09', '2027-06-09'],
  ['2027-09-15', '2027-09-15'],
  ['2027-10-01', '2027-10-07'],
];
const work = new Set([
  '2026-01-04',
  '2026-02-14',
  '2026-02-28',
  '2026-05-09',
  '2026-09-20',
  '2026-10-10',
  '2027-01-31',
  '2027-02-14',
  '2027-05-08',
  '2027-09-26',
  '2027-10-09',
]);
const weekday = (day: string) => (new Date(day).getUTCDay() + 6) % 7;
export function calendar(p: Settings, now = new Date()) {
  const minute = localMinute(p.zone, now),
    today = minute.slice(0, 10),
    tomorrow = shift(today, 1);
  const monday = shift(today, -weekday(today)),
    next = shift(monday, 7);
  const working = (d: string) =>
    p.china && p.friday
      ? work.has(d) || (weekday(d) < 5 && !breaks.some(([a, b]) => a <= d && d <= b))
      : weekday(d) < 5;
  const last = (start: string, weekend: boolean) => {
    for (let i = weekend ? 6 : 4; i >= 0; i--) {
      const d = shift(start, i);
      if ((weekend && !p.friday) || working(d)) return d;
    }
    return shift(start, 6);
  };
  const weekEnd = last(monday, true);
  const week = weekEnd < today ? today : weekEnd;
  const month = shift(shift(today.slice(0, 8) + '01', 32).slice(0, 8) + '01', -1);
  let first = next;
  while (!working(first)) first = shift(first, 1);
  const friday = last(monday, p.china && p.friday);
  const shortcuts = [...new Set([today, tomorrow, ...(friday >= today ? [friday] : []), first])];
  return {
    ...p,
    today,
    tomorrow,
    shortcuts,
    bounds: {
      today: ['', today],
      tomorrow: [tomorrow, tomorrow],
      week: ['', week],
      nextWeek: [next, last(next, true)],
      month: ['', month],
      overdue: ['', today],
      all: ['', '9999-12-31'],
    },
  };
}
export type Calendar = ReturnType<typeof calendar>;
export async function scheduleFor(userId: string, zone?: string, now = new Date()) {
  const read = async () =>
    (await sql<{ config: string }>`SELECT config FROM schedule_settings WHERE user_id=${userId}`.execute(db))
      .rows[0];
  const row = await read();
  if (row) return calendar(settingsSchema.parse(JSON.parse(row.config)), now);
  if (!zone) {
    // Before the first calendar-aware client signs in, reuse the existing account offset.
    const user = await db
      .selectFrom('users')
      .select('timezone_offset_seconds')
      .where('id', '=', userId)
      .executeTakeFirst();
    const offset = user?.timezone_offset_seconds ?? DEFAULT_TIMEZONE_OFFSET_SECONDS;
    const sign = offset < 0 ? '-' : '+';
    const digits = (n: number) => String(n).padStart(2, '0');
    const fallback =
      sign +
      digits(Math.floor(Math.abs(offset) / 3600)) +
      ':' +
      digits(Math.floor(Math.abs(offset) / 60) % 60);
    return calendar(
      {
        range: defaultRange,
        friday: false,
        china: false,
        smart: false,
        zone: settingsSchema.shape.zone.safeParse(fallback).success ? fallback : 'UTC',
      },
      now,
    );
  }
  const initial: Settings = {
    range: defaultRange,
    friday: false,
    china: zone === 'Asia/Shanghai',
    smart: false,
    zone,
  };
  const result =
    await sql`INSERT OR IGNORE INTO schedule_settings(user_id,config) VALUES(${userId},${JSON.stringify(initial)})`.execute(
      db,
    );
  const config =
    result.numAffectedRows === 1n ? initial : settingsSchema.parse(JSON.parse((await read())!.config));
  return calendar(config, now);
}
export async function saveSettings(userId: string, patch: Partial<Settings>, inheritScheduleBadge = false) {
  await db.transaction().execute(async (trx) => {
    const row = (
      await sql<{ config: string }>`SELECT config FROM schedule_settings WHERE user_id=${userId}`.execute(trx)
    ).rows[0];
    const config = settingsSchema.parse({
      ...(row
        ? JSON.parse(row.config)
        : {
            range: defaultRange,
            friday: false,
            china: patch.zone === 'Asia/Shanghai',
            smart: false,
            zone: 'UTC',
          }),
      ...patch,
    });
    if (patch.smart === false) await sql`DELETE FROM deadline_jobs WHERE user_id=${userId}`.execute(trx);
    // A legacy device must never overwrite an explicit choice made on another client.
    if (inheritScheduleBadge && config.scheduleBadge === undefined) config.scheduleBadge = true;
    await sql`INSERT INTO schedule_settings(user_id,config) VALUES(${userId},${JSON.stringify(config)})
   ON CONFLICT(user_id) DO UPDATE SET config=excluded.config`.execute(trx);
  });
  return scheduleFor(userId);
}
export function dueFilter(c: Calendar, range: Settings['range'] | 'none', now = new Date()) {
  if (range === 'none') return sql<boolean>`deadline IS NULL`;
  if (range === 'overdue')
    return sql<boolean>`deadline IS NOT NULL AND CASE WHEN length(deadline)=10 THEN deadline < ${c.today} ELSE deadline < ${localMinute(c.zone, now)} END`;
  const [a, b] = c.bounds[range];
  return sql<boolean>`deadline >= ${a} AND deadline <= ${b + 'T23:59'}`;
}
export async function scheduleCount(userId: string, c: Calendar) {
  const row = await db
    .selectFrom('messages')
    .select((eb) => eb.fn.countAll<number>().as('n'))
    .where('user_id', '=', userId)
    .where('is_deleted', '=', 0)
    .where('is_cleared', '=', 0)
    .where('scratchpad_asset', '=', 0)
    .where('collected_at', 'is', null)
    .where(dueFilter(c, c.range))
    .executeTakeFirstOrThrow();
  return Number(row.n);
}
export async function setDeadline(userId: string, id: string, version: string, deadline: string | null, lease?: string) {
  const result = await db
    .updateTable('messages')
    .set({ deadline, updated_at: nextMessageTimestamp(new Date().toISOString()) })
    .$if(lease !== undefined, q => q.where(sql<boolean>`EXISTS (
        SELECT 1 FROM deadline_jobs j JOIN users u ON j.user_id=u.id JOIN schedule_settings s ON s.user_id=u.id
        WHERE j.message_id=messages.id AND j.lease=${lease} AND j.revision=messages.updated_at
        AND json_extract(s.config,'$.smart')=1 AND (u.lifetime_purchased_at IS NOT NULL OR u.subscription_expires_at>${new Date().toISOString()})
    )`))
    .where('id', '=', id)
    .where('user_id', '=', userId)
    .where('updated_at', '=', version)
    .where('scratchpad_asset', '=', 0)
    .where('is_deleted', '=', 0)
    .where('collected_at', 'is', null)
    .where('is_cleared', '=', 0)
    .executeTakeFirst();
  return result.numUpdatedRows === 1n;
}
