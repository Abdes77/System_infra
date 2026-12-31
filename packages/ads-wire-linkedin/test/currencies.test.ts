// @vitest-environment node
// Q41.1586 and Q41.1508: no request with money, and no answer with money, is written or read with a
// number of digits that is not the currency's. What has no money never looks: a pause goes out
// whatever the context says.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { linkedinAds, wire } from '../src/index.ts';
import type { WireContext, WireOperation, WireRequest } from '../src/wire.ts';
import {
  answerFixture,
  BASE_CONTEXT,
  buildFixture,
  fixtureFile,
  fixtureFiles,
  fixtureFolders,
} from './fixtures.ts';

type Operation = WireOperation<unknown, unknown>;
type Json = Record<string, unknown>;

/** Every operation there is, as the code has it: no list by hand. */
const ALL = Object.fromEntries([
  ...Object.entries(wire.operations),
  ...Object.entries(wire.manager ?? {}).map(([name, operation]) => [`manager.${name}`, operation]),
  ...Object.entries(linkedinAds),
]) as Record<string, Operation>;

/** The request holds amounts. */
const WRITES = ['createAdGroup', 'setBudget', 'setBid', 'setGroupTotal', 'sendResults'];
/** The answer holds amounts. */
const READS = ['listObjects', 'getObject', 'findByMarker', 'readFigures'];
const MONEY = [...WRITES, ...READS];
/** Neither holds one. LinkedIn's accounts name a currency and no amount, and a campaign no budget. */
const NO_MONEY = [
  ...['listAccounts', 'getAccount', 'listIdentities', 'findTargets', 'createCampaign', 'createAd'],
  ...['setStatus', 'setEndDay', 'startImageUpload', 'uploadImage', 'listLeadForms'],
  ...['createLeadForm', 'listLeads', 'listConversions', 'createConversion'],
  ...['createAccount', 'findAccounts', 'requestIdentity', 'identityState', 'closeAccount'].map(
    (name) => `manager.${name}`,
  ),
  ...['readState', 'setRun', 'deleteDraft', 'imageState', 'tieConversion', 'pageNames'],
];

// ---------- the pairs ----------

type Pair = readonly [currency: unknown, digits: unknown];
const RIGHT: readonly (readonly [string, number])[] = [
  ...([
    ['USD', 2],
    ['JPY', 0],
    ['KWD', 3],
    ['HUF', 0],
    ['IQD', 0],
  ] as const),
  // One more of each number of digits; two of the four, which are the only ones.
  ...([
    ['EUR', 2],
    ['KRW', 0],
    ['BHD', 3],
    ['CLF', 4],
    ['UYW', 4],
  ] as const),
];
const NUMBERS: readonly unknown[] = Array.from({ length: 11 }, (_, digits) => digits);
const NO_NUMBERS = [
  undefined,
  null,
  0.5,
  1.5,
  2.5,
  -1,
  -2,
  Number.NaN,
  Infinity,
  '0',
  '2',
  '',
  [2],
];
const NO_CURRENCIES = [
  ...['XYZ', 'XXX', 'XTS', 'usd', 'Usd', 'jpy', ' USD', 'USD ', 'USD\n', 'USDT', 'US', 'USD JPY'],
  ...['', ' ', 'constructor', '__proto__', undefined, null, 840, ['USD']],
];
const WRONG: readonly Pair[] = [
  ...RIGHT.flatMap(([currency, digits]) =>
    [...NUMBERS, ...NO_NUMBERS].filter((n) => n !== digits).map((n): Pair => [currency, n]),
  ),
  ...NO_CURRENCIES.flatMap((currency) =>
    [...NUMBERS, ...NO_NUMBERS].map((n): Pair => [currency, n]),
  ),
];
const contextOf = ([currency, currencyDigits]: Pair) =>
  ({ ...BASE_CONTEXT, currency, currencyDigits }) as WireContext;
const said = (pair: Pair) => pair.map((x) => JSON.stringify(x) ?? String(x)).join(' with ');

// ---------- one request, and one answer, with money for each ----------

const inputOf = (name: string, file: string) =>
  buildFixture<Json>(fixtureFile(name, file)).input as Json;

