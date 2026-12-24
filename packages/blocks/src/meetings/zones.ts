// Days and times of an instant in an IANA time zone (TUI17). Days and local parts come from
// `@erp/formula/dates`, so daylight-saving changes are right; `Intl` only words them. Imported by
// the blocks' own chunks only: it must not reach the shell's bundle.
import { type LocalParts, localDate, localParts } from '@erp/formula/dates';

/**
 * An instant with milliseconds at most: the record store writes six decimals, and neither
 * `@erp/formula/dates` nor the `datetime` of a `<time>` takes more than three. What is cut off is
 * less than a millisecond, so it moves no minute and no day.
 */
export const inMillis = (iso: string): string => iso.replace(/(\.\d{3})\d+/, '$1');

const partsOf = (iso: string, zone: string): LocalParts | null => {
  const parts = localParts(inMillis(iso), zone);
  return 'error' in parts ? null : parts;
};

/** The calendar day `YYYY-MM-DD` in the zone; empty for a bad instant or an unknown zone. */
export function dayInZone(iso: string, zone: string): string {
  const day = localDate(inMillis(iso), zone);
  return typeof day === 'string' ? day : '';
}

/** The time of day in the zone, worded for the language; empty as `dayInZone`. */
export function timeInZone(iso: string, zone: string, lang: string): string {
  const parts = partsOf(iso, zone);
  if (!parts) return '';
  // The parts are already local: they are worded as a UTC time of a fixed day.
  return new Intl.DateTimeFormat(lang, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2000, 0, 1, parts.hour, parts.minute)));
}

const nameOf = (zone: string, lang: string, form: 'longGeneric' | 'long'): string | undefined =>
  new Intl.DateTimeFormat(lang, { timeZone: zone, timeZoneName: form })
    .formatToParts(new Date())
    .find((p) => p.type === 'timeZoneName')?.value;

/** The zone's name in the language ("Central European Time"), else its IANA key. */
export function zoneName(zone: string, lang: string): string {
  try {
    const name = nameOf(zone, lang, 'longGeneric');
    // UTC, the zone of a schedule nobody changed, has no generic name: only "GMT+00:00".
    return (name && /\d/.test(name) ? nameOf(zone, lang, 'long') : name) ?? zone;
  } catch {
    return zone;
  }
}

/** True when both zones show the same day and time at the instant. */
export function sameClock(zoneA: string, zoneB: string, iso: string): boolean {
  const a = partsOf(iso, zoneA);
  const b = partsOf(iso, zoneB);
  if (!a || !b) return false;
  return (['year', 'month', 'day', 'hour', 'minute'] as const).every((k) => a[k] === b[k]);
}

// ---------- from and to ----------

interface Span {
  startsAt: string;
  /** Empty: only the start is known, or shown. */
  endsAt: string;
}
const DAY_MS = 86_400_000;
const at = (iso: string): number => Date.parse(inMillis(iso));

/** The date of a day `YYYY-MM-DD`, short. */
const shortDate = (day: string, lang: string): string =>
  new Intl.DateTimeFormat(lang, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));

/** From and to, in the zone; the end with its date from 24 hours on, where a time misleads. */
export function timeRange({ startsAt, endsAt }: Span, zone: string, lang: string): string {
  const from = timeInZone(startsAt, zone, lang);
  const to = timeInZone(endsAt, zone, lang);
  if (to === '') return from;
  const isLong = at(endsAt) - at(startsAt) >= DAY_MS;
  return `${from} – ${isLong ? `${shortDate(dayInZone(endsAt, zone), lang)}, ` : ''}${to}`;
}

/**
 * The member's own from and to, with the date where the meeting starts on another day for them;
 * null where their clock shows the same as the zone's at both ends.
 */
export function ownTime(span: Span, zone: string, memberZone: string, lang: string): string | null {
  const same = (iso: string) => iso === '' || sameClock(zone, memberZone, iso);
  if (same(span.startsAt) && same(span.endsAt)) return null;
  const range = timeRange(span, memberZone, lang);
  const theirs = dayInZone(span.startsAt, memberZone);
  if (theirs === '' || theirs === dayInZone(span.startsAt, zone)) return range;
  return `${shortDate(theirs, lang)}, ${range}`;
}
