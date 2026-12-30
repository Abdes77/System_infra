// @vitest-environment node
// Attacks on the finished package by someone who did not build it. Each finding is a named test
// `attack: …` that failed before its repair; what found nothing stays as a test too. Broken input
// and broken answers are made from the fixtures. The generators are seeded, so a failure comes back.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { overTwice, type Room, WorkCounter } from '../../../tools/test/work.ts';
import { googleAds, wire } from '../src/index.ts';
import type {
  CreateCampaignInput,
  CreateLeadFormInput,
  SendResultsInput,
  WireAnswer,
  WireContext,
  WireError,
  WireOperation,
  WireRequest,
  WireResponse,
  WireResult,
} from '../src/wire.ts';
import { jsonBody } from './fields.ts';
import {
  CONTEXT,
  currencyWith,
  type Fixture,
  fixtureFolders,
  fixturesOf,
  leadHookFixtures,
  responseOf,
} from './fixtures.ts';

type Json = Record<string, unknown>;
type AnyOperation = WireOperation<unknown, unknown>;
type Package = Pick<typeof import('../src/index.ts'), 'googleAds' | 'wire'>;

const OTHER = '5555555555';
const SEED = 41_628;
console.info(`attacks: seed ${SEED}`);

/** A small generator of numbers from 0 to 1 (mulberry32). */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

// ---------- the operations and their fixtures ----------

const NAMES = fixtureFolders().filter((name) => name !== 'errors' && name !== 'leadHook');
const FIXTURES = new Map(NAMES.map((name) => [name, fixturesOf(name)]));
const all = (name: string): Fixture[] => FIXTURES.get(name) ?? [];
const fixture = (name: string, file: string): Fixture => {
  const found = all(name).find((f) => f.file === `${name}/${file}`);
  if (found === undefined) throw new Error(`${name}/${file} is missing`);
  return found;
};
const inputOf = <T>(name: string, file = 'build.json'): T =>
  structuredClone(fixture(name, file).input) as T;

/** The operation, called with the input as the fixture holds it. */
function operationOf(name: string, from: Package = { wire, googleAds }): AnyOperation {
  if (name === 'googleAds.accountCapFor') {
    const real = (input: unknown) => {
      const { ids } = input as { ids: Parameters<typeof googleAds.accountCapFor>[0] };
      return from.googleAds.accountCapFor(ids) as unknown as AnyOperation;
    };
    const capOf = (input: unknown) => (input as { value: unknown }).value;
    return {
      effect: 'change',
      build: (ctx, input) => real(input).build(ctx, capOf(input)),
      parse: (ctx, input, response) => real(input).parse(ctx, capOf(input), response),
    };
  }
  const [first = '', second] = name.split('.');
  const table: unknown =
    second === undefined
      ? from.wire.operations
      : first === 'manager'
        ? from.wire.manager
        : from.googleAds;
  return (table as Record<string, AnyOperation>)[second ?? first] as AnyOperation;
}

const bytes = (value: unknown): Uint8Array =>
  new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const answered = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: bytes(body),
});
const parsed = (name: string, input: unknown, body: unknown, status = 200, ctx = CONTEXT) =>
  operationOf(name).parse(ctx, input, answered(body, status));
const built = (name: string, input: unknown, ctx: WireContext = CONTEXT): WireRequest =>
  operationOf(name).build(ctx, input);
const UNKNOWN = { ok: false, error: { class: 'unknown', outcome: 'unknown' } };

/** The errors in an answer: of the whole, or of its entries. */
const errorsIn = (answer: WireAnswer<unknown>): WireError[] => {
  if (!answer.ok) return [answer.error];
  const entries = Array.isArray(answer.value) ? (answer.value as { error?: WireError }[]) : [];
  return entries.flatMap(({ error }) => (error ? [error] : []));
};

type Path = (string | number)[];

/** Every place in a value, the whole first. */
function placesIn(value: unknown, path: Path = []): Path[] {
  if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return [path];
  const isList = Array.isArray(value);
  return [
    path,
    ...Object.entries(value).flatMap(([key, item]) =>
      placesIn(item, [...path, isList ? Number(key) : key]),
    ),
  ];
}

const at = (value: unknown, path: Path): unknown =>
  path.reduce((inner, key) => (inner as Json)[key], value);

/** Runs `use` while another value stands at the place, and puts the old one back. */
function exchanged<T>(whole: unknown, path: Path, value: unknown, use: () => T): T {
  const parent = at(whole, path.slice(0, -1)) as Json;
  const key = path.at(-1) as string;
  const old = parent[key];
  parent[key] = value;
  try {
    return use();
  } finally {
    parent[key] = old;
  }
}

