// Who a website's visitor is, and what of a visit may be written down (track TWS1,
// docs/design/part-45.md 7; autobuild/SPEC.md "Where the track starts"). The two setters and the list
// are called in register.ts only, with what `consent/` knows of a visitor (track TWS3); in a process
// that did not register the websites nobody is a visitor.
import type { TenantWriteTx } from '@erp/db';
import type { SiteRef } from './host.ts';
import { keyedList } from './keyed.ts';

export interface SiteVisitor {
  id: string;
  marketing: boolean;
  landingUrl: string | null;
}

/** What a visit leaves on a row: an entry, an outcome or a chat. */
export interface VisitorTrace {
  visitorId: string | null;
  landingUrl: string | null;
  consent: 'granted' | 'denied' | 'unknown';
}

/** The longest landing address that is stored (`site_outcomes_landing_len`). */
export const LANDING_MAX = 2_000;

/** A campaign value's name; what else follows `utm_` could be anything a stranger wrote. */
const CAMPAIGN = /^utm_[a-z0-9_]{1,40}$/i;

/**
 * What of a landing address may be kept without consent to advertising: its path and its `utm_*`
 * values, at most 2,000 characters (a value that no longer fits is left out whole). No host, no
 * other value (a click id), no fragment. What is no web address or path is null. Cutting twice
 * changes nothing more.
 */
export function cutLanding(address: string | null): string | null {
  if (!address) return null;
  let url: URL;
  try {
    url = new URL(address, 'https://site.invalid');
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  // One slash in front: `//name/…` would be read as another host the next time.
  let cut = `/${url.pathname.replace(/^\/+/, '')}`;
  if (cut.length > LANDING_MAX) cut = cut.slice(0, LANDING_MAX).replace(/%[0-9a-f]?$/i, '');
  let mark = '?';
  for (const [name, value] of url.searchParams) {
    if (!CAMPAIGN.test(name)) continue;
    const next = `${mark}${new URLSearchParams([[name, value]])}`;
    if (cut.length + next.length > LANDING_MAX) continue;
    cut += next;
    mark = '&';
  }
  return cut;
}

/** The whole address, which only a visitor with consent leaves; cut when it cannot be stored. */
const wholeLanding = (address: string | null): string | null =>
  !address || address.length > LANDING_MAX || address.includes('\0')
    ? cutLanding(address)
    : address;

/**
 * What holds whoever gave the answer: without a visitor nothing is `granted`, and only a trace that
 * has a visitor and is not `denied` keeps the whole landing address. `unknown` beside a visitor is
 * somebody who was not asked, because the law there does not want it: nobody refused, so the address
 * stays whole, but nobody said yes either, so it is never told as `granted`.
 */
function sealed(trace: VisitorTrace): VisitorTrace {
  const { visitorId, landingUrl, consent } = trace;
  if (visitorId !== null && (consent === 'granted' || consent === 'unknown')) {
    return { visitorId, landingUrl: wholeLanding(landingUrl), consent };
  }
  return {
    visitorId,
    landingUrl: cutLanding(landingUrl),
    consent: consent === 'granted' ? 'denied' : consent,
  };
}

const nobody: typeof visitorOf = async () => null;
/** Before anything is set nobody has a visitor id: one that comes all the same is of one who is gone. */
const noVisitors: typeof visitorNow = async (_tx, _siteId, trace) =>
  trace.visitorId === null
    ? trace
    : { visitorId: null, landingUrl: null, consent: 'denied' as const };

let reader = nobody;
let check = noVisitors;

/** The visitor of a request to `site`, or null: without consent there is none. */
export function visitorOf(request: Request, site: SiteRef): Promise<SiteVisitor | null> {
  return reader(request, site);
}

/** Sets who reads the visitor of a request. */
export function setVisitorReader(read: typeof visitorOf): void {
  reader = read;
}

/**
 * What of a trace still holds. Every change that writes a visitor's id, landing address or consent
 * passes them through this first, in its own transaction: it locks the visitor's row, so a consent
 * taken back meanwhile either finds what was written or is found here. No visitor: as given, the
 * landing cut, never `granted`. A visitor who is gone: `{ null, null, 'denied' }`. One without
 * advertising: the visitor, the landing cut, `denied`. One who was not asked, because the law there
 * does not want it: as given, but told as `unknown`, never as `granted`.
 */
export async function visitorNow(
  tx: TenantWriteTx,
  siteId: string,
  trace: VisitorTrace,
): Promise<VisitorTrace> {
  return sealed(await check(tx, siteId, trace));
}

/** Sets who looks at the visitor's row, under its lock. */
export function setVisitorNow(now: typeof visitorNow): void {
  check = now;
}

/** The two functions in force, and whether both are set; for register.ts and testing.ts. */
export function visitorSeams(): {
  read: typeof visitorOf;
  now: typeof visitorNow;
  set: boolean;
} {
  return { read: reader, now: check, set: reader !== nobody && check !== noVisitors };
}

/**
 * Clears what one table keeps of a visitor of one site: consent `denied`, the landing address cut;
 * with `all` (not only advertising was taken back) landing and visitor emptied.
 */
export type ClearVisitor = (
  tx: TenantWriteTx,
  who: { siteId: string; visitorId: string; all: boolean },
) => Promise<void>;

const clears = keyedList<ClearVisitor>('onConsentBack');

/** Adds the line of a table that keeps a visitor's trace; a key given twice is a `TypeError`. */
export function onConsentBack(key: string, clear: ClearVisitor): void {
  clears.add(key, clear);
}

/** The keys of the list, sorted. */
export const consentKeys = (): string[] => clears.keys();

/**
 * Runs the whole list in the order of its keys, in the change that takes the consent back and after
 * that change locked the visitor's row for update. One line that fails fails the change.
 */
export async function consentTakenBack(
  tx: TenantWriteTx,
  who: { siteId: string; visitorId: string; all: boolean },
): Promise<void> {
  for (const clear of clears.inOrder()) await clear(tx, who);
}