/** The inputs of an operation that writes money, with the currency of the context in them. */
function inputsFor(name: string, { currency }: WireContext): unknown[] {
  switch (name) {
    case 'createAdGroup': {
      const input = inputOf(name, 'build-leads');
      const cost = { strategy: 'target_cost', targetMinor: 1_234_567, maxClickMinor: null };
      return [input, { ...input, bid: cost }];
    }
    case 'setBid': {
      const input = inputOf(name, 'build');
      const bare = { targetMinor: null, maxClickMinor: null };
      return [
        input,
        // Without a price LinkedIn gets an amount too, of 0.
        { ...input, bid: { ...bare, strategy: 'max_clicks' } },
        { ...input, bid: { ...bare, strategy: 'target_cost', targetMinor: 1 } },
      ];
    }
    case 'sendResults': {
      const input = inputOf(name, 'build');
      // Without a currency of its own a result has no value to send, so that is no case.
      const own = { currency: currency ?? 'USD' };
      const results = (input.results as Json[]).map((result) => ({ ...result, ...own }));
      return [{ ...input, results }];
    }
    default:
      return [inputOf(name, 'build')];
  }
}

interface Reading {
  input: Json;
  /** An answer with the amount at every place of the money. */
  body(amount: string, currency: unknown): Json;
  /** The amounts in what was read. */
  amounts(value: unknown): unknown[];
}
const ID = '140000001';
const objects = (kind: 'campaign' | 'ad_group', list: boolean, more: Json): Reading => {
  const one = (amount: string, currencyCode: unknown) => ({
    id: Number(ID),
    name: 'A [ab12]',
    status: 'ACTIVE',
    dailyBudget: { amount, currencyCode },
    totalBudget: { amount, currencyCode },
  });
  return {
    input: { kind, ...more },
    body: (amount, currency) =>
      list ? { elements: [one(amount, currency)] } : one(amount, currency),
    amounts: (value) =>
      (list ? (value as { items: unknown[] }).items : [value]).flatMap((object) => {
        const { dailyMinor, lifetimeMinor } = object as Json;
        return [dailyMinor, lifetimeMinor];
      }),
  };
};
const KINDS = ['campaign', 'ad_group'] as const;
const PAGE = { parentId: null, cursor: null };
const day = { year: 2026, month: 12, day: 2 };
const URNS = {
  account: `urn:li:sponsoredAccount:${BASE_CONTEXT.accountId}`,
  campaign: `urn:li:sponsoredCampaignGroup:${ID}`,
  ad_group: `urn:li:sponsoredCampaign:${ID}`,
  ad: `urn:li:sponsoredCreative:${ID}`,
};
const READINGS: Readonly<Record<string, Reading[]>> = {
  listObjects: KINDS.map((kind) => objects(kind, true, PAGE)),
  findByMarker: KINDS.map((kind) => objects(kind, true, { ...PAGE, marker: 'ab12' })),
  getObject: KINDS.map((kind) => objects(kind, false, { id: ID, parentId: null })),
  // An ad has figures too.
  readFigures: Object.entries(URNS).map(([level, urn]) => ({
    input: { cursor: null, level, from: '2026-12-02', to: '2026-12-02' },
    body: (amount) => ({
      elements: [
        {
          pivotValues: [urn],
          dateRange: { start: day, end: day },
          costInLocalCurrency: amount,
          conversionValueInLocalCurrency: amount,
        },
      ],
    }),
    amounts: (value) =>
      (value as { items: Json[] }).items.flatMap((row) => [row.spendMinor, row.valueMinor]),
  })),
};
const answer = (body: Json) => ({
  status: 200,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});

/** The amounts of a request, wherever they stand in it: `12.50 USD`. */
function sentIn({ body }: WireRequest): string[] {
  const sent: string[] = [];
  JSON.parse(String(body), (_, x: Json) => {
    if (typeof x === 'object' && x !== null && 'amount' in x) {
      sent.push(`${x.amount} ${x.currencyCode}`);
    }
    return x;
  });
  return sent;
}

/** `TypeError`, another exception by its name, or `sent`. */
function refusalOf(build: () => WireRequest): string {
  try {
    build();
    return 'sent';
  } catch (error) {
    return error instanceof TypeError ? 'TypeError' : String(error);
  }
}

