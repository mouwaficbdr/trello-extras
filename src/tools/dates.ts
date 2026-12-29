import * as z from 'zod';

const FORM = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

/**
 * A time with its UTC offset, or a day, which becomes noon UTC: that is still
 * the same day from UTC-12 to UTC+11.
 * The date formats of zod would add 400 characters of pattern to each use.
 */
export const momentInput = z.string().transform((text, context) => {
  const [moment, day, time] = FORM.exec(text.trim()) ?? [];
  const date = new Date(time === undefined ? `${day}T12:00Z` : `${moment}`);
  // JavaScript turns February 30 into March 2.
  const isDay = !Number.isNaN(date.getTime()) && isRealDay(day ?? '');
  if (isDay) return date.toISOString();
  context.addIssue('Use ISO 8601 with a UTC offset, such as 2027-01-15T09:00:00+01:00.');
  return z.NEVER;
});

function isRealDay(day: string): boolean {
  const date = new Date(`${day}T00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
}

/** Shows a date that comes from Trello or from `momentInput`. */
export function showDate(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}
