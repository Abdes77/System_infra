// What a result of Google makes of the tenant's Business Profile, and when the next try is due: the
// table "States" of autobuild/steps/TADQ-common.md, section 3, and the text above it (Q41.2305). Its
// line numbers (L1, R4, C3 ...) stand at the code that makes them. Everything here is pure: `now` is
// given, a change of the row is returned and written by `read-job.ts`.
import { createHash } from 'node:crypto';
import type { BusinessProfileFacts } from './facts.ts';

export type ProfileState =
  | 'listing'
  | 'choose'
  | 'ready'
  | 'not_verified'
  | 'closed'
  | 'lost'
  | 'failed';

export interface Candidate {
  id: string;
  title: string;
  city: string | null;
  verified: boolean;
}

/** Where a listing goes on: page `token` of the locations of `accounts[at]`. */
export interface Cursor {
  accounts: string[];
  at: number;
  token: string | null;
  /** The next page of accounts, asked for when those in `accounts` are done. */
  accountsToken: string | null;
  /** The requests this listing has made. */
  requests: number;
}

/** The row of `tenant.ads_business_profiles`. */
export interface ProfileRow {
  tenantId: string;
  connectionId: string;
  locationId: string | null;
  state: ProfileState;
  candidates: { items: Candidate[]; cursor: Cursor | null } | null;
  more: boolean;
  listedAt: Date | null;
  facts: BusinessProfileFacts | null;
  readAt: Date | null;
  nextReadAt: Date | null;
  askedAt: Date | null;
  triedAt: Date | null;
  missingAt: Date | null;
  errorCode: string | null;
  version: number;
  /** As text: a `Date` loses the microseconds. */
  createdAt: string;
}

/** The columns a run sets. */
export type ProfileChange = Partial<
  Omit<ProfileRow, 'tenantId' | 'connectionId' | 'askedAt' | 'version' | 'createdAt'>
>;

/** The payload of a retry: the first, second or third of the try that first failed at `of`. */
export interface RetryPayload {
  try: 1 | 2 | 3;
  of: string;
}

/** What a run makes of a result. */
export interface Outcome {
  /** Null: the row stays as it is. */
  set: ProfileChange | null;
  /** The code of a failure, for the audit row. */
  code?: string;
  /** The run goes on after so many seconds; 0: at once, in the same run. */
  again?: number;
  retry?: { at: Date; payload: RetryPayload };
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** The wait before each retry, from the end of the attempt before it. */
const RETRY_AFTER_MS = [5 * MINUTE_MS, 30 * MINUTE_MS, 120 * MINUTE_MS];

const MAX_REQUESTS = 20;
const MAX_LOCATIONS = 200;
const MAX_CANDIDATES_BYTES = 60_000;
/** The longest page token the connector takes. */
const MAX_PAGE_TOKEN = 1_000;

const DROP = { facts: null, candidates: null, missingAt: null } as const;

const plus = (at: Date, ms: number): Date => new Date(at.getTime() + ms);

/** The later of two times; null when there is none. */
export function later(a: Date | null, b: Date | null): Date | null {
  if (a === null || b === null) return a ?? b;
  return a > b ? a : b;
}

// --- When a try is due ---

/** The second read of R4, 60 minutes after the first miss; null when none is owed. */
function secondReadAt(row: ProfileRow): Date | null {
  if (row.missingAt === null || row.triedAt === null) return null;
  const at = plus(row.missingAt, HOUR_MS);
  return row.triedAt < at ? at : null;
}

/** When the next try is due, `now` or earlier: at once; null: not within 24 hours (T1 to T3). */
export function dueAt(row: ProfileRow, now: Date): Date | null {
  if (row.state === 'choose' || row.state === 'lost') return null;
  if (row.triedAt === null) return now;
  const second = secondReadAt(row);
  if (second !== null) return second;
  const hour = plus(row.triedAt, HOUR_MS);
  const come = row.state === 'listing' || (row.askedAt !== null && row.askedAt > row.triedAt);
  if (!come && row.nextReadAt === null) return null;
  const at = come ? hour : (later(hour, row.nextReadAt) as Date);
  return at > plus(now, DAY_MS) ? null : at;
}

/** Another sign-in than the one that listed or read last (C5): it can be another Google account. */
export function signedInAgain(
  row: Pick<ProfileRow, 'listedAt' | 'readAt'>,
  connectedAt: Date | null,
): boolean {
  const last = later(row.listedAt, row.readAt);
  return connectedAt !== null && last !== null && connectedAt > last;
}

/** The payload of a retry; one of any other form counts as none. */
export function retryOf(payload: unknown): RetryPayload | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { try: nth, of, ...rest } = payload as Record<string, unknown>;
  if (nth !== 1 && nth !== 2 && nth !== 3) return null;
  if (typeof of !== 'string' || Number.isNaN(Date.parse(of))) return null;
  return Object.keys(rest).length === 0 ? { try: nth, of } : null;
}