/** What the call gives, or null when it throws a TypeError. */
function orTypeError<T>(call: () => T): T | null {
  try {
    return call();
  } catch (thrown) {
    expect(thrown).toBeInstanceOf(TypeError);
    return null;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------- 1. another account ----------

/** Names of another account in every spelling, and things that only look like a text. */
const HOSTILE: unknown[] = [
  `customers/${OTHER}/campaigns/1`,
  `../${OTHER}`,
  `1~2/../../${OTHER}`,
  `-1`,
  `111~777~S\n`,
  `111%2F${OTHER}`,
  `customers%2F${OTHER}`,
  '１２３４５６７８９０',
  '١٢٣',
  `${OTHER}\r\nlogin-customer-id: 1`,
  '01234567890',
  '1'.repeat(20),
  '',
  5_555_555_555,
  null,
  undefined,
  [OTHER],
  { toString: () => '111~777~S', valueOf: () => 5 },
  { toJSON: () => `customers/${OTHER}/campaigns/1` },
];

/** The account a list of accounts asks: it stands in the cursor, not in the context. */
const isOwnTurn = (name: string): boolean => name === 'listAccounts';

const READS = NAMES.filter((name) =>
  /^(?:list|get|find|read)[A-Z]/.test(name.split('.').at(-1) ?? ''),
);

describe('attacks: another account', () => {
  it('attack: hostile values at every place of every input and of the context', () => {
    let requests = 0;
    let refused = 0;
    for (const name of NAMES) {
      const operation = operationOf(name);
      const f = all(name).find(({ kind }) => kind === 'build') as Fixture;
      const both = structuredClone({ context: f.context, input: f.input });
      const own = f.context.accountId;
      for (const path of placesIn(both).filter(({ length }) => length > 1)) {
        for (const value of HOSTILE) {
          exchanged(both, path, value, () => {
            let request: WireRequest;
            try {
              request = operation.build(both.context, both.input);
            } catch (thrown) {
              refused += 1;
              expect(thrown, `${name} ${path}`).toBeInstanceOf(TypeError);
              expect((thrown as Error).message, `${name} ${path}`).not.toMatch(
                /5{4}|777|customers\//,
              );
              return;
            }
            requests += 1;
            let account: string | null = null;
            try {
              account = wire.accountOf(request);
            } catch (thrown) {
              expect(thrown).toBeInstanceOf(TypeError);
              return;
            }
            if (!isOwnTurn(name)) expect(account, `${name} ${path}`).toBe(own);
            // The address and the headers hold numbers only, whatever stood in the input.
            expect(request.url).toMatch(/^https:\/\/[a-z]+\.googleapis\.com\/v\d+[\w/:]*$/);
            for (const header of Object.values(request.headers)) {
              expect(header).toMatch(
                /^(?:[1-9]\d{0,18}|application\/json|Bearer \{\{secret:oauthAccessToken\}\})$/,
              );
            }
          });
        }
      }
    }
    expect(requests).toBeGreaterThan(1_000);
    expect(refused).toBeGreaterThan(1_000);
  });

  it('attack: `accountOf` and names of another account in digits of another script or with more between', () => {
    const request = built('setBudget', inputOf('setBudget'));
    for (const name of [
      'customers/５５５５５５５５５５/campaigns/1',
      'customers/٥٥٥/campaigns/1',
      `customers//${OTHER}/campaigns/1`,
      `customers/\u200b${OTHER}/campaigns/1`,
      `customers%2F%2F${OTHER}`,
      `customers/+${OTHER}`,
      'customers/555-555-5555/campaigns/1',
      'customers/555\u2011555\u20115555',
      'customers/555\u200b5555555/campaigns/1',
      `\u2060customers/${OTHER}/campaigns/1`,
      `cust\u00adomers/${OTHER}/campaigns/1`,
    ]) {
      const body = JSON.stringify({ ...jsonBody(request), more: [{ name }] });
      expect(() => wire.accountOf({ ...request, body }), JSON.stringify(name)).toThrow(TypeError);
    }
    // The number alone, in the member that Google's request has for what stands in the address.
    for (const member of ['customerId', 'customer_id']) {
      const body = JSON.stringify({ ...jsonBody(request), [member]: OTHER });
      expect(() => wire.accountOf({ ...request, body }), member).toThrow(TypeError);
    }
  });

  it('attack: `accountOf` and the same number as an account of another kind at Data Manager', () => {
    const request = built('sendResults', inputOf('sendResults'));
    const body = jsonBody(request) as { destinations: Json[] };
    const [destination] = body.destinations as [Json];
    const withDestination = (more: Json): WireRequest => ({
      ...request,
      body: JSON.stringify({ ...body, destinations: [{ ...destination, ...more }] }),
    });
    expect(wire.accountOf(withDestination({}))).toBe(CONTEXT.accountId);
    for (const more of [
      {
        operatingAccount: {
          accountType: 'GOOGLE_ANALYTICS_PROPERTY',
          accountId: CONTEXT.accountId,
        },
      },
      { operatingAccount: { accountId: CONTEXT.accountId } },
      { linkedAccount: { accountType: 'GOOGLE_ADS', accountId: OTHER } },
      { linked_account: { account_type: 'GOOGLE_ADS', account_id: OTHER } },
    ]) {
      expect(() => wire.accountOf(withDestination(more)), JSON.stringify(more)).toThrow(TypeError);
    }
  });

  it('attack: an input that says something else when it is read again', () => {
    /** Gives the right value `count` times and another one from then on. */
    const changing = <T extends object>(value: T, key: keyof T, count: number, later: unknown) => {
      let reads = 0;
      return Object.defineProperty({ ...value }, key, {
        enumerable: true,
        get: () => (reads++ < count ? value[key] : later),
      }) as T;
    };
    const attacks: [string, string][] = [
      ['setBudget', 'id'],
      ['setStatus', 'id'],
      ['createAdGroup', 'campaignId'],
      ['createAd', 'adGroupId'],
      ['createKeywords', 'adGroupId'],
      ['sendResults', 'conversionId'],
    ];
    const later = `customers/${OTHER}/campaigns/9`;
    let sent = 0;
    for (let count = 1; count < 6; count += 1) {
      for (const [name, key] of attacks) {
        const input = changing(inputOf<Json>(name), key, count, later);
        const request = orTypeError(() => built(name, input));
        if (request === null) continue;
        expect(request.body, `${name} ${count}`).not.toContain(OTHER);
        expect(wire.accountOf(request)).toBe(CONTEXT.accountId);
        sent += 1;
      }
      const context = changing(CONTEXT, 'accountId', count, OTHER);
      const request = built('setBudget', inputOf('setBudget'), context);
      // One account or none, never one in the address and another one below.
      const account = orTypeError(() => wire.accountOf(request));
      const named = [...String(request.body).matchAll(/customers\/(\d+)/g)].map(([, id]) => id);
      if (account !== null) expect(new Set(named)).toEqual(new Set([account]));
    }
    expect(sent).toBeGreaterThan(5);
  });

  it('attack: a link of another account in the answer counts as made', () => {
    const own = `customers/${CONTEXT.accountId}/`;
    for (const [name, file] of [
      ['googleAds.linkCampaignAssets', 'answer.json'],
      ['createAd', 'answer-phone.json'],
      ['createAd', 'answer-lead_form.json'],
      ['googleAds.createAssetGroup', 'answer.json'],
      ['createCampaign', 'answer.json'],
      ['createAdGroup', 'answer-demand_gen.json'],
      ['setBudget', 'answer.json'],
    ] as const) {
      const { input, body, answer } = structuredClone(fixture(name, file));
      expect(parsed(name, input, body)).toEqual(answer);
      const names = placesIn(body).filter(
        (path) => path.at(-1) === 'resourceName' && String(at(body, path)).startsWith(own),
      );
      expect(names.length).toBeGreaterThan(1);
      for (const path of names) {
        const foreign = String(at(body, path)).replace(own, `customers/${OTHER}/`);
        const got = exchanged(body, path, foreign, () => parsed(name, input, body));
        expect(got, `${file} ${path}`).toMatchObject(UNKNOWN);
      }
    }
  });

  it('attack: a row that names a budget, a form or an ad of another account', () => {
    for (const [name, members] of [
      ['listObjects', ['campaignBudget']],
      ['getObject', ['campaignBudget']],
      ['findByMarker', ['campaignBudget']],
      ['readSearchTerms', ['campaignBudget']],
      ['listLeads', ['campaignBudget', 'asset', 'adGroup', 'adGroupAd']],
    ] as const) {
      for (const member of members) {
        const isNamed = (whole: unknown) => (path: Path) =>
          path.at(-1) === member && String(at(whole, path)).startsWith('customers/');
        const f = [fixture(name, 'answer.json'), ...all(name)].find(
          ({ kind, body }) => kind === 'answer' && placesIn(body).some(isNamed(body)),
        );
        expect(f, `${name} ${member}`).toBeDefined();
        const { input, context, body, answer } = structuredClone(f as Fixture);
        expect(parsed(name, input, body, 200, context)).toEqual(answer);
        const path = placesIn(body).find(isNamed(body)) as Path;
        const foreign = String(at(body, path)).replace(CONTEXT.accountId, OTHER);
        expect(foreign).toContain(OTHER);
        const got = exchanged(body, path, foreign, () => parsed(name, input, body, 200, context));
        expect(got, `${name} ${member}`).toMatchObject(UNKNOWN);
      }
    }
  });

  it('attack: a row of a search that names something of another account, at any place', () => {
    const counts = new Map<string, number>();
    for (const name of READS) {
      for (const f of all(name).filter(({ kind }) => kind === 'answer')) {
        const { input, context, body, answer } = structuredClone(f);
        if (!Object.hasOwn(body as object, 'fieldMask')) continue;
        expect(parsed(name, input, body, 200, context), f.file).toEqual(answer);
        for (const path of placesIn(body)) {
          const own = at(body, path);
          if (path.at(-1) !== 'resourceName' || !String(own).startsWith('customers/')) continue;
          const foreign = String(own).replace(/^customers\/\d+/, `customers/${OTHER}`);
          const got = exchanged(body, path, foreign, () => parsed(name, input, body, 200, context));
          expect(got, `${f.file} ${path}`).toMatchObject(UNKNOWN);
          counts.set(name, (counts.get(name) ?? 0) + 1);
        }
      }
    }
    expect([...counts.keys()].sort()).toEqual([...READS].sort());
  });

  it('attack: an address of an ad or a form with a control character at its end', () => {
    const ad = inputOf<Json>('createAd');
    const form = inputOf<Json>('createLeadForm');
    for (const end of ['\u0000', '\u0001', '\u001b', '\u007f', '\u0085']) {
      const what = JSON.stringify(end);
      const finalUrl = `${ad.finalUrl}${end}`;
      expect(() => built('createAd', { ...ad, finalUrl }), what).toThrow(TypeError);
      for (const key of ['privacyUrl', 'thankYouUrl']) {
        const changed = { ...form, [key]: `${form[key]}${end}` };
        expect(() => built('createLeadForm', changed), what).toThrow(TypeError);
      }
    }
  });
});

// ---------- 2. query text ----------

const queryOf = (request: WireRequest): string => (jsonBody(request) as { query: string }).query;
/** A query without what stands in its texts. An open text is left and shows. */
const skeleton = (query: string): string => query.replace(/'(?:[^'\\]|\\.)*'/gu, "''");

describe('attacks: query text', () => {
  const TEXTS = [
    "x' OR name != '",
    "\\' OR 1 = 1 --",
    'ends with \\',
    "ends with \\'",
    '[abc] ]][[ 50% _a_',
    '%',
    'SELECT campaign.id FROM campaign LIMIT 1',
    ') AND (1 = 1 PARAMETERS include_drafts=true',
    '"; DROP',
    '\u2019 OR \uff07',
    'a'.repeat(80),
  ];

  it('attack: quotes, backslashes, brackets and keywords in what a person searches', () => {
    for (const kind of ['place', 'interest']) {
      const input = { ...inputOf<Json>('findTargets'), kind };
      const harmless = skeleton(queryOf(built('findTargets', { ...input, query: 'Lyon' })));
      for (const query of TEXTS) {
        const got = queryOf(built('findTargets', { ...input, query }));
        expect(skeleton(got), query).toBe(harmless);
        // Read back as Google reads it, the pattern is the text itself between two `%`.
        const [literal = ''] = /'(?:[^'\\]|\\.)*'/u.exec(got) ?? [];
        const pattern = literal.slice(1, -1).replace(/\\(.)/gu, '$1');
        expect(pattern.slice(1, -1).replace(/\[([[\]%_])\]/g, '$1')).toBe(query.trim());
        expect(pattern.slice(1, -1).replace(/\[[[\]%_]\]/g, '')).not.toMatch(/[[\]%_]/);
      }
    }
  });

  it('attack: half a character pair, control characters and 100,000 characters', () => {
    const input = inputOf<Json>('findTargets');
    for (const query of ['a\ud800b', '\udc00', 'a\u0000b', 'a\nb', 'a\u2028b', 'a'.repeat(1e5)]) {
      const what = JSON.stringify(query).slice(0, 20);
      expect(() => built('findTargets', { ...input, query }), what).toThrow(TypeError);
    }
  });

  it('attack: every other text that reaches a query', () => {
    const inputs: [string, string[]][] = [
      ['findTargets', ['country']],
      ['findByMarker', ['marker', 'parentId', 'cursor']],
      ['listObjects', ['parentId', 'cursor']],
      ['getObject', ['id', 'parentId']],
      ['readFigures', ['from', 'to']],
      ['readSearchTerms', ['from', 'to']],
      ['listLeads', ['formId', 'from', 'cursor']],
      ['listLeadForms', ['cursor']],
      ['listConversions', ['cursor']],
      ['listAccounts', ['cursor']],
      ['manager.findAccounts', ['marker', 'cursor']],
    ];
    const cursors = ['campaign', 'ad_group', 'conversion', 'lead_form', 'client', 'account'].map(
      (stage) => Buffer.from(`g1.${stage}.1 OR 1 = 1`).toString('base64url'),
    );
    const texts = [...TEXTS, ...cursors, '1 OR 1 = 1', "2027-01-01'", 'a\u0000', '1'.repeat(1e5)];
    for (const [name, keys] of inputs) {
      const input = inputOf<Json>(name);
      for (const key of keys) {
        expect(Object.keys(input), name).toContain(key);
        for (const text of texts) {
          expect(() => built(name, { ...input, [key]: text }), `${name} ${key} ${text}`).toThrow(
            TypeError,
          );
        }
      }
    }
  });

  it('attack: Google’s own page token stands nowhere but in `pageToken`', () => {
    const token = "x' OR 1 = 1";
    const cursor = Buffer.from(`g1.campaign.${token}`).toString('base64url');
    const input = { ...inputOf<Json>('readFigures'), level: 'campaign', cursor };
    const first = built('readFigures', { ...input, cursor: null });
    const next = built('readFigures', input);
    expect(jsonBody(next)).toEqual({ ...jsonBody(first), pageToken: token });
  });

  it('attack: one keyword that names an account keeps the whole list back', () => {
    const bad = ['customers/5', `customers/${OTHER}/campaigns/1`, 'Customers/5/x', ' customers/5 '];
    const texts = ['roof repair', ...bad];
    const refused = { class: 'invalid', code: 'keyword_not_valid', outcome: 'not_applied' };
    const keywords = texts.map((text) => ({ text, match: 'broad' }));
    for (const [name, change] of [
      ['createKeywords', { keywords }],
      ['addNegativeKeywords', { texts }],
    ] as const) {
      const input = { ...inputOf<Json>(name), ...change };
      const request = built(name, input);
      expect(wire.accountOf(request)).toBe(CONTEXT.accountId);
      expect((jsonBody(request) as { operations: unknown[] }).operations).toHaveLength(1);
      const answer = parsed(name, input, {}) as { ok: true; value: Json[] };
      expect(answer.value.map(({ text }) => text)).toEqual(texts);
      expect(answer.value.slice(1).map(({ error }) => error)).toEqual(
        bad.map(() => expect.objectContaining(refused)),
      );
      const own = `customers/${CONTEXT.accountId}/x`;
      const alone = name === 'createKeywords' ? { keywords: [{ text: own, match: 'exact' }] } : {};
      const only = built(name, { ...input, texts: [own], ...alone });
      expect(queryOf(only)).toBe('SELECT customer.id FROM customer LIMIT 1');
    }
    const campaign = { ...inputOf<Json>('createCampaign'), negativeKeywords: [bad[0]] };
    expect(parsed('createCampaign', campaign, {})).toMatchObject({ error: refused });
  });
});

