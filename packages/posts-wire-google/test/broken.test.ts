// @vitest-environment node
// Every reader against answers that nobody would send: 2,000 of each, made from a fixed seed. It never
// throws, a 5xx is only ever `unclear`, a success holds all that proves it, and nothing of what Google or
// the person wrote stands in an error or in a thrown text.
import {
  NO_ACCOUNT_FACTS,
  NOTHING_PREPARED,
  normalText,
  type SendPlan,
  type WireAccount,
  type WireAnswer,
  type WireRequest,
  type WireResponse,
} from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { planOf } from '../../posts/test/walk/run.ts';
import { CODES } from '../src/errors.ts';
import { google } from '../src/index.ts';
import { postName } from '../src/read.ts';

const COUNT = 2_000;
/** In the message, the details, the headers, the plan, the page and the step. */
const CANARY = 'Zq9Canary';
const PLACE: WireAccount = {
  externalId: 'locations/71',
  parentExternalId: 'accounts/72',
  facts: NO_ACCOUNT_FACTS,
};
const NAME = 'accounts/72/locations/71/localPosts/73';
const STEP = JSON.stringify({ open: ['accounts/72'], places: CANARY, accounts: CANARY });

const plan = (more: Partial<SendPlan> = {}): SendPlan =>
  planOf(PLACE.externalId, {
    account: PLACE,
    text: CANARY,
    linkCode: CANARY,
    options: { code: CANARY },
    ...more,
  });

const must = <T>(x: T | undefined): T => {
  if (x === undefined) throw new Error('not there');
  return x;
};

/** A seeded generator: the same answers on every run. */
function random(seed: number) {
  let state = seed;
  return (below: number): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) % below) >>> 0;
  };
}
type Random = ReturnType<typeof random>;
const pick = <T>(next: Random, list: readonly T[]): T => list[next(list.length)] as T;

type Json = Record<string, unknown>;
const isJson = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const VALUES: readonly unknown[] = [
  0,
  1.5,
  -1,
  '',
  ' ',
  'x',
  CANARY,
  'accounts/-',
  'locations/8888',
  'accounts/8899/locations/8888/localPosts/9',
  'LIVE',
  'NEW_WORD',
  true,
  false,
  null,
  [],
  {},
  [null],
  [{}],
  { name: null },
];

/** Every object and list in `x`, `x` itself first. */
function nodes(x: unknown, out: (Json | unknown[])[] = []): (Json | unknown[])[] {
  if (typeof x === 'object' && x !== null) {
    out.push(x as Json);
    for (const inner of Object.values(x)) nodes(inner, out);
  }
  return out;
}

/** The members of the path `a.0.b` made `value`; `drop`: the member is gone. */
function setAt(body: unknown, path: string, value: unknown, drop = false): void {
  const names = path.split('.');
  const last = names.pop() as string;
  let at = body as Json;
  for (const name of names) at = at[name] as Json;
  if (drop) delete at[last];
  else at[last] = value;
}

const NOTHING: readonly (readonly [unknown, boolean])[] = [
  [null, false],
  ['', false],
  [{}, false],
  [[], false],
  [undefined, true],
];

interface Reader {
  name: string;
  good: unknown;
  needs: readonly string[];
  read(r: WireResponse): { codes: string[]; answer: WireAnswer<unknown> };
  /** Whether the body of a success holds all that proves it. */
  proves(body: unknown): boolean;
}

const codesOf = (answer: WireAnswer<unknown>): string[] => {
  if (!answer.ok) return [answer.error.code];
  const value = answer.value as { code?: string; items?: { blocked?: string | null }[] } | null;
  const blocked = value?.items?.flatMap((item) => item.blocked ?? []) ?? [];
  return [...(value?.code === undefined ? [] : [value.code]), ...blocked];
};
const reader = (
  name: string,
  good: unknown,
  needs: readonly string[],
  read: (r: WireResponse) => WireAnswer<unknown>,
  proves: (body: Json) => boolean,
): Reader => ({
  name,
  good,
  needs,
  read: (r) => {
    const answer = read(r);
    return { answer, codes: codesOf(answer) };
  },
  proves: (body) => isJson(body) && !Object.hasOwn(body, 'error') && proves(body),
});

