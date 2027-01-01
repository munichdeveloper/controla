// Dates, times and numbers per language. All helpers default to the chosen language.
import { format, formatDistanceToNow } from 'date-fns';
import { de, enUS } from 'date-fns/locale';
import { getLocale, type Locale } from '.';

const TAGS: Record<Locale, string> = { de: 'de-DE', en: 'en-US' };
const DATE_FNS = {
  de: { locale: de, dateTime: 'dd.MM.yyyy HH:mm' },
  en: { locale: enUS, dateTime: 'MMM d, yyyy, h:mm a' },
};

/** Date and time. Throws a RangeError for an invalid date. */
export function formatDateTime(date: Date, locale: Locale = getLocale()): string {
  return format(date, DATE_FNS[locale].dateTime, { locale: DATE_FNS[locale].locale });
}

export function formatDay(date: Date, locale: Locale = getLocale()): string {
  return date.toLocaleDateString(TAGS[locale], { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function formatTime(date: Date, locale: Locale = getLocale()): string {
  return date.toLocaleTimeString(TAGS[locale], { hour: '2-digit', minute: '2-digit' });
}

/** "vor 5 Minuten" / "5 minutes ago". Throws a RangeError for an invalid date. */
export function formatDistance(date: Date, locale: Locale = getLocale()): string {
  return formatDistanceToNow(date, { addSuffix: true, locale: DATE_FNS[locale].locale });
}

export function formatNumber(value: number, locale: Locale = getLocale(), options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(TAGS[locale], options).format(value);
}

/** Date and time with the month abbreviated in English, e.g. "01.12.2026, 11:00" / "Dec 1, 2026, 11:00 AM". */
export function formatDateTimeMedium(date: Date, locale: Locale = getLocale()): string {
  return date.toLocaleString(TAGS[locale], { dateStyle: 'medium', timeStyle: 'short' });
}