// ---------- 3. money ----------

const MAX = Number.MAX_SAFE_INTEGER;
const NO_AMOUNTS: unknown[] = [0, -1, 1.5, Number.NaN, Infinity, MAX + 1, '5000', [5], undefined];
const DIGITS = [0, 2, 3, 4];
/** Written out as text, so that no arithmetic of the package is used again. */
const micros = (minor: number, digits: number): string => `${minor}${'0'.repeat(6 - digits)}`;
const bidWith = (more: Json): Json => ({
  strategy: 'max_clicks',
  targetMinor: null,
  maxClickMinor: null,
  ...more,
});

describe('attacks: money', () => {
  it('attack: amounts at the edge, in every place an amount is sent', () => {
    const budget = inputOf<Json>('setBudget');
    const campaign = inputOf<Json>('createCampaign');
    const cap = inputOf<{ ids: Json; value: Json }>('googleAds.accountCapFor');
    const sends: [string, (minor: unknown) => unknown][] = [
      ['setBudget', (dailyMinor) => ({ ...budget, dailyMinor })],
      ['createCampaign', (dailyMinor) => ({ ...campaign, dailyMinor })],
      [
        'setBid',
        (maxClickMinor) => ({ kind: 'campaign', id: '1~2~S', bid: bidWith({ maxClickMinor }) }),
      ],
      [
        'googleAds.accountCapFor',
        (moreMinor) => ({
          ids: { ...cap.ids, accountBudgetId: '5' },
          value: { moreMinor, spentMinor: 0 },
        }),
      ],
    ];
    for (const [name, input] of sends) {
      for (const currencyDigits of DIGITS) {
        const ctx = { ...CONTEXT, ...currencyWith(currencyDigits) };
        for (const minor of [1, 99, 5_000, MAX]) {
          expect(built(name, input(minor), ctx).body, name).toContain(
            `"${micros(minor, currencyDigits)}"`,
          );
        }
        for (const minor of NO_AMOUNTS) {
          expect(() => built(name, input(minor), ctx), `${name} ${minor}`).toThrow(TypeError);
        }
      }
      for (const currencyDigits of [-1, 7, 1.5, Number.NaN, '2', null]) {
        const ctx = { ...CONTEXT, currencyDigits } as WireContext;
        expect(() => built(name, input(5), ctx), `${name} ${currencyDigits}`).toThrow(TypeError);
      }
    }
  });

  it('attack: a limit of a bid that the kind cannot have is dropped', () => {
    const TARGET = 1_231;
    const CLICK = 4_561;
    let sent = 0;
    let refusals = 0;
    for (const letter of ['S', 'P', 'D', 'O']) {
      for (const strategy of ['max_clicks', 'max_conversions', 'target_cost']) {
        for (const targetMinor of [null, TARGET]) {
          for (const maxClickMinor of [null, CLICK]) {
            const input = {
              kind: 'campaign',
              id: `111~777~${letter}`,
              bid: { strategy, targetMinor, maxClickMinor },
            };
            if (strategy === 'target_cost' && targetMinor === null) {
              expect(() => built('setBid', input)).toThrow(TypeError);
              continue;
            }
            const body = jsonBody(built('setBid', input)) as Json;
            if ('query' in body) {
              refusals += 1;
              expect(parsed('setBid', input, {})).toMatchObject({
                error: { class: 'invalid', outcome: 'not_applied' },
              });
              continue;
            }
            sent += 1;
            for (const limit of [targetMinor, maxClickMinor]) {
              if (limit !== null) expect(JSON.stringify(body)).toContain(`"${micros(limit, 2)}"`);
            }
          }
        }
      }
    }
    expect([sent, refusals]).toEqual([10, 30]);
  });

  it('attack: a limit of the targeting that the kind cannot have is dropped', () => {
    const target = { facet: 'interest', id: '80432', label: 'x' };
    const radius = { kind: 'radius', latitude: 45, longitude: 4, km: 10 };
    const campaign = inputOf<Json & { targeting: Json }>('createCampaign');
    for (const kind of ['search', 'performance_max', 'demand_gen']) {
      for (const limits of [
        { targets: [target] },
        { ageMin: 21 },
        { ageMax: 30 },
        { ageMin: 45, ageMax: 24 },
        { ageMin: Number.NaN },
        { places: [] },
        { excludedPlaces: [radius] },
      ]) {
        const targeting = { ...campaign.targeting, ...limits };
        const input = {
          ...campaign,
          kind,
          targeting,
          bid: bidWith({ strategy: 'max_conversions' }),
        };
        expect(queryOf(built('createCampaign', input)), kind).toContain('customer.id');
      }
    }
    // The asset group of Performance Max stands for the ad group, which refuses such targets.
    const both = inputOf<{ group: Json & { targeting: Json }; ad: Json }>(
      'googleAds.createAssetGroup',
    );
    const targeting = { ...both.group.targeting, targets: [target] };
    const input = { ...both, group: { ...both.group, targeting } };
    expect(parsed('googleAds.createAssetGroup', input, {})).toMatchObject({
      ok: false,
      error: { code: 'target_not_supported', outcome: 'not_applied' },
    });
  });

  it('attack: value and currency of a result', () => {
    const input = inputOf<SendResultsInput>('sendResults');
    const one = (more: object): unknown => ({
      ...input,
      results: [{ ...input.results[0], ...more }],
    });
    for (const [currency, digits] of [
      ['EUR', 2],
      ['JPY', 0],
      ['KWD', 3],
    ] as const) {
      for (const valueMinor of [0, 1, 999, 123_456]) {
        const { body } = built('sendResults', one({ currency, valueMinor }));
        const units = Number(`${valueMinor}e-${digits}`);
        expect(body).toContain(`"conversionValue":${units},"currency":"${currency}"`);
      }
    }
    for (const valueMinor of [...NO_AMOUNTS.slice(1), 5n]) {
      expect(() => built('sendResults', one({ valueMinor }))).toThrow(TypeError);
    }
    // One of these alone would keep back all other results of the request.
    for (const currency of [['EUR'], { toString: () => 'EUR' }, 'EUR\n', 'ЕUR']) {
      expect(parsed('sendResults', one({ currency, valueMinor: 1 }), {})).toMatchObject({
        value: [{ error: { code: 'currency_not_valid' } }],
      });
    }
  });

  it('attack: days and times at the edge', () => {
    const end = (endDay: unknown) => built('setEndDay', { ...inputOf<Json>('setEndDay'), endDay });
    for (const day of ['2027-12-31', '2028-02-29', '2000-02-29', '2027-01-01']) {
      expect(end(day).body).toContain(`"${day} 23:59:59"`);
    }
    for (const day of ['2027-02-29', '2100-02-29', '2027-04-31', '2027-13-01', '2027-00-10']) {
      expect(() => end(day), day).toThrow(TypeError);
    }
    for (const day of [
      '2027-1-1',
      '2027-01-01\n',
      '２０２７-01-01',
      '+002027-01-01',
      '0000-01-01',
    ]) {
      expect(() => end(day), day).toThrow(TypeError);
    }

    // 1 November 2026 has the hour from one to two twice in New York; 8 March leaves one out.
    const { input, body } = structuredClone(fixture('listLeads', 'answer.json'));
    const path = placesIn(body).find((one) => one.at(-1) === 'submissionDateTime') as Path;
    const timeOf = (text: string): unknown =>
      exchanged(body, path, text, () => {
        const answer = parsed('listLeads', input, body) as { value: { items: { at: string }[] } };
        return answer.value.items[0]?.at;
      });
    expect(timeOf('2026-11-01 01:30:00')).toBe('2026-11-01T05:30:00.000Z');
    expect(timeOf('2026-11-01 02:00:00')).toBe('2026-11-01T07:00:00.000Z');
    expect(timeOf('2026-03-08 02:30:00')).toBe('2026-03-08T07:00:00.000Z');
    expect(timeOf('2026-12-31 23:59:59')).toBe('2027-01-01T04:59:59.000Z');
    expect(timeOf('2028-02-29 12:00:00')).toBe('2028-02-29T17:00:00.000Z');

    const leads = { ...(input as Json), cursor: null, formId: null };
    const firstDay = (from: string): string | undefined =>
      />= '([^']*)'/.exec(queryOf(built('listLeads', { ...leads, from })))?.[1];
    expect(firstDay('2026-12-01T04:59:59Z')).toBe('2026-11-30');
    expect(firstDay('2026-12-01T05:00:00Z')).toBe('2026-12-01');
    expect(firstDay('1990-01-01T00:00:00Z')).toBe('2026-10-22');
  });

  it('attack: an amount of Google that is no amount is read as none', () => {
    const { input, body } = structuredClone(fixture('readFigures', 'answer.json'));
    const path = placesIn(body).find((one) => one.at(-1) === 'costMicros') as Path;
    for (const cost of [null, '', '-1', -1, '1.5', 'NaN', '1e400', '0x10', ' 1', [], true, '٣']) {
      const got = exchanged(body, path, cost, () => parsed('readFigures', input, body));
      expect(got, JSON.stringify(cost)).toMatchObject(UNKNOWN);
    }
    // A count below 0 or half a click is no count.
    for (const member of ['clicks', 'impressions']) {
      const place = placesIn(body).find((one) => one.at(-1) === member) as Path;
      for (const count of ['-1', -5, 1.5]) {
        const got = exchanged(body, place, count, () => parsed('readFigures', input, body));
        expect(got, `${member} ${count}`).toMatchObject(UNKNOWN);
      }
    }
  });
});

