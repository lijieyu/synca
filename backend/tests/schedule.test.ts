import { expect, it } from 'vitest';
import { calendar, deadlineSchema, localMinute } from '../src/schedule.js';
import { simpleDeadline } from '../src/deadlineRecognition.js';
const cfg = { range: 'week' as const, friday: true, china: true, smart: false, zone: 'Asia/Shanghai' };
it('uses the account day, statutory weekend and end of month', () => {
  const c = calendar(cfg, new Date('2026-05-03T16:00Z'));
  expect(c.today).toBe('2026-05-04');
  expect(c.bounds.week[1]).toBe('2026-05-09');
  expect(c.bounds.month[1]).toBe('2026-05-31');
  expect(localMinute('UTC', new Date('2026-05-03T16:00Z'))).toBe('2026-05-03T16:00');
  expect(simpleDeadline('今天真开心', c)).toBeUndefined();
  expect(simpleDeadline('明天下午3点前交报告', c)).toBe('2026-05-05T15:00');
  expect(calendar({ ...cfg, china: false }, new Date('2026-05-04')).bounds.week[1]).toBe('2026-05-08');
  expect(calendar({ ...cfg, friday: false }, new Date('2026-05-04')).bounds.week[1]).toBe('2026-05-10');
});
it('deduplicates shortcuts and validates dates', () => {
  const c = calendar(cfg, new Date('2026-12-31'));
  expect(new Set(c.shortcuts).size).toBe(c.shortcuts.length);
  expect(c.bounds.nextWeek).toEqual(['2027-01-04', '2027-01-08']);
  for (const s of ['2025-02-29', '2026-04-31', '2026-05-01T25:05', '2026-02-01T12:30Z'])
    expect(deadlineSchema.safeParse(s).success).toBe(false);
  expect(deadlineSchema.safeParse('2028-02-29T23:59').success).toBe(true);
});