const belongs = (row: ProfileRow, retry: RetryPayload | null): retry is RetryPayload =>
  retry !== null && row.triedAt !== null && Date.parse(retry.of) === row.triedAt.getTime();

/**
 * When a run that begins `now` makes its try. A retry of the row's own try is due at once, one of an
 * older try ends. But a continuation keeps the payload of its run: what a retry left open (a listing
 * that goes on, the second read of R4) is still made.
 */
export function startsAt(row: ProfileRow, retry: RetryPayload | null, now: Date): Date | null {
  if (belongs(row, retry)) return now;
  return retry === null || row.triedAt === null ? dueAt(row, now) : secondReadAt(row);
}

// --- Listing ---

/** A listing in the hands of a run. */
export interface Listing {
  items: Candidate[];
  cursor: Cursor;
  /** When its first request began; null before that. */
  listedAt: Date | null;
  /** A location was found and not kept. */
  full: boolean;
}

export type PageRequest =
  | { operation: 'list_accounts'; input: { pageToken?: string } }
  | { operation: 'list_locations'; input: { account: string; pageToken?: string } };

/** The output of `list_accounts` or `list_locations`. */
export interface Page {
  accounts?: string[];
  locations?: Candidate[];
  next: string | null;
}

/** The listing of the row where it stopped, or a new one. */
export function listingOf(row: ProfileRow): Listing {
  const { items, cursor } = row.candidates ?? { items: [], cursor: null };
  if (cursor !== null && nextPage(cursor) !== null) {
    return { items, cursor, listedAt: row.listedAt, full: false };
  }
  const start = { accounts: [], at: 0, token: null, accountsToken: null, requests: 0 };
  return { items: [], cursor: start, listedAt: null, full: false };
}

/** The next request of a listing; null: nothing is left to list. */
export function nextPage(cursor: Cursor): PageRequest | null {
  const { accounts, at, token, accountsToken, requests } = cursor;
  const page = (pageToken: string | null) => (pageToken === null ? {} : { pageToken });
  const account = accounts[at];
  if (account !== undefined) {
    return { operation: 'list_locations', input: { account, ...page(token) } };
  }
  if (requests > 0 && accountsToken === null) return null;
  return { operation: 'list_accounts', input: page(accountsToken) };
}

/** `candidates` as stored while the listing goes on. */
const candidatesOf = (items: Candidate[], cursor: Cursor) => ({
  items,
  cursor: nextPage(cursor) === null ? null : cursor,
});

const tooLarge = (items: Candidate[], cursor: Cursor): boolean =>
  Buffer.byteLength(JSON.stringify(candidatesOf(items, cursor))) > MAX_CANDIDATES_BYTES;

/**
 * The token as it is kept. One that cannot be used or stored (too long, a control character, half a
 * surrogate pair) becomes one that the connector refuses, so the listing fails (L5) when it comes to it.
 */