// ---------- 4. answers ----------

/** Of each member that an answer of ours may have, the types it has in the fixtures. */
const TYPES = new Map<string, Set<string>>();
const typeOf = (value: unknown): string =>
  value === null ? 'null' : Array.isArray(value) ? 'list' : typeof value;
for (const f of NAMES.flatMap(all)) {
  if (!('answer' in f)) continue;
  for (const path of placesIn(f.answer)) {
    const key = String(path.findLast((part) => typeof part === 'string'));
    const isEntry = typeof path.at(-1) === 'number';
    const name = isEntry ? `${key}[]` : key;
    TYPES.set(name, (TYPES.get(name) ?? new Set()).add(typeOf(at(f.answer, path))));
  }
}
// Members the contract lets be empty, whether a fixture shows it or not.
for (const name of ['campaignId', 'adGroupId', 'adId', 'clickId', 'finalUrl', 'endDay', 'parentId'])
  TYPES.get(name)?.add('null');
for (const name of ['dailyMinor', 'lifetimeMinor', 'sharedBudgetId', 'limitMinor', 'error'])
  TYPES.get(name)?.add('null');
TYPES.get('retryAfterMs')?.add('number');
TYPES.get('field')?.add('string');

/** What is wrong with an answer of ours, or null. */
function wrongIn(answer: WireAnswer<unknown>): string | null {
  for (const path of placesIn(answer)) {
    const key = String(path.findLast((part) => typeof part === 'string'));
    const value = at(answer, path);
    const types = TYPES.get(typeof path.at(-1) === 'number' ? `${key}[]` : key);
    if (types !== undefined && !types.has(typeOf(value))) return `${path} is ${typeOf(value)}`;
    if (typeof value === 'number' && !Number.isFinite(value)) return `${path} is ${value}`;
  }
  for (const { class: errorClass, code, message, outcome } of errorsIn(answer)) {
    const isUnsure = errorClass === 'unknown' || errorClass === 'transient';
    if (isUnsure && outcome !== 'unknown') return `${errorClass} is ${outcome}`;
    if (code === '' || code.length > 100 || message.length > 1_000) return 'a text of an error';
  }
  return null;
}

const REPLACEMENTS: unknown[] = [null, 7, -1.5, 'x', '', [], { a: 1 }];
/** What `keywords` and `sendResults` give: an entry for each of the input. */
const ENTRIES = ['createKeywords', 'addNegativeKeywords', 'sendResults'];

