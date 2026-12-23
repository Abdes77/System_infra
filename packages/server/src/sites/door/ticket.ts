// The signed tickets of the door (Q45.1802): `v1.<payload>.<mac>`, base64url. The payload holds
// the kind, an own random id, the issue time and the place; tenant and site go into the MAC only,
// so a ticket names neither and holds for no other site. The door keeps no memory of tickets: the
// caller claims the id with its write (./index.ts, "What a caller owes").
import { timingSafeEqual } from 'node:crypto';
import { newId } from '@erp/db/id';
import { type DoorKeys, mac } from './keys.ts';

/** The site a request came in for, as the host table names it. */
export interface SiteRef {
  tenantId: string;
  siteId: string;
  host: string;
}
/**
 * Throws `TypeError` for a site without ids or host: the caller's mistake, never a sender's. The
 * tickets and counters of all such sites would be one.
 */
export function checkSite(site: SiteRef): void {
  for (const part of ['tenantId', 'siteId', 'host'] as const) {
    if (typeof site[part] !== 'string' || site[part] === '') {
      throw new TypeError(`the door: the site has no ${part}`);
    }
  }
}
/** Where on the site a sending belongs. Anybody can ask a ticket for any place. */
export interface TicketPlace {
  versionId: string;
  pageKey: string;
  sectionId: string;
}
/** `script`: fetched by the page's script. `plain`: made by the door for a confirm page. */
export type TicketKind = 'script' | 'plain';
export interface TicketData {
  kind: TicketKind;
  id: string;
  /** Milliseconds since 1970. */
  issuedAt: number;
  place: TicketPlace;
}

const VERSION = 'v1';
const MAX_TICKET_CHARACTERS = 1024;
/** A person needs longer than this between the page and the sending. */
const MIN_AGE_MS = 2_000;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PLACE_KEY = /^[A-Za-z0-9._-]{1,80}$/;

const matches = (pattern: RegExp, value: unknown): value is string =>
  typeof value === 'string' && pattern.test(value);

/** The place `values` name, or null when one of the three is missing or malformed. */
export function ticketPlace(
  values: {
    readonly [K in keyof TicketPlace]?: unknown;
  },
): TicketPlace | null {
  const { versionId, pageKey, sectionId } = values;
  if (!matches(UUID, versionId)) return null;
  if (!matches(PLACE_KEY, pageKey) || !matches(PLACE_KEY, sectionId)) return null;
  return { versionId, pageKey, sectionId };
}

const macOf = (keys: DoorKeys, site: SiteRef, payload: string): string =>
  mac(keys.ticket, [VERSION, payload, site.tenantId, site.siteId]).toString('base64url');

/** The ticket text of `data` for this site. */
export function signTicket(keys: DoorKeys, site: SiteRef, data: TicketData): string {
  const { versionId, pageKey, sectionId } = data.place;
  const payload = Buffer.from(
    JSON.stringify([data.kind, data.id, data.issuedAt, versionId, pageKey, sectionId]),
  ).toString('base64url');
  return `${VERSION}.${payload}.${macOf(keys, site, payload)}`;
}

/** A new ticket, with its own id and issued at `at`. */
export function newTicket(
  keys: DoorKeys,
  site: SiteRef,
  kind: TicketKind,
  place: TicketPlace,
  at: number,
): string {
  return signTicket(keys, site, { kind, id: newId(), issuedAt: at, place });
}

/**
 * Reads a ticket sent to this site: `young` when it is under 2 seconds old, null when it is
 * missing, altered, another site's, over 24 hours old or of another key. The caller of this
 * function is never told which.
 */
export function readTicket(
  keys: DoorKeys,
  site: SiteRef,
  text: string | undefined,
  at: number,
): (TicketData & { young: boolean }) | null {
  if (text === undefined || text.length > MAX_TICKET_CHARACTERS) return null;
  const [version, payload, sent, ...rest] = text.split('.');
  if (version !== VERSION || payload === undefined || sent === undefined || rest.length > 0) {
    return null;
  }
  const want = Buffer.from(macOf(keys, site, payload));
  const got = Buffer.from(sent);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const data = parsePayload(payload);
  if (data === null) return null;
  const age = at - data.issuedAt;
  return age > MAX_AGE_MS ? null : { ...data, young: age < MIN_AGE_MS };
}

/** The payload of a ticket whose MAC held; null for one another version of this file wrote. */
function parsePayload(payload: string): TicketData | null {
  let values: unknown;
  try {
    values = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!Array.isArray(values) || values.length !== 6) return null;
  const [kind, id, issuedAt, versionId, pageKey, sectionId] = values as unknown[];
  const place = ticketPlace({ versionId, pageKey, sectionId });
  if (kind !== 'script' && kind !== 'plain') return null;
  if (!matches(UUID, id) || !Number.isSafeInteger(issuedAt) || place === null) return null;
  return { kind, id, issuedAt: issuedAt as number, place };
}