const isOurs = (name: unknown): boolean => postName(name)?.place === PLACE.externalId;
const isPost = (name: unknown): boolean => isOurs(name) && postName(name)?.post === '73';
const listOf = (x: unknown, one: (entry: Json) => boolean): boolean =>
  Array.isArray(x) && x.every((entry) => isJson(entry) && one(entry));
const idOf = (kind: string) => (x: unknown) =>
  typeof x === 'string' && new RegExp(`^${kind}/[A-Za-z0-9][A-Za-z0-9_-]*$`).test(x);

const POST = {
  name: NAME,
  state: 'LIVE',
  summary: 'New words',
  searchUrl: 'https://local.google.com/place?id=9',
  createTime: '2027-01-04T08:00:00Z',
  callToAction: { actionType: 'BOOK', url: 'https://shop.example.com/a' },
  offer: { redeemOnlineUrl: 'https://shop.example.com/r' },
};
const EDIT = must(google.edit)(PLACE, NAME, 'New words');
const REMOVE = must(google.remove)(PLACE, NAME);
const judged = (sent: WireRequest) => (r: WireResponse) => {
  const error = google.errorOf(r, sent);
  return error === null ? ({ ok: true, value: null } as const) : ({ ok: false, error } as const);
};

const READERS: readonly Reader[] = [
  reader(
    'the list of accounts',
    { accounts: [{ name: 'accounts/72' }, { name: 'accounts/74' }], nextPageToken: 't2' },
    ['accounts', 'accounts.0.name'],
    (r) => google.readAccounts(r, null),
    (body) => listOf(body.accounts, (one) => idOf('accounts')(one.name)),
  ),
  reader(
    'the list of places',
    {
      locations: [
        {
          name: 'locations/71',
          title: 'Shop',
          storefrontAddress: { addressLines: ['A 1'], postalCode: '1', locality: 'T' },
          metadata: { hasVoiceOfMerchant: true },
        },
        { name: 'locations/75', title: 'Stall' },
      ],
      nextPageToken: 't2',
    },
    ['locations.0.name', 'locations.0.title'],
    (r) => google.readAccounts(r, STEP),
    // A list that is not there is an account without places.
    (body) =>
      listOf(body.locations ?? [], (one) => {
        const title = one.title;
        return idOf('locations')(one.name) && typeof title === 'string' && title.trim() !== '';
      }),
  ),
  reader(
    'the facts',
    { name: 'locations/71', title: 'Shop', metadata: { hasVoiceOfMerchant: true } },
    ['name'],
    (r) => must(google.readFacts)(r, PLACE),
    (body) => body.name === PLACE.externalId,
  ),
  reader(
    'publish',
    { ...POST, state: 'PROCESSING' },
    ['name'],
    (r) => google.readPublish(r, plan(), NOTHING_PREPARED),
    (body) => isOurs(body.name),
  ),
  reader(
    'the look by id',
    POST,
    ['name', 'state'],
    (r) => google.readLook(r, plan({ externalId: NAME }), NOTHING_PREPARED, null),
    (body) => isPost(body.name) && typeof body.state === 'string',
  ),
  reader(
    'the look by list',
    { localPosts: [POST, { ...POST, name: `${NAME}0` }], nextPageToken: 't2' },
    ['localPosts', 'localPosts.0.name'],
    (r) => google.readLook(r, plan(), NOTHING_PREPARED, CANARY),
    (body) => listOf(body.localPosts, (one) => isOurs(one.name)),
  ),
  reader(
    'a change',
    POST,
    ['name', 'summary'],
    judged(EDIT),
    (body) =>
      isPost(body.name) &&
      typeof body.summary === 'string' &&
      normalText(body.summary) === 'New words',
  ),
  reader('a removal', {}, [], judged(REMOVE), (body) => Object.keys(body).length === 0),
  // Google has nothing to prepare, so no answer is a success.
  reader(
    'readPrepare',
    POST,
    ['name'],
    (r) => google.readPrepare(r, plan(), NOTHING_PREPARED),
    () => false,
  ),
];