describe('attacks: answers', () => {
  // Nearly all the time is the reading of 31,000 answers, so those of a success are three cases.
  const isObjects = (name: string) => name === 'listObjects';
  const isList = (name: string) => /^(?:manager\.)?(?:find|get|list)[A-Z]/.test(name);
  it.each<[title: string, kind: Fixture['kind'], names: string[]]>([
    ['answer fixture replaced in turn', 'answer', NAMES.filter(isObjects)],
    [
      'answer fixture replaced in turn, other lists',
      'answer',
      NAMES.filter((name) => isList(name) && !isObjects(name)),
    ],
    [
      'answer fixture replaced in turn, all others',
      'answer',
      NAMES.filter((name) => !isList(name)),
    ],
    ['error fixture replaced in turn', 'error', NAMES],
  ])('attack: each member of every %s', (_, kind, names) => {
    let count = 0;
    for (const name of names) {
      const operation = operationOf(name);
      for (const f of all(name).filter((one) => one.kind === kind)) {
        if (typeof f.body !== 'object' || f.body === null || ArrayBuffer.isView(f.body)) continue;
        const body = structuredClone(f.body);
        const response = (): WireResponse => ({ ...responseOf(f), body: bytes(body) });
        const right = f.answer as WireAnswer<unknown>;
        for (const path of placesIn(body).slice(1)) {
          for (const value of REPLACEMENTS) {
            const got = exchanged(body, path, value, () =>
              operation.parse(f.context, f.input, response()),
            );
            count += 1;
            const what = `${f.file} ${path} ${JSON.stringify(value)}`;
            expect(wrongIn(got), what).toBeNull();
            const isAccepted = f.status === 200;
            if (operation.effect === 'read' || !got.ok) {
              // After a success only a broken answer is left, and that proves nothing.
              if (isAccepted && right.ok && !got.ok) {
                expect(got.error.outcome, what).toBe('unknown');
              }
              continue;
            }
            // A change is done as the fixture says, or it is not said to be done.
            if (!ENTRIES.includes(name)) {
              expect(got, what).toEqual(right);
              continue;
            }
            const { results, keywords, texts } = f.input as Record<string, unknown[] | undefined>;
            const entries = got.value as { error: WireError | null }[];
            expect(entries, what).toHaveLength((results ?? keywords ?? texts ?? []).length);
            if (!isAccepted) expect(errorsIn(got), what).toHaveLength(entries.length);
            else if (name !== 'sendResults') {
              const wanted = (right as { value: unknown[] }).value;
              entries.forEach((entry, i) => {
                if (entry.error === null) expect(entry, what).toEqual(wanted[i]);
              });
            }
          }
        }
      }
    }
    expect(count).toBeGreaterThan(5_000);
  });

  it('attack: a success status with an error inside', () => {
    const inside = {
      code: 403,
      message: 'The caller does not have permission',
      status: 'PERMISSION_DENIED',
    };
    for (const name of NAMES) {
      const f = fixture(name, 'answer.json');
      // Two operations refuse everything and look at no answer.
      if (!(f.answer as WireAnswer<unknown>).ok) continue;
      for (const error of [inside, {}, 'failed', [inside]]) {
        const bodies = [{ error }, { ...(f.body as Json), error }];
        for (const body of bodies) {
          const got = parsed(name, f.input, body, 200, f.context);
          expect(got, `${f.file} ${JSON.stringify(error)}`).toMatchObject(UNKNOWN);
        }
      }
    }
  });

  it('attack: an error status with a success inside', () => {
    for (const name of NAMES) {
      const f = fixture(name, 'answer.json');
      const operation = operationOf(name);
      for (const status of [100, 301, 304, 400, 401, 409, 429, 500, 503, 600, 0, Number.NaN]) {
        const got = operation.parse(f.context, f.input, { ...responseOf(f), status });
        expect(got.ok, `${f.file} ${status}`).toBe(false);
        const isSure = status >= 400 && status < 500;
        const refused = (f.answer as WireAnswer<unknown>).ok === false;
        if (!isSure && !refused) expect(got).toMatchObject({ error: { outcome: 'unknown' } });
      }
    }
  });

  it('attack: fewer or more results than were asked for', () => {
    for (const [name, file, list] of [
      ['createCampaign', 'answer.json', 'mutateOperationResponses'],
      ['createAdGroup', 'answer-demand_gen.json', 'mutateOperationResponses'],
      ['createAd', 'answer-phone.json', 'mutateOperationResponses'],
      ['googleAds.createAssetGroup', 'answer.json', 'mutateOperationResponses'],
      ['setBudget', 'answer.json', 'mutateOperationResponses'],
    ] as const) {
      const { input, body, answer } = structuredClone(fixture(name, file));
      const results = (body as Record<string, unknown[]>)[list] as unknown[];
      expect(parsed(name, input, body)).toEqual(answer);
      for (let length = 0; length < results.length; length += 1) {
        const cut = { [list]: results.slice(0, length) };
        expect(parsed(name, input, cut), `${name} ${length}`).toMatchObject(UNKNOWN);
      }
      // An empty result more names nothing; one that names something may stand anywhere in the list.
      expect(parsed(name, input, { [list]: [...results, {}] })).toEqual(answer);
      const more = { [list]: [...results, results.at(-1)] };
      expect(parsed(name, input, more), `${name} more`).toMatchObject(UNKNOWN);
    }
    for (const [name, list] of [
      ['uploadImage', 'results'],
      ['createLeadForm', 'results'],
      ['createConversion', 'mutateOperationResponses'],
    ] as const) {
      const { input, body, answer } = structuredClone(fixture(name, 'answer.json'));
      const [only] = (body as Record<string, unknown[]>)[list] as unknown[];
      expect(parsed(name, input, { [list]: [only] })).toEqual(answer);
      expect(parsed(name, input, { [list]: [only, only] }), name).toMatchObject(UNKNOWN);
      expect(parsed(name, input, { [list]: [] }), name).toMatchObject(UNKNOWN);
    }
  });

  it('attack: a second object of another account beside the changed budget', () => {
    const { input, body } = structuredClone(fixture('setBudget', 'answer.json'));
    const [first, second] = (body as Record<string, Json[]>).mutateOperationResponses as [
      Json,
      Json,
    ];
    const foreign = { resourceName: `customers/${OTHER}/campaigns/1` };
    const mutateOperationResponses = [{ ...first, campaignResult: foreign }, second];
    expect(parsed('setBudget', input, { mutateOperationResponses })).toMatchObject(UNKNOWN);
  });

  it('attack: `parse` of a lead form throws when input or answer cannot be read', () => {
    const input = inputOf<Json>('createLeadForm');
    const no = (): never => {
      throw new Error(FORM_KEY);
    };
    const { parse } = operationOf('createLeadForm');
    const refused = answered({}, 400);
    for (const [given, response] of [
      [Object.defineProperty({ ...input }, 'notify', { get: no }), refused],
      [null, refused],
      [input, null],
      [input, { ...refused, status: Symbol('400') }],
      [input, Object.defineProperty({ ...refused }, 'status', { get: no })],
    ] as [unknown, WireResponse][]) {
      const got = parse(CONTEXT, given, response);
      expect(got).toMatchObject(UNKNOWN);
      expect(JSON.stringify(got)).not.toContain(FORM_KEY.slice(0, 6));
    }
  });

  it('attack: "not applied" although the answer names something that was made', () => {
    const failure = (...indexes: number[]) => ({
      code: 3,
      details: [
        {
          '@type': 'type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure',
          errors: indexes.map((index) => ({
            errorCode: { criterionError: 'INVALID_KEYWORD_TEXT' },
            location: { fieldPathElements: [{ fieldName: 'operations', index }] },
          })),
        },
      ],
    });
    const texts = ['one', 'two'];
    const input = { campaignId: '111~777~S', texts };
    const made = { resourceName: `customers/${CONTEXT.accountId}/campaignCriteria/111~9` };
    // One result for two texts: nobody knows which of the two it is.
    const got = parsed('addNegativeKeywords', input, {
      results: [made],
      partialFailureError: failure(0),
    });
    expect(errorsIn(got).map(({ outcome }) => outcome)).toEqual(['unknown', 'unknown']);

    const link = { campaignId: '112~778~P', leadFormId: '666', phone: '+12025550123' };
    const partialFailureError = failure(0, 1, 2);
    const name = `customers/${CONTEXT.accountId}/campaignAssets/112~666~LEAD_FORM`;
    const LINK = 'googleAds.linkCampaignAssets';
    expect(
      parsed(LINK, link, { mutateOperationResponses: [{}, {}, {}], partialFailureError }),
    ).toMatchObject({ error: { outcome: 'not_applied' } });
    for (const mutateOperationResponses of [
      [{ adGroupAssetResult: { resourceName: name } }, {}, {}],
      [{}, {}, {}, { campaignAssetResult: { resourceName: name } }],
      [{ campaignAssetResult: 7 }, {}, {}],
    ]) {
      expect(
        parsed(LINK, link, { mutateOperationResponses, partialFailureError }),
        JSON.stringify(mutateOperationResponses),
      ).toMatchObject({ error: { outcome: 'unknown' } });
    }
  });

  it('attack: `__proto__`, `constructor` and deep nesting', () => {
    const poison = '"__proto__":{"ok":true,"value":{"id":"1"},"polluted":1},"constructor":{"a":1}';
    const deep = `${'{"details":['.repeat(5_000)}1${']}'.repeat(5_000)}`;
    for (const name of NAMES) {
      const f = all(name).find(({ kind }) => kind === 'answer') as Fixture;
      const right = operationOf(name).parse(f.context, f.input, responseOf(f));
      if (typeof f.body === 'object' && f.body !== null && !ArrayBuffer.isView(f.body)) {
        const body = JSON.stringify(f.body).replace(/(?<!\{)\}/g, `,${poison}}`);
        const got = operationOf(name).parse(f.context, f.input, {
          ...responseOf(f),
          body: bytes(body),
        });
        expect(got, f.file).toEqual(right);
      }
      for (const status of [200, 400]) {
        const body = `{"error":${deep},"results":${deep},"partialFailureError":${deep}}`;
        expect(() => parsed(name, f.input, body, status, f.context)).not.toThrow();
      }
    }
    expect(({} as Json).polluted).toBeUndefined();
  });

  it('in a huge answer the last error counts as much as the first', () => {
    // A hundred for each text of the largest request; many more only cost the test its own time.
    const MANY = 10_000;
    const failure = (one: unknown, last: unknown) => ({
      code: 3,
      details: [{ '@type': 'x.GoogleAdsFailure', errors: [...Array(MANY).fill(one), last] }],
    });
    const at = (index: number, group: string, code: string) => ({
      errorCode: { [group]: code },
      location: { fieldPathElements: [{ fieldName: 'operations', index }] },
    });
    const certain = { class: 'policy', outcome: 'not_applied' };
    const last = at(99, 'policyFindingError', 'POLICY_FINDING');
    const none = { ignored: 1 };

    // Each text keeps its own error, and what names no text is held against those without a result.
    const texts = Array.from({ length: 100 }, (_, i) => `word ${i}`);
    const wrong = at(0, 'criterionError', 'KEYWORD_HAS_INVALID_CHARS');
    for (const [name, input, collection, parent] of [
      [
        'createKeywords',
        {
          campaignId: '111~777~S',
          adGroupId: '222',
          keywords: texts.map((text) => ({ text, match: 'exact' })),
        },
        'adGroupCriteria',
        '222',
      ],
      ['addNegativeKeywords', { campaignId: '111~777~S', texts }, 'campaignCriteria', '111'],
    ] as const) {
      const results = texts.map((_, i) =>
        i === 0 || i === 99
          ? {}
          : { resourceName: `customers/${CONTEXT.accountId}/${collection}/${parent}~${i + 1}` },
      );
      const got = parsed(name, input, { results, partialFailureError: failure(wrong, last) });
      const entries = (got as { value: { error: WireError | null }[] }).value;
      expect(entries, name).toHaveLength(100);
      expect(entries[0]?.error, name).toMatchObject({ class: 'invalid', outcome: 'not_applied' });
      expect(entries[99]?.error, name).toMatchObject(certain);
      expect(entries.slice(1, 99).every(({ error }) => error === null)).toBe(true);
      // One more that names no text, behind all others, while every text has a result or an error.
      const partialFailureError = failure(wrong, last);
      partialFailureError.details[0]?.errors.push(none);
      expect(parsed(name, input, { results, partialFailureError }), name).toMatchObject({
        error: { class: 'unknown', outcome: 'unknown' },
      });
    }

    // "The link is there already" is success only when it is all that the answer says.
    const LINK = 'googleAds.linkCampaignAssets';
    const alone = { campaignId: '112~778~P', leadFormId: '666', phone: null };
    const there = at(0, 'mutateError', 'RESOURCE_ALREADY_EXISTS');
    expect(parsed(LINK, alone, { error: failure(there, there) }, 400)).toMatchObject({ ok: true });
    for (const other of [last, wrong, none]) {
      expect(parsed(LINK, alone, { error: failure(there, other) }, 400)).toMatchObject({
        ok: false,
        error: { class: 'conflict', outcome: 'not_applied' },
      });
    }
    expect(parsed(LINK, alone, { error: failure(none, last) }, 400)).toMatchObject({
      ok: false,
      error: certain,
    });
    const both = { ...alone, phone: '+12025550123' };
    const name = `customers/${CONTEXT.accountId}/campaignAssets/112~666~LEAD_FORM`;
    const mutateOperationResponses = [
      { campaignAssetResult: { resourceName: name } },
      { assetResult: { resourceName: `customers/${CONTEXT.accountId}/assets/7` } },
      { campaignAssetResult: { resourceName: name } },
    ];
    expect(
      parsed(LINK, both, { mutateOperationResponses, partialFailureError: failure(none, last) }),
    ).toMatchObject({ ok: false, error: { class: 'policy', outcome: 'unknown' } });

    // The last violation is the one that names a second event, no event, or the conversion.
    const [result] = inputOf<SendResultsInput>('sendResults').results as [WireResult];
    const results = ['first', 'second', 'third'].map((key) => ({ ...result, key }));
    const refused = (one: unknown, end: unknown) =>
      parsed(
        'sendResults',
        { conversionId: '888', results },
        {
          error: {
            details: [
              { '@type': 'x.BadRequest', fieldViolations: [...Array(MANY).fill(one), end] },
            ],
          },
        },
        400,
      );
    const event = (i: number) => ({ field: `events[${i}].currency`, reason: 'WRONG' });
    expect(refused(event(0), event(2))).toMatchObject({
      ok: true,
      value: [
        { key: 'first', error: { code: 'WRONG', outcome: 'not_applied' } },
        { key: 'second', error: { code: 'not_processed', outcome: 'not_applied' } },
        { key: 'third', error: { code: 'WRONG', outcome: 'not_applied' } },
      ],
    });
    expect(refused(event(0), none)).toMatchObject({ ok: false, error: { code: 'http_400' } });
    expect(refused(none, event(0))).toMatchObject({ ok: false, error: { code: 'http_400' } });
    const tooNew = { reason: 'CONVERSION_ACTION_TOO_RECENTLY_CREATED' };
    expect(refused(none, tooNew)).toMatchObject({ ok: false, error: { class: 'rate' } });
  });
});

