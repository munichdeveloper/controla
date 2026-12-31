// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { formatDate, formatRelativeTime } from '@/lib/utils';
import { getLocale, type Locale, setLocale } from '.';
import { formatDateTime, formatDay, formatNumber, formatTime } from './format';

const originalTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'Europe/Berlin';
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-14T12:00:00Z'));
});
afterEach(() => setLocale('de'));
afterAll(() => {
  vi.useRealTimers();
  process.env.TZ = originalTz;
});

const date = new Date('2026-11-04T14:05:00Z');
// Newer ICU versions separate AM/PM with a narrow no-break space.
const plain = (value: string) => value.replace(/\s/g, ' ');

describe.each<[Locale, Record<string, string>]>([
  ['de', {
    dateTime: '04.11.2026 15:05', day: '04.11.2026', time: '15:05', number: '1.234.567,5',
    justNow: 'gerade eben', past: 'vor 5 Minuten', future: 'in 2 Tagen', never: 'Nie', invalid: 'Ungültig',
  }],
  ['en', {
    dateTime: 'Nov 4, 2026, 3:05 PM', day: '11/04/2026', time: '03:05 PM', number: '1,234,567.5',
    justNow: 'just now', past: '5 minutes ago', future: 'in 2 days', never: 'Never', invalid: 'Invalid',
  }],
])('formatting in %s', (locale, expected) => {
  it('formats date, time and numbers, by argument or by the chosen language', () => {
    expect(plain(formatDateTime(date, locale))).toBe(expected.dateTime);
    expect(formatDay(date, locale)).toBe(expected.day);
    expect(plain(formatTime(date, locale))).toBe(expected.time);
    expect(formatNumber(1234567.5, locale)).toBe(expected.number);
    setLocale(locale);
    expect(getLocale()).toBe(locale);
    expect(formatNumber(1234567.5)).toBe(expected.number);
    expect(plain(formatDate(date.toISOString()))).toBe(expected.dateTime);
  });

  it('formats relative times and fallbacks', () => {
    setLocale(locale);
    expect(formatRelativeTime('2026-11-14T11:59:30Z')).toBe(expected.justNow);
    expect(formatRelativeTime('2026-11-14T11:55:00Z')).toBe(expected.past);
    expect(formatRelativeTime('2026-11-16T12:00:00Z')).toBe(expected.future);
    expect(formatDate(null)).toBe(expected.never);
    expect(formatRelativeTime(undefined)).toBe(expected.never);
    expect(formatDate('kein Datum')).toBe(expected.invalid);
    expect(formatRelativeTime('kein Datum')).toBe(expected.invalid);
  });
});
