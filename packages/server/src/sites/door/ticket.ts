// The signed tickets of the door (Q45.1802): `v2.<payload>.<mac>`, base64url. The payload holds
// the kind, an own random id, the `command`, the endpoint it opens, the issue time and the place;
// tenant and site go into the MAC only, so a ticket names neither and holds for no other site.
//
// `command` names what the sending is meant to do once. It is the ticket's own id, but for a
// ticket the door made in answer to a used or an expired one, which carries that one's `command`
// on: such a ticket does not wait the 2 seconds, because the one before it has. Both stand inside
// the signature, so nobody can write such a ticket but the door.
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
  /** Its own: what makes the ticket good for one use, and what a sum is solved for. */
  id: string;
  /** The id of the first ticket of a chain; everywhere else the ticket's own. */
  command: string;
  /** The name of the rule of the one endpoint it opens. */
  door: string;
  /** Milliseconds since 1970. */
  issuedAt: number;
  place: TicketPlace;
}

const VERSION = 'v2';
const MAX_TICKET_CHARACTERS = 1024;
/** A person needs longer than this between the page and the sending. */
const MIN_AGE_MS = 2_000;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** A used ticket is remembered an hour longer than it holds, for clocks that disagree. */
const REMEMBERED_MS = MAX_AGE_MS + 60 * 60 * 1000;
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
  const { kind, id, command, door, issuedAt, place } = data;
  const { versionId, pageKey, sectionId } = place;
  const payload = Buffer.from(
    JSON.stringify([kind, id, command, door, issuedAt, versionId, pageKey, sectionId]),
  ).toString('base64url');
  return `${VERSION}.${payload}.${macOf(keys, site, payload)}`;
}

/** A new ticket, with its own id and issued at `at`; `command` when it carries one on. */
export function newTicket(
  keys: DoorKeys,
  site: SiteRef,
  data: { kind: TicketKind; door: string; place: TicketPlace; command?: string | undefined },
  at: number,
): string {
  const { kind, door, place } = data;
  const id = newId();
  const command = data.command ?? id;
  return signTicket(keys, site, { kind, id, command, door, issuedAt: at, place });
}

/** Until when a use of the ticket has to be remembered. */
export const usedUntil = (ticket: TicketData): Date => new Date(ticket.issuedAt + REMEMBERED_MS);

/**
 * Reads a ticket sent to the endpoint `door` of this site: `young` when it is under 2 seconds old
 * and carries no other ticket's `command`; null when it is missing, altered, another site's or
 * endpoint's, over 24 hours old or of another key. The caller of this function is never told
 * which.
 */
export function readTicket(
  keys: DoorKeys,
  site: SiteRef,
  door: string,
  text: string | undefined,
  at: number,
): (TicketData & { young: boolean }) | null {
  const data = signedTicket(keys, site, door, text);
  if (data === null) return null;
  const age = at - data.issuedAt;
  if (age > MAX_AGE_MS) return null;
  return { ...data, young: age < MIN_AGE_MS && data.command === data.id };
}

/**
 * The `command` of a ticket that is over 24 hours old and good in every other way, for the fresh
 * one that takes its place; undefined for any other text.
 */
export function expiredCommand(
  keys: DoorKeys,
  site: SiteRef,
  door: string,
  text: string | undefined,
  at: number,
): string | undefined {
  const data = signedTicket(keys, site, door, text);
  return data !== null && at - data.issuedAt > MAX_AGE_MS ? data.command : undefined;
}

/** What a ticket signed for this endpoint of this site holds, whatever its age. */
function signedTicket(
  keys: DoorKeys,
  site: SiteRef,
  door: string,
  text: string | undefined,
): TicketData | null {
  if (text === undefined || text.length > MAX_TICKET_CHARACTERS) return null;
  const [version, payload, sent, ...rest] = text.split('.');
  if (version !== VERSION || payload === undefined || sent === undefined || rest.length > 0) {
    return null;
  }
  const want = Buffer.from(macOf(keys, site, payload));
  const got = Buffer.from(sent);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const data = parsePayload(payload);
  return data?.door === door ? data : null;
}

/** The payload of a ticket whose MAC held; null for one another version of this file wrote. */
function parsePayload(payload: string): TicketData | null {
  let values: unknown;
  try {
    values = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!Array.isArray(values) || values.length !== 8) return null;
  const [kind, id, command, door, issuedAt, versionId, pageKey, sectionId] = values as unknown[];
  const place = ticketPlace({ versionId, pageKey, sectionId });
  if (kind !== 'script' && kind !== 'plain') return null;
  if (!matches(UUID, id) || !matches(UUID, command) || typeof door !== 'string') return null;
  if (!Number.isSafeInteger(issuedAt) || place === null) return null;
  return { kind, id, command, door, issuedAt: issuedAt as number, place };
}