const keptToken = (token: string | null): string | null =>
  token === null || (token.length <= MAX_PAGE_TOKEN && !/[\p{Cc}\p{Cs}]/u.test(token))
    ? token
    : 'x'.repeat(MAX_PAGE_TOKEN + 1);

/** The listing with the page that answered `nextPage`, whose request began at `began`. */
export function addPage(listing: Listing, page: Page, began: Date): Listing {
  const before = listing.cursor;
  const requests = before.requests + 1;
  const next = keptToken(page.next);
  let cursor: Cursor;
  if (page.accounts !== undefined) {
    // More accounts than requests are never reached.
    const accounts = [...new Set([...before.accounts, ...page.accounts])].slice(0, MAX_REQUESTS);
    cursor = { ...before, accounts, accountsToken: next, requests };
  } else {
    const at = next === null ? before.at + 1 : before.at;
    cursor = { ...before, at, token: next, requests };
  }
  const items = [...listing.items];
  const known = new Set(items.map((item) => item.id));
  let { full } = listing;
  for (const { id, title, city, verified } of page.locations ?? []) {
    if (known.has(id)) continue;
    const item = { id, title, city, verified };
    if (items.length === MAX_LOCATIONS || tooLarge([...items, item], cursor)) {
      full = true;
      break;
    }
    known.add(id);
    items.push(item);
  }
  // Without a new item too: the place to go on can have grown.
  full ||= tooLarge(items, cursor);
  return { items, cursor, listedAt: listing.listedAt ?? began, full };
}

/** What becomes of the row when the listing has ended (L2 to L4); null while it goes on. */
export function listed(listing: Listing, now: Date): Outcome | null {
  const { items, cursor, listedAt, full } = listing;
  const left = nextPage(cursor) !== null;
  if (left && !full && items.length < MAX_LOCATIONS && cursor.requests < MAX_REQUESTS) return null;
  const more = full || left;
  const done = { ...DROP, errorCode: null, more, listedAt };
  const verified = items.filter((item) => item.verified);
  const [only] = verified;
  if (only === undefined) {
    const nextReadAt = plus(now, 7 * DAY_MS);
    return { set: { ...done, state: 'not_verified', triedAt: now, nextReadAt } };
  }
  if (verified.length === 1 && !more) {
    return { set: { ...done, state: 'listing', locationId: only.id, triedAt: null }, again: 0 };
  }
  const candidates = { items, cursor: null };
  return { set: { ...done, state: 'choose', candidates, triedAt: now, nextReadAt: null } };
}

/** The slice is over and something is left to list (L1). */
export function paused({ items, cursor, listedAt }: Listing): Outcome {
  const candidates = candidatesOf(items, cursor);
  const set = { ...DROP, state: 'listing', candidates, listedAt, triedAt: null } as const;
  return { set: { ...set, errorCode: null }, again: 1 };
}

/** Another sign-in (C5): what the one before showed is dropped, and the locations are listed anew. */
export const ANOTHER_SIGN_IN: Outcome = {
  set: {
    ...DROP,
    state: 'listing',
    locationId: null,
    listedAt: null,
    readAt: null,
    triedAt: null,
    errorCode: null,
  },
  again: 0,
};

// --- Reading ---

/** The output of `get_location`. */
export interface ReadLocation {
  id: string;
  verified: boolean;
  closed: boolean;
  facts: BusinessProfileFacts;
}

/** 0 to 12 hours, always the same for a tenant: the reads of all tenants are spread. */
function spreadMs(tenantId: string): number {
  const hash = createHash('sha256').update(tenantId).digest().readUInt32BE(0);
  return (hash % (12 * 3_600 + 1)) * 1_000;
}

