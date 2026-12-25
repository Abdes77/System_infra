// A restore point as staff type and read it: a date and a time in the reader's own zone, and the
// same moment in UTC beside it (QU19.7). The clock arithmetic is that of `@erp/scheduling`.
import type { useTranslation } from '@erp/i18n';
import { isValidTimeZone, localMoment, wallClockInstant } from '@erp/scheduling';

type Translate = ReturnType<typeof useTranslation<'admin'>>['t'];

export type TypedMoment =
  | { kind: 'ok'; instant: Date }
  /** Not a date and a time. */
  | { kind: 'invalid' }
  /** The hour that the change to summer time leaves out. */
  | { kind: 'skipped' };

/** The reader's own time zone; UTC when the browser names none that it can reckon with. */
export function browserZone(): string {
  // A browser that cannot tell says `Etc/Unknown`, which no clock arithmetic takes.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone && isValidTimeZone(zone) ? zone : 'UTC';
}

/** What a date field (`2026-03-29`) and a time field (`02:30`, `02:30:15`) say in a zone. */
export function typedMoment(date: string, time: string, zone: string): TypedMoment {
  const clock = /^(\d{2}:\d{2})(?::([0-5]\d))?$/.exec(time);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !clock?.[1]) return { kind: 'invalid' };
  // A day that no month has (31 April) would roll over into the next one.
  const day = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) {
    return { kind: 'invalid' };
  }
  try {
    const minute = wallClockInstant(date, clock[1], zone);
    if (minute === null) return { kind: 'skipped' };
    return { kind: 'ok', instant: new Date(minute.getTime() + Number(clock[2] ?? 0) * 1000) };
  } catch {
    return { kind: 'invalid' };
  }
}

/** The names under which a browser can call UTC itself its zone. */
const IS_UTC = /^(?:Etc\/)?(?:UTC|UCT|Universal|Zulu)$/;

/**
 * An instant as `local` in the zone and `utc`, both `yyyy-mm-dd hh:mm`, with its seconds when it
 * has any: the moment that undoes a restore is one second before its swap. In a zone that is UTC
 * itself there is no second reading, and no `utc`.
 */
export function bothZones(iso: string | Date, zone: string): { local: string; utc?: string } {
  const instant = new Date(iso);
  const local = localMoment(instant, zone);
  const utc = instant.toISOString();
  const seconds = utc.slice(16, 19) === ':00' ? '' : utc.slice(16, 19);
  return {
    local: `${local.date} ${local.time}${seconds}`,
    ...(IS_UTC.test(zone) ? {} : { utc: `${utc.slice(0, 16).replace('T', ' ')}${seconds}` }),
  };
}

/** `bothZones` in words: the moment in the reader's zone and in UTC, once when these are the same. */
export function momentWords(iso: string | Date, zone: string, t: Translate): string {
  const { local, utc } = bothZones(iso, zone);
  return utc === undefined
    ? t('restore.utc', { time: local })
    : t('restore.both', { local, zone, utc });
}