/** Every pair of `pairs` that the operation does not refuse, in either direction. */
function missed(name: string, operation: Operation, pairs: readonly Pair[] = WRONG): string[] {
  const found: string[] = [];
  for (const pair of pairs) {
    const ctx = contextOf(pair);
    const readings = READINGS[name] ?? [];
    for (const input of READS.includes(name)
      ? readings.map((reading) => reading.input)
      : inputsFor(name, ctx)) {
      const refusal = refusalOf(() => operation.build(ctx, input));
      if (refusal !== 'TypeError') found.push(`${name}, ${said(pair)}: ${refusal}`);
    }
    for (const { input, body } of readings) {
      for (const shown of [body('12', pair[0]), body('12', 'USD')]) {
        const read = operation.parse(ctx, input, answer(shown));
        const { class: kind, code } = read.ok ? { class: '', code: '' } : read.error;
        if (kind !== 'unknown' || code !== 'unreadable') {
          found.push(`${name}, ${said(pair)}: read ${JSON.stringify(read)}`);
        }
      }
    }
  }
  return found;
}

// ---------- the cases ----------

it('every operation and every extra is named, as one with money or as one without', () => {
  expect([...MONEY, ...NO_MONEY].sort()).toEqual(Object.keys(ALL).sort());
  // The fixtures have a folder for each, so an operation nobody put into the wire is seen too.
  expect([...MONEY, ...NO_MONEY].sort()).toEqual(fixtureFolders());
});

describe('with the digits of the currency', () => {
  it.each(RIGHT)('%s with %i: every amount leaves as it is', (currency, digits) => {
    const text = (minor: number) => {
      const units = 10 ** digits;
      const part = digits === 0 ? '' : `.${String(minor % units).padStart(digits, '0')}`;
      return `${Math.floor(minor / units)}${part} ${currency}`;
    };
    const ctx = contextOf([currency, digits]);
    const sent = (name: string) =>
      inputsFor(name, ctx).map((input) => sentIn((ALL[name] as Operation).build(ctx, input)));
    expect(Object.fromEntries(WRITES.map((name) => [name, sent(name)]))).toEqual({
      createAdGroup: [
        [text(1800), text(450)],
        [text(1800), text(1_234_567)],
      ],
      setBudget: [[text(3000)]],
      setBid: [[text(450)], [text(0)], [text(1)]],
      setGroupTotal: [
        [text((inputOf('setGroupTotal', 'build') as { totalMinor: number }).totalMinor)],
      ],
      sendResults: [[text(5000)]],
    });
  });

  it.each(RIGHT)('%s with %i: every amount is read as it is', (currency, digits) => {
    const ctx = contextOf([currency, digits]);
    const fraction = '3456'.slice(0, digits);
    const minor = Number(`12${fraction}`);
    for (const name of READS) {
      const operation = ALL[name] as Operation;
      for (const { input, body, amounts } of READINGS[name] ?? []) {
        expect(operation.build(ctx, input).method, name).toBe('GET');
        const shown = body(digits === 0 ? '12' : `12.${fraction}`, currency);
        const read = operation.parse(ctx, input, answer(shown));
        expect(read.ok && amounts(read.value), name).toEqual([minor, minor]);
      }
    }
  });
});

describe('with other digits, or a currency nobody knows', () => {
  it.each(MONEY)('%s is refused before it is sent, and gives no number', (name) => {
    expect(missed(name, ALL[name] as Operation)).toEqual([]);
  });

  it.each(MONEY)('%s without its check would be found', (name) => {
    const real = ALL[name] as Operation;
    // The amounts of a context nobody looked at, as the wire made them before.
    const passed = { ...BASE_CONTEXT };
    const unseen = (direction: 'build' | 'parse'): Operation => ({
      ...real,
      ...(direction === 'build'
        ? { build: (_, input) => real.build(passed, input) }
        : { parse: (_, input, response) => real.parse(passed, input, response) }),
    });
    const pairs: Pair[] = [
      ['USD', 0],
      ['XYZ', 2],
      ['XYZ', undefined],
    ];
    const inputs = (READINGS[name] ?? inputsFor(name, BASE_CONTEXT)).length;
    expect(missed(name, unseen('build'), pairs)).toHaveLength(pairs.length * inputs);
    const read = READS.includes(name) ? pairs.length * inputs * 2 : 0;
    expect(missed(name, unseen('parse'), pairs)).toHaveLength(read);
  });

  it('a value of a result is not left out in silence for a currency in small letters', () => {
    const input = inputOf('sendResults', 'build');
    for (const pair of [
      ['usd', 2],
      ['', 2],
      ['EUR', 0],
    ] as Pair[]) {
      const { build, parse } = ALL.sendResults as Operation;
      expect(
        refusalOf(() => build(contextOf(pair), input)),
        said(pair),
      ).toBe('TypeError');
      const read = parse(contextOf(pair), input, { ...answer({}), status: 201 });
      expect(read).toMatchObject({ ok: false, error: { class: 'unknown', outcome: 'unknown' } });
    }
  });

  it('an answer without a row is no "nothing spent"', () => {
    const operation = ALL.readFigures as Operation;
    const input = READINGS.readFigures?.[0]?.input;
    const read = (pair: Pair) => operation.parse(contextOf(pair), input, answer({ elements: [] }));
    expect(read(['USD', 2])).toMatchObject({ ok: true });
    expect(read(['USD', 0])).toMatchObject({ ok: false, error: { class: 'unknown' } });
  });

  it("LinkedIn's own refusal keeps its class", () => {
    const denied = { status: 401, headers: {}, body: new Uint8Array() };
    for (const name of READS) {
      const input = READINGS[name]?.[0]?.input;
      const read = ALL[name]?.parse(contextOf(['USD', 0]), input, denied);
      expect(read).toMatchObject({ ok: false, error: { class: 'auth' } });
    }
  });
});