/** The row after an answer to the request for its location that began at `readAt` (R1 to R3). */
export function read(row: ProfileRow, location: ReadLocation, readAt: Date, now: Date): Outcome {
  if (location.id !== row.locationId) return finalFailure(row, 'invalid_answer', now);
  const done = { ...DROP, errorCode: null, triedAt: now, nextReadAt: plus(now, 7 * DAY_MS) };
  if (location.closed) return { set: { ...done, state: 'closed' } };
  if (!location.verified) return { set: { ...done, state: 'not_verified' } };
  const nextReadAt = plus(done.nextReadAt, spreadMs(row.tenantId));
  return { set: { ...done, state: 'ready', facts: location.facts, readAt, nextReadAt } };
}

// --- Failures ---

/** The sign-in or its connection is gone (C1). */
const SIGN_IN_LOST: ReadonlySet<string> = new Set([
  'connection_missing',
  'connection_disabled',
  'oauth_not_connected',
  'oauth_refresh_failed',
]);
/** Switched off or not set up on our side (C2). */
const OFF: ReadonlySet<string> = new Set(['connector_off', 'oauth_not_configured']);
/** Google shows this sign-in no such location. */
const MISSING: ReadonlySet<string> = new Set(['http_401', 'http_403', 'http_404']);

const lost = (code: string, now: Date): Outcome => ({
  set: {
    ...DROP,
    state: 'lost',
    errorCode: code,
    locationId: null,
    triedAt: now,
    nextReadAt: null,
  },
  code,
});

/** L5 and R7: the facts of a location stay stored and are given to nobody. */
function finalFailure(row: ProfileRow, code: string, now: Date): Outcome {
  const set: ProfileChange = {
    ...(row.locationId === null ? DROP : {}),
    state: 'failed',
    errorCode: code,
    triedAt: now,
    nextReadAt: plus(now, DAY_MS),
  };
  return { set, code };
}

/** The daily run finds the read come: in `listing` it always does, else a later one moves to the try. */
const comeFrom = (row: ProfileRow, tried: Date): ProfileChange =>
  row.state !== 'listing' && row.nextReadAt !== null && row.nextReadAt > tried
    ? { nextReadAt: tried }
    : {};

/** Something that passes (C3): three retries, then the next daily run. */
function passing(row: ProfileRow, code: string, payload: RetryPayload | null, now: Date): Outcome {
  const failed = belongs(row, payload) ? payload : null;
  const wait = RETRY_AFTER_MS[failed?.try ?? 0];
  if (failed !== null && wait === undefined) {
    const set = comeFrom(row, new Date(failed.of));
    return { set: Object.keys(set).length === 0 ? null : set, code };
  }
  const nth = ((failed?.try ?? 0) + 1) as RetryPayload['try'];
  return {
    set: failed === null ? { triedAt: now } : null,
    code,
    retry: {
      at: plus(now, wait as number),
      payload: { try: nth, of: failed?.of ?? now.toISOString() },
    },
  };
}

/** The row after a failed call that ended at `now`; `payload` is that of the run. */
export function failed(
  row: ProfileRow,
  failure: { code: string; transient: boolean; detail?: { reason?: unknown } },
  payload: RetryPayload | null,
  now: Date,
): Outcome {
  const { code } = failure;
  if (OFF.has(code)) return { set: null };
  if (SIGN_IN_LOST.has(code)) return lost(code, now);
  if (failure.transient) return passing(row, code, payload, now);
  // C4: the connector names a reason only where Google refuses our whole project.
  if (failure.detail?.reason !== undefined) {
    return { set: { triedAt: now, ...comeFrom(row, now) }, code };
  }
  if (row.locationId === null || !MISSING.has(code)) return finalFailure(row, code, now);
  if (row.missingAt === null) {
    return { set: { missingAt: now, triedAt: now }, code, again: HOUR_MS / 1_000 };
  }
  // R5, or R6: too soon after the first miss, whose continuation is still to come.
  return now >= plus(row.missingAt, HOUR_MS) ? lost(code, now) : { set: { triedAt: now }, code };
}