// ---------- 5. personal data and secrets ----------

const EMAIL = 'jane.private@example.com';
const PHONE = '+12025550123';
const FORM_KEY = 'form-key/+=<9f3c>&"quoted" 77';

/** A text in the forms in which it could slip out. */
function spellings(text: string): string[] {
  const forms = [text, text.replace('+', ''), encodeURIComponent(text), encodeURI(text)];
  const base64 = [0, 1, 2].map((shift) =>
    Buffer.from(' '.repeat(shift) + text)
      .toString('base64')
      .slice(4, -4),
  );
  return [...forms, ...base64, Buffer.from(text).toString('hex')];
}
const expectNone = (text: string, secret: string, what: string): void => {
  for (const form of spellings(secret)) {
    expect(text.toLowerCase().includes(form.toLowerCase()), `${what}: ${form}`).toBe(false);
  }
};

const RESULT: WireResult = {
  key: 'result-0001',
  kind: 'won',
  at: '2026-12-20T10:00:00.000Z',
  valueMinor: 100,
  currency: 'USD',
  clickIds: {},
  platformLeadId: null,
  email: EMAIL,
  phone: PHONE,
  consent: 'granted',
};
const sent = (more: Partial<WireResult>): SendResultsInput => ({
  conversionId: '888',
  results: [{ ...RESULT, ...more }],
});

describe('attacks: personal data and secrets', () => {
  it('attack: e-mail and phone of a lead in requests, answers and errors', () => {
    for (const more of [
      {},
      { email: ` ${EMAIL.toUpperCase()} ` },
      { phone: '+1 (202) 555-0123' },
      { platformLeadId: EMAIL },
      { clickIds: { gclid: 'ExampleGclid0001' } },
      { clickIds: { fbclid: EMAIL } },
      { kind: 'lost' as const },
      { email: `${EMAIL}@` },
      { at: '2020-01-01T00:00:00Z' },
      { currency: EMAIL },
    ]) {
      const what = JSON.stringify(more);
      const input = sent(more);
      const { url, headers, body } = built('sendResults', input);
      const answers = [
        parsed('sendResults', input, {}),
        parsed('sendResults', input, { error: { message: 'no' } }, 400),
      ];
      for (const text of [JSON.stringify([url, headers]), String(body), JSON.stringify(answers)]) {
        expectNone(text, EMAIL, what);
        expectNone(text, PHONE, what);
      }
    }
    for (const broken of [{ at: EMAIL }, { valueMinor: EMAIL }, { kind: EMAIL }, { email: 5 }]) {
      const input = sent(broken as unknown as Partial<WireResult>);
      let message = 'did not throw';
      try {
        built('sendResults', input);
      } catch (thrown) {
        message = (thrown as Error).message;
      }
      expect(message).not.toBe('did not throw');
      expectNone(message, EMAIL, 'a TypeError');
    }
  });

  it('attack: an e-mail address or a phone number in the address of a visitor, as a click id', () => {
    for (const id of [
      ...[EMAIL, encodeURIComponent(EMAIL), PHONE, '%2B12025550123', '202-555-0123'],
      // Encoded again on its way through another page, and in other signs for the same.
      ...[encodeURIComponent(encodeURIComponent(EMAIL)), '%25252B12025550123', `mailto:${EMAIL}`],
      ...['jane.private\uff20example.com', 'jane.private%EF%BC%A0example.com'],
      ...['\uff11\uff12\uff10\uff12\uff15\uff15\uff15\uff10\uff11\uff12\uff13', `tel:${PHONE}`],
      ...['%28202%29%205550123', '202\u2011555\u20110123', '202/555/0123'],
    ]) {
      const body = String(built('sendResults', sent({ clickIds: { gclid: id } })).body);
      expect(body).not.toContain(id);
      // It is no click id, so the next one counts, or the hashes do.
      expect(body).toContain('"userIdentifiers"');
      const next = sent({ clickIds: { gclid: id, wbraid: 'ExampleWbraid0001' } });
      expect(built('sendResults', next).body).toContain('{"wbraid":"ExampleWbraid0001"}');
      const alone = sent({ clickIds: { gclid: id }, email: null, phone: null });
      const answer = parsed('sendResults', alone, {});
      expect(errorsIn(answer)).toMatchObject([{ code: 'no_match_key' }]);
      expect(JSON.stringify(answer)).not.toContain(id);
    }
    // A real one goes out as it came, also with a long number or a percent sign in it.
    for (const id of ['CjwKCAjw-1234567890_abc', 'EAIaIQ%3D%3D', 'x%', '%zz%4']) {
      const { body } = built('sendResults', sent({ clickIds: { gclid: id } }));
      expect(body).toContain(`"adIdentifiers":{"gclid":"${id}"}`);
    }
  });

  it('attack: Google says the key of the form again in its error', () => {
    const form = inputOf<CreateLeadFormInput>('createLeadForm');
    for (const key of [FORM_KEY, 'example-form-key-0001', 'with  two spaces\tand a tab']) {
      const input = { ...form, notify: { url: 'https://app.example.com/hook', key } };
      const body = jsonBody(built('createLeadForm', input)) as Json;
      const places = placesIn(body).filter((path) => String(at(body, path)).includes(key));
      expect(places.filter((path) => typeof at(body, path) === 'string')).toEqual([
        [
          ...['operations', 0, 'create', 'leadFormAsset', 'deliveryMethods', 0],
          ...['webhook', 'googleSecret'],
        ],
      ]);
      const quoting = `Invalid value at 'google_secret' (TYPE_STRING), "${key}"`;
      const cut = `${'x'.repeat(990)}${key}`;
      const errors: Json[] = [
        { message: quoting },
        { message: cut },
        { status: key },
        {
          details: [
            {
              '@type': 'type.googleapis.com/google.rpc.BadRequest',
              fieldViolations: [{ field: `secret ${key}`, description: quoting, reason: key }],
            },
          ],
        },
        {
          details: [
            {
              '@type': 'x.GoogleAdsFailure',
              errors: [{ errorCode: { assetError: key }, message: cut }],
            },
          ],
        },
      ];
      for (const error of errors) {
        for (const status of [400, 403, 500]) {
          const text = JSON.stringify(parsed('createLeadForm', input, { error }, status));
          expect(text).toContain('"ok":false');
          for (const part of [key, key.slice(0, 6), key.replace(/\s+/g, ' ')]) {
            expect(text).not.toContain(JSON.stringify(part).slice(1, -1));
          }
        }
      }
    }
  });

  it('attack: Google says the key of the form in another spelling, or a part of it', () => {
    const form = inputOf<CreateLeadFormInput>('createLeadForm');
    const html = (text: string): string =>
      text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
    for (const key of ['K3y/"with\\quotes<&>\u00e9', 'Ab3dEfgh1jKlmn0pqRst']) {
      const input = { ...form, notify: { url: 'https://app.example.com/hook', key } };
      const parts = Array.from({ length: key.length - 5 }, (_, i) => key.slice(i, i + 6));
      for (const echo of [
        encodeURIComponent(key),
        key.toUpperCase(),
        key.slice(0, 8),
        html(key),
        key.normalize('NFD'),
        key.replaceAll(/[^A-Za-z]/g, ''),
      ]) {
        const errors: Json[] = [
          { message: echo },
          { status: echo },
          {
            details: [
              {
                '@type': 'x.BadRequest',
                fieldViolations: [{ field: echo, description: echo, reason: echo }],
              },
            ],
          },
          {
            details: [
              {
                '@type': 'x.GoogleAdsFailure',
                errors: [
                  {
                    errorCode: { [echo]: echo },
                    message: echo,
                    location: { fieldPathElements: [{ fieldName: echo, index: 0 }] },
                  },
                ],
              },
            ],
          },
        ];
        for (const error of errors) {
          for (const status of [400, 403, 500]) {
            const answer = parsed('createLeadForm', input, { error }, status);
            const { code, field, message } = (answer as { error: WireError }).error;
            expect(message).toMatch(/^Google refused the lead form\. /);
            const said = `${code} ${field}`.toLowerCase();
            for (const part of parts) expect(said, echo).not.toContain(part.toLowerCase());
          }
        }
      }
    }
  });

  it('attack: an access token in any text of an error', () => {
    const token = 'ya29.invented-Token_0001';
    for (const text of [
      token,
      `Bearer ${token}`,
      `bearer:${token}`,
      `Authorization: Bearer opaque0001`,
      `{"access_token":"opaque0001"}`,
      `?access_token=opaque0001&x=1`,
      `ya29.\u0000invented-Token_0001`,
      `YA29.invented-Token_0001`,
      `1//invented-refresh-0001`,
      `${'x'.repeat(990)}${token}`,
    ]) {
      for (const error of [
        { message: text },
        { status: text },
        {
          details: [
            {
              '@type': 'x.BadRequest',
              fieldViolations: [{ field: text, description: text, reason: text }],
            },
          ],
        },
        {
          details: [
            {
              '@type': 'x.GoogleAdsFailure',
              errors: [
                {
                  errorCode: { [text]: text },
                  message: text,
                  location: { fieldPathElements: [{ fieldName: text }] },
                  details: { policyViolationDetails: { key: { policyName: text } } },
                },
              ],
            },
          ],
        },
      ]) {
        const got = JSON.stringify(parsed('getAccount', {}, { error }, 401));
        expect(got, text).not.toMatch(/invented|opaque0001/i);
      }
    }
  });
});

