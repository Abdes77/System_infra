// When something happened (TUI17): relative words with the full time on hover and for a screen
// reader, and the days a timeline or a list is grouped by. Days come from `@erp/formula/dates`;
// `Intl` only words them. Imported by the blocks' own chunks only: it must not reach the shell's
// bundle.
import { addDays } from '@erp/formula/dates';
import { useTranslation } from '@erp/i18n';
import { useSyncExternalStore } from 'react';
import { dayInZone, inMillis } from '../meetings/zones.ts';

const memberZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** The calendar day `YYYY-MM-DD` in the zone (the member's own by default); empty when bad. */
export function dayKey(iso: string, zone: string = memberZone()): string {
  return dayInZone(iso, zone);
}

export interface DayLabelOptions {
  lang: string;
  zone?: string;
  now?: number;
}

/** The heading of the instant's day: "Today", "Yesterday", or its date. */
export function dayLabel(iso: string, { lang, zone, now = Date.now() }: DayLabelOptions): string {
  const day = dayKey(iso, zone);
  if (!day) return '';
  const today = dayKey(new Date(now).toISOString(), zone);
  const back = day === today ? 0 : day === addDays(today, -1) ? -1 : null;
  if (back !== null) {
    const word = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(back, 'day');
    return word.charAt(0).toLocaleUpperCase(lang) + word.slice(1);
  }
  return new Intl.DateTimeFormat(lang, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
}

/** Seconds in a unit, largest first: the first that fits words the distance. */
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 86_400],
  ['month', 30 * 86_400],
  ['week', 7 * 86_400],
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
];

function relative(at: number, now: number, lang: string): string {
  const seconds = (at - now) / 1000;
  const unit = UNITS.find(([, size]) => Math.abs(seconds) >= size);
  // Under a minute is "now". Elsewhere always a number: "yesterday" would be a calendar day.
  if (!unit) return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(0, 'second');
  return new Intl.RelativeTimeFormat(lang).format(Math.trunc(seconds / unit[1]), unit[0]);
}

// One timer for every relative time on screen, running only while there is one.
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  timer ??= setInterval(() => {
    for (const l of listeners) l();
  }, 30_000);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}
const minute = () => Math.floor(Date.now() / 60_000);

export function RelativeTime({ iso, now }: { iso: string; now?: number }) {
  const { i18n } = useTranslation('inbox');
  useSyncExternalStore(subscribe, minute);
  const instant = inMillis(iso);
  const at = Date.parse(instant);
  if (Number.isNaN(at)) return null;
  const lang = i18n.language;
  const full = new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeStyle: 'short' }).format(at);
  return (
    <time dateTime={instant} title={full}>
      <span aria-hidden="true">{relative(at, now ?? Date.now(), lang)}</span>
      <span className="sr-only">{full}</span>
    </time>
  );
}
