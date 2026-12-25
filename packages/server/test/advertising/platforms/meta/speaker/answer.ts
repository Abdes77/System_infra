// Answers in Meta's form: JSON bodies, `paging`, amounts and times; errors stand in `errors.ts`. Written from
// docs/research/advertising-wire-meta.md and the pages it names; opened again on 24 December 2026:
// https://developers.facebook.com/docs/graph-api/results and
// https://developers.facebook.com/documentation/ads-commerce/marketing-api/currencies.
import type { WireResponse } from '@erp/ads-wire-meta';
import type { Money } from './look.ts';
import { HOST, refuse, VERSION } from './request.ts';
import type { Json } from './types.ts';

export function cannotSay(what: string): never {
  throw new Error(`Meta has no way to say this: ${what}`);
}

export function jsonAnswer(body: Json, status = 200): WireResponse {
  return {
    status,
    headers: { 'content-type': 'application/json; charset=UTF-8' },
    body: new TextEncoder().encode(JSON.stringify(body)),
  };
}

/** One page of a list, on its own or inside another answer. The last one still has cursors: only the
 *  absence of `next` says that it ends. */
export function onePage(
  path: string,
  data: Json[],
  nextCursor: string | null,
): Readonly<Record<string, Json>> {
  if (nextCursor === null) {
    if (data.length === 0) return { data };
    return { data, paging: { cursors: { before: 'QQ', after: 'Qg' } } };
  }
  const next = `${HOST}/${VERSION}/${path}?limit=100&after=${encodeURIComponent(nextCursor)}`;
  return { data, paging: { cursors: { before: 'QQ', after: nextCursor }, next } };
}
export const pageAnswer = (...page: Parameters<typeof onePage>) => jsonAnswer(onePage(...page));

/** Meta's table of currencies: these have the offset 1. */
const WHOLE = 'CLP COP CRC HUF ISK IDR JPY KRW PYG TWD VND'.split(' ');
/** These have 100, those with three decimals too. Only what the fixtures and the cases use: a currency
 *  that is taken for one it is not costs money, so any other throws. */
const HUNDREDTHS = 'BHD CAD EUR JOD PKR USD'.split(' ');

/** Decimals of Meta's unit. */
export function decimalsOf(currency: string): number {
  if (WHOLE.includes(currency)) return 0;
  if (HUNDREDTHS.includes(currency)) return 2;
  throw new Error(`the speaker does not know Meta's unit of ${currency}`);
}

/** Our minor units as Meta writes them: numeric text in its own unit, rounded down. */
export function amount(minor: number, { currency, digits }: Money): string {
  if (!Number.isSafeInteger(minor) || minor < 0) cannotSay(`an amount of ${minor}`);
  const decimals = decimalsOf(currency);
  const theirs =
    digits >= decimals
      ? Math.floor(minor / 10 ** (digits - decimals))
      : minor * 10 ** (decimals - digits);
  return String(theirs);
}

/** An amount in Meta's own unit, in our minor units. */
export function ours(theirs: number, { currency, digits }: Money): number {
  const minor = theirs * 10 ** (digits - decimalsOf(currency));
  if (!Number.isSafeInteger(minor) || minor <= 0) refuse(`an amount of ${theirs} ${currency}`);
  return minor;
}

/** A budget or a bid: a whole number of Meta's smallest unit. */
export function unitsHeard(name: string, value: Json | undefined, money: Money): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    return refuse(`${name} is ${JSON.stringify(value)} and no whole number`);
  }
  return ours(value, money);
}

/** The limit of an account: whole units of the currency with its decimals, another unit than a budget's.
 *  0 would take the limit away, which nothing of ours means. */
export function capHeard(value: Json | undefined, money: Money): number {
  const decimals = decimalsOf(money.currency);
  const [, whole, part = ''] =
    /^(\d+)(?:\.(\d\d?))?$/.exec(typeof value === 'string' ? value : '') ?? [];
  if (whole === undefined || part.length > decimals) {
    return refuse(`spend_cap is ${JSON.stringify(value)} in ${money.currency}`);
  }
  return ours(Number(whole + part.padEnd(decimals, '0')), money);
}

/** How far a zone is from UTC at an instant, in minutes. */
function offsetAt(instant: number, timeZone: string): number {
  const text = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(instant)
    .find(({ type }) => type === 'timeZoneName')?.value;
  const [, sign, hours, minutes] = /^GMT(?:([+-])(\d\d):(\d\d))?$/.exec(text ?? '') ?? [];
  if (sign === undefined) return 0;
  return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes));
}

const localDay = (instant: number, timeZone: string) =>
  new Date(instant + offsetAt(instant, timeZone) * 60_000).toISOString().slice(0, 10);

/** The last second of a day in a zone, as Meta writes a time: `2027-01-31T23:59:59-0500`. */
export function lastSecond(day: string, timeZone: string): string {
  const asUtc = Date.parse(`${day}T23:59:59Z`);
  // `Date.parse` takes the 30th of February for the 2nd of March.
  if (Number.isNaN(asUtc) || new Date(asUtc).toISOString().slice(0, 10) !== day) {
    cannotSay(`the day ${day}`);
  }
  // Where the clock goes back at midnight, this second comes twice: the day ends with the later one.
  const [offset] = [-DAY, DAY]
    .map((far) => offsetAt(asUtc + far, timeZone))
    .filter((one) => offsetAt(asUtc - one * 60_000, timeZone) === one)
    .sort((one, other) => one - other);
  if (offset === undefined) return cannotSay(`the end of ${day} in ${timeZone}`);
  const two = (part: number) => String(part).padStart(2, '0');
  const far = Math.abs(offset);
  return `${day}T23:59:59${offset < 0 ? '-' : '+'}${two(Math.floor(far / 60))}${two(far % 60)}`;
}
const DAY = 24 * 60 * 60_000;

/** The day a time begins or ends in the zone of the account. Any other second of the day, or an offset
 *  the zone does not have then, is refused: Meta would take it and run for longer or shorter. */
export function dayHeard(
  name: string,
  value: Json | undefined,
  edge: 'first' | 'last',
  timeZone: string,
): string {
  const [text = '', day = '', time, sign, hours, minutes] =
    /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)([+-])(\d\d)(\d\d)$/.exec(String(value)) ?? [];
  const instant = Date.parse(`${day}T${time}${sign}${hours}:${minutes}`);
  if (Number.isNaN(instant)) refuse(`${name} is ${JSON.stringify(value)}, which is no time`);
  const offset = (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes));
  if (offset !== offsetAt(instant, timeZone) || localDay(instant, timeZone) !== day) {
    refuse(`${name} is ${text}, which is no time in ${timeZone}`);
  }
  if (localDay(instant + (edge === 'last' ? 1000 : -1000), timeZone) === day) {
    refuse(`${name} is ${text}, which is not the ${edge} second of the day`);
  }
  return day;
}