describe('what has no money', () => {
  /** A context that throws when somebody asks for its currency or digits. */
  const blind = (ctx: WireContext): WireContext => {
    const { currency: _, currencyDigits: __, ...rest } = ctx;
    const asked = {
      get: () => {
        throw new Error('The currency or its digits were asked for');
      },
    };
    return Object.defineProperties(rest, { currency: asked, currencyDigits: asked }) as WireContext;
  };
  /** Of an operation with money, what has none: an ad has no budget, a result may have no value. */
  const bare = (name: string, input: unknown): boolean => {
    if (NO_MONEY.includes(name)) return true;
    const { kind, results = [] } = input as { kind?: string; results?: Json[] };
    return name === 'sendResults' ? results.every((r) => r.valueMinor === null) : kind === 'ad';
  };
  /** Changing an ad group's bid or budget cannot be of an ad, so these have no such case. */
  const NAMES = [...NO_MONEY, 'listObjects', 'getObject', 'findByMarker', 'sendResults'];

  it.each(NAMES)('%s never looks at the currency or its digits', (name) => {
    const operation = ALL[name] as Operation;
    let builds = 0;
    let answers = 0;
    for (const file of fixtureFiles(name)) {
      if (file.name.startsWith('build')) {
        const { ctx, input, request } = buildFixture(file);
        if (!bare(name, input)) continue;
        const { body, ...rest } = operation.build(blind(ctx), input);
        const { body: wanted, ...others } = request;
        expect(rest, file.name).toEqual(others);
        if (typeof wanted === 'string') {
          expect(JSON.parse(String(body)), file.name).toEqual(JSON.parse(wanted));
        } else expect(body, file.name).toEqual(wanted);
        builds += 1;
      } else {
        const { ctx, input, response, expected } = answerFixture(file);
        if (!bare(name, input)) continue;
        expect(operation.parse(blind(ctx), input, response), file.name).toEqual(expected);
        answers += 1;
      }
    }
    expect([builds > 0, answers > 0]).toEqual([true, true]);
  });

  it('every pause, every stop and every reading of a state goes out with any pair', () => {
    const { setStatus, getObject } = wire.operations;
    const { deleteDraft, readState } = linkedinAds;
    for (const pair of WRONG) {
      const ctx = contextOf(pair);
      for (const kind of ['campaign', 'ad_group', 'ad'] as const) {
        for (const status of ['paused', 'removed'] as const) {
          const change = { kind, id: ID, parentId: null, status };
          expect(setStatus.build(ctx, change)).toEqual(setStatus.build(BASE_CONTEXT, change));
        }
        const one = { kind, id: ID };
        expect(deleteDraft.build(ctx, one)).toEqual(deleteDraft.build(BASE_CONTEXT, one));
        if (kind === 'ad') {
          const ad = { kind, id: ID, parentId: null };
          expect(getObject.build(ctx, ad)).toEqual(getObject.build(BASE_CONTEXT, ad));
        } else {
          const state = { kind, id: ID };
          expect(readState.build(ctx, state)).toEqual(readState.build(BASE_CONTEXT, state));
        }
      }
    }
  });

  it('a pause is answered and read back with any pair, by the state or as an ad', () => {
    const { setStatus, getObject } = wire.operations;
    const { readState } = linkedinAds;
    const paused = answer({ id: Number(ID), status: 'PAUSED' });
    const ad = answer({ id: URNS.ad, intendedStatus: 'PAUSED' });
    for (const pair of WRONG) {
      const ctx = contextOf(pair);
      for (const kind of ['campaign', 'ad_group'] as const) {
        const one = { kind, id: ID, parentId: null };
        const done = setStatus.parse(ctx, { ...one, status: 'paused' }, { ...paused, status: 204 });
        expect(done).toEqual({ ok: true, value: { id: ID } });
        const word = { id: ID, word: 'PAUSED', startAt: null, endAt: null };
        expect(readState.parse(ctx, { kind, id: ID }, paused)).toEqual({ ok: true, value: word });
        // The core's own way to read back holds budgets, so it says nothing here.
        expect(getObject.parse(ctx, one, paused)).toMatchObject({ ok: false });
      }
      const read = getObject.parse(ctx, { kind: 'ad', id: ID, parentId: null }, ad);
      expect(read).toMatchObject({ ok: true, value: { id: ID, status: 'paused' } });
    }
  });

  it('an amount LinkedIn adds to an ad or an account is not read, nor a value without a currency sent', () => {
    const { listObjects, getObject, findByMarker, listAccounts, getAccount } = wire.operations;
    const budgets = {
      dailyBudget: { amount: '12.50', currencyCode: 'USD' },
      totalBudget: { amount: '12.50', currencyCode: 'USD' },
    };
    const ad = { id: URNS.ad, name: 'A [ab12]', intendedStatus: 'ACTIVE', ...budgets };
    const { accountId } = BASE_CONTEXT;
    const account = { id: Number(accountId), name: 'A', currency: 'USD', ...budgets };
    const kind = 'ad' as const;
    const none = { ...inputOf('sendResults', 'build') };
    none.results = (none.results as Json[]).map((result) => ({ ...result, currency: null }));
    const ctx = blind(BASE_CONTEXT);
    const marked = { ...PAGE, kind, marker: 'ab12' };
    const ads = [
      listObjects.parse(ctx, { ...PAGE, kind }, answer({ elements: [ad] })),
      findByMarker.parse(ctx, marked, answer({ elements: [ad] })),
    ].flatMap((read) => (read.ok ? read.value.items : []));
    const one = getObject.parse(ctx, { kind, id: ID, parentId: null }, answer(ad));
    const seen = [...ads, one.ok ? one.value : null];
    expect(seen.map((x) => [x?.dailyMinor, x?.lifetimeMinor])).toEqual(Array(3).fill([null, null]));
    const listed = listAccounts.parse(ctx, { cursor: null }, answer({ elements: [account] }));
    expect(listed.ok && listed.value.items.map(({ cap }) => cap)).toEqual([null]);
    expect(getAccount.parse(ctx, {}, answer(account))).toMatchObject({ value: { cap: null } });
    expect(sentIn((ALL.sendResults as Operation).build(ctx, none))).toEqual([]);
  });

  it('an account in a currency nobody knows does not hide the others', () => {
    const account = (id: number, currency: string) => ({
      ...{ id, currency, name: `Example ${id} [ab12]`, status: 'ACTIVE' },
    });
    const listed = answer({ elements: [account(1, 'USD'), account(2, 'XYZ'), account(3, 'JPY')] });
    const seen = [
      ['1', 'USD', null],
      ['2', 'XYZ', null],
      ['3', 'JPY', null],
    ];
    for (const pair of [
      ['USD', 2],
      ['XYZ', 2],
      ['', 0],
    ] as Pair[]) {
      const ctx = contextOf(pair);
      const lists = [
        wire.operations.listAccounts.parse(ctx, { cursor: null }, listed),
        wire.manager?.findAccounts.parse(ctx, { cursor: null, marker: null }, listed),
        wire.manager?.findAccounts.parse(ctx, { cursor: null, marker: 'ab12' }, listed),
      ];
      for (const read of lists) {
        const items = read?.ok ? read.value.items : [];
        // No cap: an account of LinkedIn's brings no amount. One that did would need the check.
        expect(items.map((x) => [x.accountId, x.currency, x.cap])).toEqual(seen);
      }
    }
  });
});

it('only one file of the wire takes the digits out of the context', () => {
  const src = new URL('../src/', import.meta.url);
  const files = readdirSync(src).filter((file) => file.endsWith('.ts'));
  const asking = files.filter((file) =>
    readFileSync(new URL(file, src), 'utf8').includes('currencyDigits'),
  );
  // `wire.ts` is the contract.
  expect(asking.sort()).toEqual(['currencies.ts', 'wire.ts']);
});