const bytes = (text: string) => new TextEncoder().encode(text);

/** The text of one changed body, and what was done to it. */
function changed(next: Random, good: unknown): Uint8Array {
  const body = structuredClone(good) as unknown;
  const all = nodes(body);
  const node = all.length === 0 ? null : pick(next, all);
  const names = node === null ? [] : Object.keys(node);
  const inside = node as Json;
  switch (next(8)) {
    case 0: {
      const whole = bytes(JSON.stringify(body));
      return whole.slice(0, next(whole.length + 1));
    }
    case 1: {
      const bent = bytes(JSON.stringify(body));
      for (let i = next(3); i >= 0; i -= 1) bent[next(bent.length)] = next(256);
      return bent;
    }
    case 2: {
      const text = JSON.stringify(body);
      const depth = pick(next, [1, 2, 30, 100_000]);
      return bytes(
        next(2) === 0
          ? `${'['.repeat(depth)}${text}${']'.repeat(depth)}`
          : `{"${pick(next, ['data', 'error', 'body', '__proto__'])}":${text}}`,
      );
    }
    case 3:
    case 4:
      if (names.length > 0) inside[pick(next, names)] = pick(next, VALUES);
      break;
    case 5:
      if (names.length > 0) delete inside[pick(next, names)];
      break;
    case 6: {
      // An own member of that name, as `JSON.parse` makes one: what stood there moves below it.
      const name = names.length > 0 ? pick(next, names) : 'name';
      const value = inside[name];
      delete inside[name];
      Object.defineProperty(inside, '__proto__', { value: { [name]: value }, enumerable: true });
      break;
    }
    default:
      if (node !== null)
        inside[pick(next, ['error', 'extra', 'nextPageToken'])] = pick(next, VALUES);
  }
  return bytes(JSON.stringify(body));
}

const STATUSES = [201, 204, 302, 400, 401, 403, 404, 408, 409, 429, 500, 502, 503, 599];
const WORDS = [
  'UNAUTHENTICATED',
  'PERMISSION_DENIED',
  'NOT_FOUND',
  'RESOURCE_EXHAUSTED',
  'INVALID_ARGUMENT',
  'FAILED_PRECONDITION',
  CANARY,
];
const errorBody = (status: number, word: string, quota: string) => ({
  error: {
    code: status,
    status: word,
    message: CANARY,
    details: [{ reason: CANARY, metadata: { quota_limit_value: quota, service: CANARY } }],
  },
});

function headersOf(next: Random): Record<string, string> {
  return {
    'x-canary': CANARY,
    'retry-after': pick(next, [CANARY, '30', '0', '-1', '999999999', '']),
  };
}

/** The first answers put nothing in the place of each member of `needs`; the others are made at random. */
function answers(of: Reader, seed: number): WireResponse[] {
  const next = random(seed);
  const made: WireResponse[] = [{ status: 200, headers: {}, body: bytes(JSON.stringify(of.good)) }];
  for (const path of of.needs) {
    for (const [value, drop] of NOTHING) {
      const body = structuredClone(of.good);
      setAt(body, path, value, drop);
      made.push({ status: 200, headers: headersOf(next), body: bytes(JSON.stringify(body)) });
    }
  }
  while (made.length < COUNT) {
    const status = next(3) > 0 ? 200 : next(4) === 0 ? 100 + next(600) : pick(next, STATUSES);
    const good =
      status !== 200 && next(2) === 0
        ? errorBody(status, pick(next, WORDS), pick(next, ['0', '5', CANARY]))
        : of.good;
    const isWhole = next(8) === 0;
    const body = isWhole ? bytes(JSON.stringify(good)) : changed(next, good);
    made.push({ status, headers: headersOf(next), body });
  }
  return made;
}

