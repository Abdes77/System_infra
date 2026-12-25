// What the tests of the door share: a signing key, a site of its own per test, ordinary sendings
// and a counter table in memory that counts as `platform.door_marks` does.
import { newId } from '@erp/db/id';
import { solveChallenge } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/web/pbkdf2';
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
const rules: DoorRule[] = [];
const keeps: Record<string, string> = {};
/** In place of the door's own lists: the lines of every rule given to `listed`. */
export const lists = { rules, keeps } satisfies DoorDeps;
/** Gives `rule` its lines, as a track does for the endpoint it builds. */
export function listed(rule: DoorRule): DoorRule {
  const at = rules.findIndex(({ name }) => name === rule.name);
  rules.splice(at < 0 ? rules.length : at, 1, rule);
  if (rule.usedBy === 'caller') keeps[rule.name] = 'command_log';
  return rule;
}
/**
 * A rule with a name of its own, so its counters are nobody else's, and with its lines in `lists`.
 * The caller uses its tickets up, so a case may send one again; those of the other kind say so.
 */
export const newRule = (over: Partial<DoorRule> = {}): DoorRule =>
  listed({
    name: `t-${newId()}`,
    perAddress: { window: 600, max: 10 },
    perSite: { window: 600, max: 2000 },
    proofAfter: 1000,
    addressTrust: 3,
    usedBy: 'caller',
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
  count: NonNullable<DoorDeps['count']>;
  /** The key of every write, in order. */
  writes: string[];
}

/** The counter table in memory; `now` is its clock. */
export function fakeCounts(now: () => number): FakeCounts {
  const rows = new Map<string, { count: number; ends: number }>();
  const writes: string[] = [];
  return {
    writes,
    count: async (key, rule) => {
      writes.push(key);
      let row = rows.get(key);
      if (row === undefined || row.ends <= now()) {
        row = { count: 0, ends: now() + rule.window * 1000 };
        rows.set(key, row);
      }
      row.count += 1;
      const allowed = row.count <= rule.max;
      const left = Math.ceil((row.ends - now()) / 1000);
      return { allowed, count: row.count, retryAfter: allowed ? null : left, left, ends: row.ends };
    },
  };
}

/** The used tickets in memory, as `door_use` notes them; `ids` has every one asked for. */
export function fakeUses() {
  const used = new Map<string, Date>();
  const ids: string[] = [];
  const use: NonNullable<DoorDeps['use']> = async (id, until) => {
    ids.push(id);
    if (used.has(id)) return false;
    used.set(id, until);
    return true;
  };
  return { used, ids, use };
}

/** A clock the test moves, the door's dependencies on it, and a fresh table. */
export function newStand(over: DoorDeps = {}) {
  const clock = { at: NOON };
  const now = () => clock.at;
  const counts = fakeCounts(now);
  const uses = fakeUses();
  const deps = { env, now, count: counts.count, use: uses.use, ...lists, ...over };
  return { clock, counts, uses, deps: deps satisfies DoorDeps };
}

/** A `script` ticket for the endpoint of `rule`, fetched `age` ms ago. */
export function ticketOf(
  site: SiteRef,
  rule: Pick<DoorRule, 'name'>,
  deps: DoorDeps,
  age = 5_000,
  place: TicketPlace = newPlace(),
): string {
  const at = (deps.now ?? Date.now)() - age;
  const ticket = makeTicket(site, place, rule.name, { ...deps, now: () => at });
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