// ---------- 6. the notification ----------

describe('attacks: the notification', () => {
  const { leadHook } = wire;
  if (leadHook === null) throw new Error('the package has no leadHook');
  const KEY = 'example-form-key-0001';
  const verify = (body: Uint8Array, ...[secret]: unknown[]): boolean =>
    leadHook.verify({}, body, (secret ?? KEY) as string);

  it('attack: 1,000 generated bodies', () => {
    const random = randomFrom(SEED);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const quoted = JSON.stringify;
    let passed = 0;
    let routes = 0;
    for (let i = 0; i < 1_000; i += 1) {
      const keys = [
        ...['google_key', 'lead_id', 'form_id', 'google_key', 'lead_id', 'form_id'],
        ...['google_\\u006bey', 'Google_key', 'x', ''],
      ];
      const values = [
        ...[quoted(KEY), quoted(`${KEY} `), quoted(''), 'null', '5', '-1', '1e3', '0', '"666"'],
        ...['123456789012345678', '"Lead1"', '{"google_key":"example-form-key-0001"}', '[666]'],
        quoted(`"google_key":"${KEY}","form_id":1`),
      ];
      const members = Array.from(
        { length: Math.floor(random() * 12) },
        () => `"${pick(keys)}"${pick(['', ' '])}:${pick(['', '\n'])}${pick(values)}`,
      );
      let text = `{${members.join(',')}}`;
      if (random() < 0.1) text = text.slice(0, Math.floor(random() * text.length));
      if (random() < 0.05) text = `[${text}]`;

      // What a plain reader of JSON makes of it; the last of a doubled member counts.
      let right: Json = {};
      try {
        const value: unknown = JSON.parse(text);
        if (!Array.isArray(value)) right = value as Json;
      } catch {
        // No JSON: nothing may be found in it.
      }
      const got = verify(bytes(text));
      expect(got, text).toBe(right.google_key === KEY);
      passed += Number(got);
      const read = leadHook.read(bytes(text));
      const id = String(right.form_id).startsWith('12345678901234')
        ? '123456789012345678'
        : String(right.form_id);
      const isLead =
        typeof right.lead_id === 'string' &&
        right.lead_id !== '' &&
        /^[1-9]\d*$/.test(id) &&
        // `1e3` is a number, but not one that Google writes for a form.
        !/"form_id" ?:\n?1e3(?![\s\S]*"form_id")/.test(text) &&
        !Array.isArray(right.form_id);
      expect(read, text).toEqual(
        isLead ? [{ routeKind: 'form', routeId: id, leadIds: [right.lead_id] }] : null,
      );
      routes += Number(read !== null);
    }
    expect(passed).toBeGreaterThan(30);
    expect(routes).toBeGreaterThan(30);
  });

  it('attack: the key inside a visitor’s text, doubled, or in another encoding', () => {
    const f = leadHookFixtures().find(({ file }) => file === 'leadHook/answer.json');
    const right = new TextDecoder().decode(f?.body);
    expect(verify(bytes(right))).toBe(true);
    const without = right.replace(`"google_key":"${KEY}"`, '"google_key":"wrong"');
    for (const typed of [
      `","google_key":"${KEY}`,
      `\\","google_key":"${KEY}`,
      `"google_key":"${KEY}"`,
      '\u2028\n'.repeat(30_000),
      '\\"'.repeat(30_000),
    ]) {
      const value = JSON.parse(without) as { user_column_data: Json[] };
      (value.user_column_data[0] as Json).string_value = typed;
      expect(verify(bytes(value))).toBe(false);
      expect(leadHook.read(bytes(value))).toEqual(f?.leads);
    }
    const doubled = right.replace('{', '{"google_key":"wrong",');
    expect(verify(bytes(doubled))).toBe(true);
    expect(verify(bytes(right.replace(/\}$/, ',"google_key":"wrong"}')))).toBe(false);

    const spelled = right.replace(KEY, KEY.replace('e', '\\u0065'));
    expect(verify(bytes(spelled))).toBe(true);
    expect(verify(new Uint8Array(Buffer.from(right, 'utf16le')))).toBe(false);
    expect(leadHook.read(new Uint8Array(Buffer.from(right, 'utf16le')))).toBeNull();
    expect(verify(bytes(`\ufeff${right}`))).toBe(true);
    expect(leadHook.read(bytes(`\ufeff${right}`))).toEqual(f?.leads);
  });

  it('attack: a secret that is no text, or a body that is no bytes', () => {
    const body = bytes({ google_key: KEY, lead_id: 'L', form_id: 1 });
    for (const secret of ['', undefined, null, 5, [KEY], { toString: () => KEY }]) {
      expect(leadHook.verify({}, body, secret as string)).toBe(false);
    }
    for (const no of [undefined, null, '{}', [], new ArrayBuffer(4), {}]) {
      expect(verify(no as Uint8Array)).toBe(false);
      expect(leadHook.read(no as Uint8Array)).toBeNull();
    }
    expect(verify(bytes('{"__proto__":{"google_key":"example-form-key-0001"}}'))).toBe(false);
    expect(verify(bytes('{}'), 'undefined')).toBe(false);
  });
});

