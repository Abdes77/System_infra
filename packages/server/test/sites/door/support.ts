// What the tests of the door share: a signing key, a site of its own per test, ordinary sendings
// and a counter table in memory that counts as `countRequest` does.
import { newId } from '@erp/db/id';
import { solveChallenge } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/web/pbkdf2';
import type { countRequest, RateLimitRule } from '../../../src/auth/rate-limit.ts';
import {
  DOOR_FIELDS,
  type DoorDeps,
  type DoorResult,
  type DoorRule,
  makeTicket,
  type ProofChallenge,
  type SiteRef,
  type TicketPlace,
} from '../../../src/sites/door/index.ts';

/** Local to the tests, not a secret. */
export const KEY = 'tests-only-sites-signing-key-0123456789';
export const env = { SITES_SIGNING_KEY: KEY } as NodeJS.ProcessEnv;
/** Noon UTC, so no test crosses midnight by accident. */
export const NOON = Date.UTC(2026, 11, 23, 12);

export const newSite = (over: Partial<SiteRef> = {}): SiteRef => ({
  tenantId: newId(),
  siteId: newId(),
  host: 'www.shop.test',
  ...over,
});
export const newPlace = (): TicketPlace => ({
  versionId: newId(),
  pageKey: 'contact',
  sectionId: 'form-1',
});
/** A rule with a name of its own, so its counters are nobody else's. */
export const newRule = (over: Partial<DoorRule> = {}): DoorRule => ({
  name: `t-${newId()}`,
  perAddress: { window: 600, max: 10 },
  perSite: { window: 600, max: 1000 },
  proofAfter: 3,
  ...over,
});

export interface Sending {
  fields?: Record<string, string | string[]>;
  ticket?: string | undefined;
  proof?: string | undefined;
  place?: TicketPlace | undefined;
  /** null sends no address. */
  ip?: string | null;
  headers?: Record<string, string>;
  /** In place of the fields: the body as it goes out. */
  body?: BodyInit;
}

/** A sending as a browser makes it from a page of `site`. */
export function sending(site: SiteRef, over: Sending = {}): Request {
  const values = new URLSearchParams();
  for (const [name, value] of Object.entries(over.fields ?? { message: 'Hello' })) {
    for (const one of [value].flat()) values.append(name, one);
  }
  if (over.ticket !== undefined) values.append(DOOR_FIELDS.ticket, over.ticket);
  if (over.proof !== undefined) values.append(DOOR_FIELDS.proof, over.proof);
  if (over.place !== undefined) {
    values.append(DOOR_FIELDS.version, over.place.versionId);
    values.append(DOOR_FIELDS.page, over.place.pageKey);
    values.append(DOOR_FIELDS.section, over.place.sectionId);
  }
  const ip = over.ip === undefined ? '203.0.113.7' : over.ip;
  return new Request('https://internal.invalid/_s/form', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin: `https://${site.host}`,
      ...(ip === null ? {} : { 'x-forwarded-for': ip }),
      ...over.headers,
    },
    body: over.body ?? values.toString(),
    duplex: 'half',
  } as RequestInit);
}

export interface FakeCounts {
  count: typeof countRequest;
  /** The key of every write, in order. */
  writes: string[];
}

/** The counter table in memory; `now` is its clock. */
export function fakeCounts(now: () => number): FakeCounts {
  const rows = new Map<string, { count: number; ends: number }>();
  const writes: string[] = [];
  return {
    writes,
    count: async (_db, schema, key, rule: RateLimitRule) => {
      if (schema !== 'auth') throw new Error('the door counts in schema auth');
      writes.push(key);
      let row = rows.get(key);
      if (row === undefined || row.ends <= now()) {
        row = { count: 0, ends: now() + rule.window * 1000 };
        rows.set(key, row);
      }
      row.count += 1;
      const allowed = row.count <= rule.max;
      return { allowed, retryAfter: allowed ? null : Math.ceil((row.ends - now()) / 1000) };
    },
  };
}

/** A clock the test moves, the door's dependencies on it, and a fresh counter table. */
export function newStand(over: DoorDeps = {}) {
  const clock = { at: NOON };
  const now = () => clock.at;
  const counts = fakeCounts(now);
  return { clock, counts, deps: { env, now, count: counts.count, ...over } satisfies DoorDeps };
}

/** A `script` ticket fetched `age` ms ago. */
export function ticketOf(
  site: SiteRef,
  deps: DoorDeps,
  age = 5_000,
  place: TicketPlace = newPlace(),
): string {
  const at = (deps.now ?? Date.now)() - age;
  const ticket = makeTicket(site, place, { ...deps, now: () => at });
  if (ticket === null) throw new Error('the door is closed');
  return ticket;
}

/** The ticket of a `confirm` answer. */
export function confirmed(result: DoorResult): string {
  if (result.ok || result.code !== 'confirm' || !('ticket' in result)) {
    throw new Error(`expected confirm, got ${JSON.stringify(result)}`);
  }
  return result.ticket;
}

/** The challenge of a `proof_needed` answer. */
export function challenged(result: DoorResult): ProofChallenge {
  if (result.ok || result.code !== 'proof_needed' || !('challenge' in result)) {
    throw new Error(`expected proof_needed, got ${JSON.stringify(result)}`);
  }
  return result.challenge as ProofChallenge;
}

export const encoded = (value: unknown): string =>
  Buffer.from(JSON.stringify(value)).toString('base64');

/** The field `_proof` for this challenge, solved as a browser does. */
export async function proofOf(challenge: ProofChallenge): Promise<string> {
  return encoded({ challenge, solution: await solveChallenge({ challenge, deriveKey }) });
}