const textOf = (r: WireResponse): unknown => JSON.parse(new TextDecoder().decode(r.body));

describe('every reader, against 2,000 made answers', () => {
  it.each(READERS.map((of, i) => [of.name, of, i + 1] as const))('%s', (_name, of, seed) => {
    const made = answers(of, seed);
    let successes = 0;
    let errors = 0;
    for (const [i, r] of made.entries()) {
      // A throw of the reader ends the test here.
      const { answer, codes } = of.read(r);
      for (const code of codes) expect(CODES, `${i}: ${code}`).toContain(code);
      if (r.status >= 500) expect(!answer.ok && answer.error.class, `${i}`).toBe('unclear');
      if (answer.ok) {
        successes += 1;
        expect(r.status, `${i}`).toBe(200);
        expect(of.proves(textOf(r)), `${i}: ${new TextDecoder().decode(r.body)}`).toBe(true);
      } else {
        errors += 1;
        expect(JSON.stringify(answer.error), `${i}`).not.toContain(CANARY);
      }
    }
    expect(made).toHaveLength(COUNT);
    expect(errors).toBeGreaterThan(500);
    if (of.name !== 'readPrepare') expect(successes).toBeGreaterThan(20);
  });

  it('proves nothing where a member of needs holds nothing', () => {
    for (const of of READERS) {
      for (const path of of.needs) {
        for (const [value, drop] of NOTHING) {
          // An empty list is a list of accounts that holds none: all that is asked is there.
          if (path === 'accounts' && Array.isArray(value)) continue;
          if (path === 'localPosts' && Array.isArray(value)) continue;
          const body = structuredClone(of.good);
          setAt(body, path, value, drop);
          const r = { status: 200, headers: {}, body: bytes(JSON.stringify(body)) };
          expect(of.read(r).answer.ok, `${of.name} ${path} ${JSON.stringify(value)}`).toBe(false);
        }
      }
    }
  });
});

describe('what a person or Google wrote never stands in a thrown text', () => {
  const bad = `locations/${CANARY}/../x`;
  const lost: WireAccount = { ...PLACE, externalId: bad };
  const throwing: readonly (readonly [string, () => unknown])[] = [
    ['accounts', () => google.accounts(CANARY)],
    ['accounts with a step', () => google.accounts(`{"open":["${CANARY}"]}`)],
    ['facts', () => must(google.facts)(lost)],
    [
      'publish without a place',
      () => google.publish(plan({ account: lost }), NOTHING_PREPARED, ''),
    ],
    ['publish with its options', () => google.publish(plan(), NOTHING_PREPARED, '')],
    [
      'publish with a topic',
      () => google.publish(plan({ options: { topic: CANARY } }), NOTHING_PREPARED, ''),
    ],
    [
      'publish with a link',
      () =>
        google.publish(
          plan({ options: {}, link: { url: `http://${CANARY}`, title: null } }),
          NOTHING_PREPARED,
          '',
        ),
    ],
    ['prepare', () => google.prepare(plan({ options: { [CANARY]: CANARY } }), NOTHING_PREPARED)],
    ['look by id', () => google.look(plan({ externalId: CANARY }), NOTHING_PREPARED, null)],
    ['look by list', () => google.look(plan(), NOTHING_PREPARED, `{{${CANARY}`)],
    ['edit', () => must(google.edit)(PLACE, CANARY, CANARY)],
    ['edit of half a character', () => must(google.edit)(PLACE, NAME, `${CANARY}\ud800`)],
    ['remove', () => must(google.remove)(PLACE, CANARY)],
    ['accountOf', () => google.accountOf({ ...REMOVE, account: CANARY })],
  ];

  it.each(throwing)('%s', (_name, run) => {
    let thrown: unknown;
    try {
      run();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(TypeError);
    const { message, cause, stack = '' } = thrown as Error;
    expect(cause).toBeUndefined();
    expect(message).not.toContain(CANARY);
    expect(stack.split('\n')[0]).not.toContain(CANARY);
  });
});