// ---------- 7. determinism ----------

/** Freezes all but bytes, which cannot be frozen. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !ArrayBuffer.isView(value)) {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}

describe('attacks: determinism', () => {
  /** Every request and every answer of the fixtures, in a mixed order. */
  function everything(order: () => number): Map<string, string> {
    const jobs = NAMES.flatMap((name) => all(name).map((f) => ({ name, f })))
      .map((job) => ({ ...job, rank: order() }))
      .sort((a, b) => a.rank - b.rank);
    return new Map(
      jobs.map(({ name, f }) => {
        const operation = operationOf(name);
        const got =
          f.kind === 'build'
            ? operation.build(f.context, f.input)
            : operation.parse(f.context, f.input, responseOf(f));
        return [f.file, JSON.stringify(got)];
      }),
    );
  }

  it('attack: the same bytes in another order, from frozen inputs, without clock, chance and network', () => {
    for (const f of NAMES.flatMap(all)) frozen([f.context, f.input]);
    const first = everything(() => 0);
    const no = (what: string) => () => {
      throw new Error(`the package used ${what}`);
    };
    const RealDate = Date;
    class StoppedDate extends RealDate {
      constructor(...args: [number]) {
        super(...args);
        if (args.length === 0) no('the clock')();
      }
      static override now = no('the clock');
    }
    vi.stubGlobal('Date', StoppedDate);
    for (const name of ['fetch', 'WebSocket', 'setTimeout', 'setInterval', 'queueMicrotask']) {
      vi.stubGlobal(name, no(name));
    }
    vi.stubGlobal('performance', { now: no('the clock') });
    vi.stubGlobal('crypto', { getRandomValues: no('chance'), randomUUID: no('chance') });
    const chance = vi.spyOn(Math, 'random').mockImplementation(no('chance'));
    let second: Map<string, string>;
    try {
      second = everything(randomFrom(SEED));
    } finally {
      chance.mockRestore();
      vi.unstubAllGlobals();
    }
    expect(second.size).toBeGreaterThan(200);
    expect(second.size).toBe(first.size);
    for (const [file, text] of first) expect(second.get(file), file).toBe(text);
  });

  it('attack: whoever changes an answer changes the answers after it', () => {
    const texts = { campaignId: '111~777~S', texts: ['a', ''] };
    const refused = { campaignId: '111~777~S', texts: [''] };
    const results: SendResultsInput = { conversionId: '888', results: [RESULT, RESULT] };
    const blamed = {
      error: {
        details: [{ '@type': 'x.BadRequest', fieldViolations: [{ field: 'events[0]' }] }],
      },
    };
    const calls = [
      () => parsed('addNegativeKeywords', texts, {}),
      () => parsed('addNegativeKeywords', refused, {}),
      () => parsed('sendResults', results, blamed, 400),
      () => parsed('setAccountCap', { moreMinor: 1, spentMinor: 0 }, {}),
      () => parsed('listLeadForms', { cursor: null }, {}),
    ];
    for (const call of calls) {
      const before = JSON.stringify(call());
      for (const error of errorsIn(call())) {
        error.message = 'changed';
        error.retryAfterMs = 1;
        error.outcome = 'unknown';
      }
      expect(JSON.stringify(call())).toBe(before);
    }
    const request = built('getAccount', {});
    (request.secrets as string[]).push('developerToken');
    (request.headers as Json).Authorization = 'changed';
    expect(built('getAccount', {}).secrets).toEqual(['oauthAccessToken']);
    expect(built('getAccount', {}).headers.Authorization).toContain('{{secret:oauthAccessToken}}');
  });

  it('attack: a campaign has only what its own input says, after others were built', () => {
    const input = inputOf<CreateCampaignInput>('createCampaign');
    const bare = {
      ...input,
      negativeKeywords: [],
      targeting: { ...input.targeting, excludedPlaces: [], ageMin: null, ageMax: null },
    };
    const before = built('createCampaign', bare).body;
    const random = randomFrom(SEED);
    for (let i = 0; i < 100; i += 1) {
      const texts = Array.from({ length: 5 }, () => `word ${Math.floor(random() * 1e6)}`);
      built('createCampaign', { ...input, negativeKeywords: texts });
    }
    expect(built('createCampaign', bare).body).toBe(before);
  });
});

// The work is counted (`tools/test/work.ts`), not timed: beside other work on the machine 200 ms say
// nothing of the reader. Today a reading takes 2 to 80 ms on an idle machine.
describe('attacks: answers', () => {
  const counter = new WorkCounter();
  let counted: Package;
  beforeAll(async () => {
    counter.start();
    vi.resetModules();
    counted = await import('../src/index.ts');
  });
  afterAll(() => counter.stop());

  type Attack = [name: string, input: unknown, status: number, body: string];
  function attacks(): Attack[] {
    const MIB = 1_048_576;
    const list = (one: string, size = MIB): string =>
      `[${Array(Math.floor(size / (one.length + 1)))
        .fill(one)
        .join(',')}]`;
    const failure = (one: string): string =>
      `{"code":3,"details":[{"@type":"x.GoogleAdsFailure","errors":${list(one)}}]}`;
    const placed = '{"location":{"fieldPathElements":[{"index":0}]}}';
    const keywords = {
      campaignId: '1~2~S',
      adGroupId: '5',
      keywords: Array(100).fill({ text: 'a', match: 'exact' }),
    };
    // Google gives at most 10,000 rows on a page.
    const lead = (_: unknown, i: number): string => {
      const time = new Date(Date.UTC(2026, 9, 25) + i * 501_000).toISOString();
      return `{"leadFormSubmissionData":{"resourceName":"customers/1234567890/leadFormSubmissionData/${i}","id":"${i}","asset":"customers/1234567890/assets/5","submissionDateTime":"${time.slice(0, 19).replace('T', ' ')}"}}`;
    };
    const leads = Array.from({ length: 10_000 }, lead).join(',');
    const day = JSON.stringify(
      (fixture('readFigures', 'answer-ad.json').body as { results: Json[] }).results[0],
    );
    return [
      [
        'sendResults',
        inputOf('sendResults'),
        400,
        `{"error":{"details":[{"@type":"x.BadRequest","fieldViolations":${list('{}')}}]}}`,
      ],
      ['createKeywords', keywords, 200, `{"partialFailureError":${failure('{}')}}`],
      ['createKeywords', keywords, 200, `{"partialFailureError":${failure(placed)}}`],
      [
        'googleAds.linkCampaignAssets',
        { campaignId: '1~2~P', leadFormId: '5', phone: null },
        400,
        `{"error":${failure('{}')}}`,
      ],
      ['getAccount', {}, 400, JSON.stringify({ error: { message: 'Bearer '.repeat(150_000) } })],
      [
        'listLeads',
        { formId: null, from: '2026-12-01T00:00:00Z', cursor: null },
        200,
        `{"fieldMask":"customer.id","results":[${leads}]}`,
      ],
      [
        'readFigures',
        fixture('readFigures', 'answer-ad.json').input,
        200,
        `{"fieldMask":"customer.id,metrics.costMicros","results":[${Array(10_000).fill(day).join(',')}]}`,
      ],
    ];
  }

  // What each took when this was written, in millions. Twice as much is red, which is well within the
  // 200 ms that were the limit before.
  const NAME = 'attack: a huge answer holds the server up';
  it.each<[title: string, index: number, today: Room]>([
    [NAME, 0, { code: 131.5, matching: 0.0004, builtIn: 0.7, memory: 53.7 }],
    [
      `${NAME}: errors without a place`,
      1,
      { code: 128.3, matching: 0.00185, builtIn: 1.41, memory: 54 },
    ],
    [
      `${NAME}: errors of one keyword`,
      2,
      { code: 194.3, matching: 0.99, builtIn: 1.44, memory: 43.1 },
    ],
    [
      `${NAME}: errors of a link`,
      3,
      { code: 289.1, matching: 0.00019, builtIn: 0.7, memory: 37.2 },
    ],
    [`${NAME}: a long message`, 4, { code: 0.0096, matching: 0.108, builtIn: 0.083, memory: 2.31 }],
    [`${NAME}: 10,000 leads`, 5, { code: 110.5, matching: 0.64, builtIn: 1.19, memory: 43.7 }],
    [
      `${NAME}: 10,000 days of figures`,
      6,
      { code: 176.1, matching: 1.27, builtIn: 1.24, memory: 26.4 },
    ],
  ])('%s', { timeout: 30_000 }, (_, index, today) => {
    const [name, input, status, body] = attacks()[index] as Attack;
    const response = answered(body, status);
    const { result, ...work } = counter.countLarge(
      () => operationOf(name, counted).parse(CONTEXT, input, response),
      () => operationOf(name).parse(CONTEXT, input, response),
      100_000_000,
    );
    expect(overTwice(work, today)).toEqual({});
    // An answer that is not read at all would be little work too.
    if (status === 200) expect(result.ok).toBe(true);
  });
});
