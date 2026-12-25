// A fake of Google's four hosts for the Business Profile: the sign-in of `startFakeVendor` and the
// three reads, behind the real gate. It answers like Google's pages say (autobuild/steps/TADQ-common.md,
// section 3) and only on the right host, path and method: anything else is a stray and answers 404.
// Its bodies come from `cases/answers.json`.
//
// It never waits by itself: an answer is held back by the promise a test gives (`hold`, `onRequest`).
import type { Actor, TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import {
  challengeOf,
  createConnection,
  googleBusiness,
  newVerifier,
  type OAuthTokens,
  oauthClient,
  oauthRedirectUri,
  readTokenAnswer,
  storeTokens,
  tokenRequest,
} from '../../../src/connectors/index.ts';
import { type FakeVendor, startFakeVendor } from '../../connectors/oauth-fake.ts';
import { answerById, type Operation } from './cases/cases.ts';

const INFORMATION_HOST = 'mybusinessbusinessinformation.googleapis.com';
const ACCOUNTS_HOST = 'mybusinessaccountmanagement.googleapis.com';

/** The features a call of the connector needs. */
export const BUSINESS_FEATURES = [
  'connectors.core',
  'connectors.oauth',
  'advertising.business_profile',
];

type Entry = Record<string, unknown> & { name: string };

/** What the person who signed in sees at Google. A list of more than a page comes in pages. */
export interface FakePerson {
  accounts: Entry[];
  /** By the account's id. */
  locations: Record<string, Entry[]>;
  /** By the location's id: what `get_location` finds; without one the listed entry, else 404. */
  facts: Record<string, Entry>;
}

/** An answer in place of the good one; `cut` is the good one, cut in the middle. */
export type NextReply = { operation: Operation } & (
  | { answer: string }
  | { status: number; body: unknown; headers?: Record<string, string> }
  | { raw: string }
  | { cut: true }
);

export interface SeenRequest {
  operation: Operation;
  /** The place among the requests of this operation, from 1. */
  nth: number;
  accessToken: string;
}

export interface FakeGoogle {
  vendor: FakeVendor;
  /** What a sign-in sees that has no entry in `people`; a token has a new value after a renewal. */
  person: FakePerson;
  /** By access token. */
  people: Map<string, FakePerson>;
  /** How often each operation was asked. */
  readonly counts: Record<Operation, number>;
  /** Requests to the two data hosts that are none of the three operations. */
  readonly strays: RecordedRequest[];
  /** Called at each request of an operation, before its answer, which waits for the promise. */
  onRequest: ((seen: SeenRequest) => void | Promise<void>) | null;
  /** The next answer to this operation; several are given in their order. */
  next(reply: NextReply): void;
  /** Holds the next answer to this operation back: `reached` when it was asked, then `release`. */
  hold(operation: Operation): { reached: Promise<void>; release(): void };
  /** Signs a person in, without a browser: the tokens as Google gives them. */
  signIn(person?: FakePerson): Promise<OAuthTokens>;
  /** Forgets requests, counts, prepared answers, holds and the hook; the sign-ins stay. */
  clear(): void;
  close(): Promise<void>;
}

const bodyOf = (id: string) => structuredClone(answerById(id).body) as Record<string, unknown>;

/** A person with one account and two locations, one of them verified; a new one at each call. */
export function harbourBikes(): FakePerson {
  const full = bodyOf('location-full') as Entry;
  return {
    accounts: bodyOf('accounts-one').accounts as Entry[],
    locations: { '100000000000000000001': bodyOf('locations-one-verified').locations as Entry[] },
    facts: { [idOf(full.name)]: full },
  };
}

const idOf = (name: string): string => name.slice(name.indexOf('/') + 1);

const json = (status: number, body: unknown, headers: Record<string, string> = {}): TestReply => ({
  status,
  headers: { 'content-type': 'application/json; charset=UTF-8', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const recorded = (id: string): TestReply => json(answerById(id).status, answerById(id).body);

/** The operation of a request, and the id in its path. */
function operationOf(req: RecordedRequest): { operation: Operation; id: string } | null {
  if (req.method !== 'GET') return null;
  if (req.headers.host === ACCOUNTS_HOST) {
    return req.path === '/v1/accounts' ? { operation: 'list_accounts', id: '' } : null;
  }
  if (req.headers.host !== INFORMATION_HOST) return null;
  const list = /^\/v1\/accounts\/([^/]+)\/locations$/.exec(req.path)?.[1];
  if (list !== undefined) return { operation: 'list_locations', id: list };
  const one = /^\/v1\/locations\/([^/]+)$/.exec(req.path)?.[1];
  return one === undefined ? null : { operation: 'get_location', id: one };
}

/** The members a `readMask` names. */
const masked = (entry: Entry, mask: readonly string[]) =>
  Object.fromEntries(Object.entries(entry).filter(([member]) => mask.includes(member)));

/** One page of a list; an empty list is left out, as in all JSON of proto3. */
function pageOf(
  req: RecordedRequest,
  member: 'accounts' | 'locations',
  entries: readonly unknown[],
  most: number,
): TestReply {
  const size = Math.min(Number(req.query.pageSize ?? most), most);
  const page = req.query.pageToken
    ? Number(new RegExp(`^${member}-page-([1-9][0-9]*)$`).exec(req.query.pageToken)?.[1])
    : 1;
  const pages = Math.max(1, Math.ceil(entries.length / size));
  if (!(size > 0) || !(page <= pages)) return recorded('error-400');
  const shown = entries.slice((page - 1) * size, page * size);
  return json(200, {
    ...(shown.length === 0 ? {} : { [member]: shown }),
    ...(page < pages ? { nextPageToken: `${member}-page-${page + 1}` } : {}),
  });
}

function goodAnswer(
  req: RecordedRequest,
  asked: { operation: Operation; id: string },
  person: FakePerson,
): TestReply {
  if (asked.operation === 'list_accounts') return pageOf(req, 'accounts', person.accounts, 20);
  // Google requires the mask of both reads of locations.
  if (!req.query.readMask) return recorded('error-400');
  const mask = req.query.readMask.split(',');
  if (asked.operation === 'list_locations') {
    const listed = person.locations[asked.id];
    if (listed === undefined) return recorded('error-404');
    const entries = listed.map((entry) => masked(entry, mask));
    return pageOf(req, 'locations', entries, 100);
  }
  const found =
    person.facts[asked.id] ??
    Object.values(person.locations)
      .flat()
      .find((entry) => idOf(entry.name) === asked.id);
  return found === undefined ? recorded('error-404') : json(200, masked(found, mask));
}

export async function startFakeGoogle(): Promise<FakeGoogle> {
  const counts: Record<Operation, number> = {
    list_accounts: 0,
    list_locations: 0,
    get_location: 0,
  };
  const strays: RecordedRequest[] = [];
  let prepared: NextReply[] = [];
  let holds: { operation: Operation; reach(): void; released: Promise<void>; release(): void }[] =
    [];
  /** The holds that a request has reached: `clear` lets these go too, or it would wait on. */
  let reached: typeof holds = [];

  async function answer(req: RecordedRequest): Promise<TestReply> {
    const asked = operationOf(req);
    if (asked === null) {
      strays.push(req);
      return recorded('error-404');
    }
    const { operation } = asked;
    counts[operation] += 1;
    const accessToken = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
    // Taken before anything waits, so that answers keep the order of their requests.
    const signedIn = vendor.live.access.has(accessToken);
    const at = signedIn ? prepared.findIndex((reply) => reply.operation === operation) : -1;
    const [reply] = at < 0 ? [] : prepared.splice(at, 1);
    const heldAt = holds.findIndex((hold) => hold.operation === operation);
    const [held] = heldAt < 0 ? [] : holds.splice(heldAt, 1);
    if (held !== undefined) reached.push(held);

    await google.onRequest?.({ operation, nth: counts[operation], accessToken });
    held?.reach();
    await held?.released;

    if (!signedIn) return recorded('error-401');
    if (reply !== undefined && 'answer' in reply) return recorded(reply.answer);
    if (reply !== undefined && 'status' in reply) {
      return json(reply.status, reply.body, reply.headers);
    }
    if (reply !== undefined && 'raw' in reply) return json(200, reply.raw);
    const good = goodAnswer(req, asked, google.people.get(accessToken) ?? google.person);
    if (reply === undefined || !('body' in good)) return good;
    const text = String(good.body);
    return { ...good, body: text.slice(0, Math.floor(text.length / 2)) };
  }

  const vendor: FakeVendor = await startFakeVendor({
    host: INFORMATION_HOST,
    hosts: [ACCOUNTS_HOST, 'oauth2.googleapis.com', 'accounts.google.com'],
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    clientAuth: 'body',
    redirectUri: oauthRedirectUri() as string,
    other: answer,
  });

  const google: FakeGoogle = {
    vendor,
    person: harbourBikes(),
    people: new Map(),
    counts,
    strays,
    onRequest: null,
    next: (reply) => {
      prepared.push(reply);
    },
    hold(operation) {
      const asked = Promise.withResolvers<void>();
      const free = Promise.withResolvers<void>();
      const release = () => free.resolve();
      holds.push({ operation, reach: () => asked.resolve(), released: free.promise, release });
      return { reached: asked.promise, release };
    },
    async signIn(person) {
      const client = oauthClient(googleBusiness);
      if (client === null) throw new Error('signIn: vendor.stubClientEnv(googleBusiness) first');
      const verifier = newVerifier();
      const { request, secrets, policy } = tokenRequest(googleBusiness, client, {
        type: 'authorization_code',
        code: vendor.issueCode(challengeOf(verifier)),
        verifier,
        redirectUri: vendor.redirectUri,
      });
      const res = await vendor.gate.request({ ...request, secrets }, policy);
      const given = readTokenAnswer(res, new Date());
      if (!given.ok) throw new Error('signIn: the fake refused the code');
      if (person !== undefined) google.people.set(given.tokens.accessToken, person);
      return given.tokens;
    },
    clear() {
      Object.assign(counts, { list_accounts: 0, list_locations: 0, get_location: 0 });
      strays.length = 0;
      vendor.requests.length = 0;
      prepared = [];
      for (const hold of [...holds, ...reached]) hold.release();
      holds = [];
      reached = [];
      google.onRequest = null;
    },
    async close() {
      google.clear();
      await vendor.close();
    },
  };
  return google;
}

/** A connection of the tenant, signed in at the fake; `expiresInMs` is what its token has left. */
export async function connectBusinessProfile(
  db: TenantDb,
  actor: Actor,
  google: FakeGoogle,
  options: { person?: FakePerson; expiresInMs?: number } = {},
): Promise<{ connectionId: string; tokens: OAuthTokens }> {
  const connectionId = newId();
  await createConnection(
    db,
    actor,
    {
      id: connectionId,
      key: `gbp_${connectionId.replaceAll('-', '').slice(-10)}`,
      name: 'Business Profile',
      connector: googleBusiness.key,
      settings: {},
    },
    { features: BUSINESS_FEATURES },
  );
  const tokens = await google.signIn(options.person);
  if (options.expiresInMs !== undefined) {
    tokens.expiresAt = new Date(Date.now() + options.expiresInMs);
  }
  await storeTokens(db, actor, { connectionId, flow: 'code', tokens, kind: 'connect' });
  return { connectionId, tokens };
}
