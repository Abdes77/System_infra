// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { writeCursor } from '../../../../../ads-wire-google/src/cursor.ts';
import { wire as google, googleAds } from '../../../../../ads-wire-google/src/index.ts';
import { wire as linkedin, linkedinAds } from '../../../../../ads-wire-linkedin/src/index.ts';
import { wire as meta } from '../../../../../ads-wire-meta/src/index.ts';
import {
  wire as microsoft,
  microsoftCall,
  microsoftTargeting,
} from '../../../../../ads-wire-microsoft/src/index.ts';
import { wire as tiktok } from '../../../../../ads-wire-tiktok/src/index.ts';
import type { CountrySpend, DaySpend } from '../../../../src/advertising/platforms/by-country.ts';
import type { BuiltAdsPlatform } from '../../../../src/advertising/transport/platforms.ts';
import type {
  WireContext,
  WireResponse,
} from '../../../../src/advertising/transport/wire-types.ts';
import { FIXTURE_SOURCES, type RecordedFixture, readFixtures } from './fixtures.ts';
import type { AnyOperation } from './kit.ts';
import {
  CURRENCY_MARK,
  type CurrencyProbe,
  countryProblems,
  currencyProblems,
  sendsAmount,
} from './money-checks.ts';
import { toyMoney, toyMoneyProbe } from './toy/money.ts';

describe('currencyProblems', () => {
  const problems = (operations: ReadonlyMap<string, AnyOperation>) =>
    currencyProblems(operations, toyMoneyProbe);

  it('finds nothing at a wire that holds the digits of every currency', () => {
    expect(problems(toyMoney.good)).toEqual([]);
  });

  it('finds a wire with no check, sending and reading, unknown codes too', () => {
    const found = problems(toyMoney.noCheck);
    expect(found).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /^createAdGroup builds with wrong digits: .* more with 0\/1\/2\/3\/4/,
        ),
        expect.stringMatching(/^createAdGroup builds an unknown currency: XXX, ABC, usd, '', con/),
        expect.stringMatching(/^getObject reads an amount with wrong digits: /),
        expect.stringMatching(/^getObject reads an amount of an unknown currency: XXX, /),
      ]),
    );
    expect(found).toHaveLength(4);
  });

  it('finds a table with 2 digits for HUF', () => {
    expect(problems(toyMoney.hufTwoDigits)).toEqual([
      'createAdGroup builds with wrong digits: HUF with 2 digits (1 pair)',
      'getObject reads an amount with wrong digits: HUF with 2 digits (1 pair)',
    ]);
  });

  it('finds a wire that checks when it sends alone', () => {
    expect(problems(toyMoney.checksSendingAlone)).toEqual([
      expect.stringMatching(/^getObject reads an amount with wrong digits: /),
      expect.stringMatching(/^getObject reads an amount of an unknown currency: /),
    ]);
  });

  it('finds a wire that refuses every pair', () => {
    expect(problems(toyMoney.refusesAll)).toEqual([
      'createAdGroup refuses a currency every wire takes: EUR, JPY, USD with 0/2 digits (3 pairs)',
    ]);
  });

  it('finds a send the wire takes whose amount it does not read', () => {
    const blind = new Map(toyMoney.good);
    const read = blind.get('getObject') as AnyOperation;
    blind.set('getObject', {
      ...read,
      parse: (ctx, input, response) =>
        ctx.currency === 'SEK'
          ? { ok: true, value: { dailyMinor: null } }
          : read.parse(ctx, input, response),
    });
    expect(problems(blind)).toEqual([
      'getObject reads no amount of a currency the wire sends: SEK with 2 digits (1 pair)',
    ]);
  });

  /** The good toy, its read blind for SEK, beside a second send that refuses SEK. */
  function narrowSend(input: object) {
    const narrow = new Map(toyMoney.good);
    const send = narrow.get('createAdGroup') as AnyOperation;
    narrow.set('narrowSend', {
      ...send,
      build: (ctx, given) => {
        if (ctx.currency === 'SEK') throw new TypeError('not taken here');
        return send.build(ctx, given);
      },
    });
    const [first] = toyMoneyProbe.sends as [CurrencyProbe['sends'][number]];
    const second = {
      ...first,
      operation: 'narrowSend',
      input: { ...(first.input as object), ...input },
    };
    return { narrow, sends: [first, second] };
  }

  it('finds a send that refuses what another one takes', () => {
    const { narrow, sends } = narrowSend({});
    expect(currencyProblems(narrow, { ...toyMoneyProbe, sends })).toEqual([
      'narrowSend refuses a currency another send takes: SEK with 2 digits (1 pair)',
    ]);
  });

  it('lets an amount with a currency of its own differ, and still wants the budget read', () => {
    const { narrow, sends } = narrowSend({ currency: CURRENCY_MARK });
    expect(currencyProblems(narrow, { ...toyMoneyProbe, sends })).toEqual([]);
    // The other way round: only the value of a result takes SEK, and nothing is read of it.
    const read = narrow.get('getObject') as AnyOperation;
    const blind: AnyOperation = {
      ...read,
      parse: (ctx, input, response) =>
        ctx.currency === 'SEK'
          ? { ok: true, value: { dailyMinor: null } }
          : read.parse(ctx, input, response),
    };
    narrow.set('getObject', blind);
    expect(currencyProblems(narrow, { ...toyMoneyProbe, sends })).toEqual([
      'getObject reads no amount of a currency the wire sends: SEK with 2 digits (1 pair)',
    ]);
    const [budget, value] = sends as [(typeof sends)[number], (typeof sends)[number]];
    const swapped = [
      { ...budget, operation: 'narrowSend' },
      { ...value, operation: 'createAdGroup' },
    ];
    expect(currencyProblems(narrow, { ...toyMoneyProbe, sends: swapped })).toEqual([]);
    // A probe that sends nothing but such a value is held to it.
    const alone = [{ ...value, operation: 'createAdGroup' }];
    expect(currencyProblems(narrow, { ...toyMoneyProbe, sends: alone })).toEqual([
      'getObject reads no amount of a currency the wire sends: SEK with 2 digits (1 pair)',
    ]);
  });

  it('does not take a request without the amount for one that takes the currency', () => {
    const silent = new Map(toyMoney.good);
    const send = silent.get('createAdGroup') as AnyOperation;
    const without = (codes: string[]): AnyOperation => ({
      ...send,
      build: (ctx, input) =>
        send.build(
          ctx,
          codes.includes(ctx.currency) ? { ...(input as object), dailyMinor: 0 } : input,
        ),
    });
    silent.set('createAdGroup', without(['SEK']));
    expect(problems(silent)).toEqual([
      'getObject reads an amount of a currency no send takes: SEK with 2 digits (1 pair)',
    ]);
    silent.set('createAdGroup', without(['USD']));
    expect(problems(silent)).toContain(
      'createAdGroup refuses a currency every wire takes: USD with 2 digits (1 pair)',
    );
  });

  it('finds an amount that is no whole number', () => {
    const broken = new Map(toyMoney.good);
    const read = broken.get('getObject') as AnyOperation;
    broken.set('getObject', {
      ...read,
      parse: (ctx, input, response) =>
        ctx.currency === 'SEK' && ctx.currencyDigits === 2
          ? { ok: true, value: { dailyMinor: Number.NaN } }
          : read.parse(ctx, input, response),
    });
    expect(problems(broken)).toEqual([
      'getObject reads an amount that is no whole number: SEK with 2 digits (1 pair)',
    ]);
  });

  it('does not take a probe without a send or a read', () => {
    expect(currencyProblems(toyMoney.good, { ...toyMoneyProbe, sends: [] })).not.toEqual([]);
    expect(currencyProblems(toyMoney.good, { ...toyMoneyProbe, reads: [] })).not.toEqual([]);
  });
});

describe('countryProblems', () => {
  const day = '2027-03-01';
  const rows: CountrySpend[] = [
    { country: 'AT', day, spendMinor: 300, known: true },
    { country: 'GB', day, spendMinor: 200, known: true },
    // The platform's own amount of no country, and a place we do not know.
    { country: null, day, spendMinor: 40, known: false },
    { country: 'ZZ', day, spendMinor: 10, known: false },
  ];
  const account = [{ day, spendMinor: 600 }];
  const good: DaySpend = {
    day,
    countries: [
      { country: 'AT', spendMinor: 300 },
      { country: 'GB', spendMinor: 200 },
    ],
    unassignedMinor: 100,
    differs: false,
  };
  const check = (change: Partial<DaySpend>, figures = account) =>
    countryProblems(rows, figures, [{ ...good, ...change }]);

  it('finds nothing in a right split', () => {
    expect(check({})).toEqual([]);
    expect(check({ unassignedMinor: 50 }, [])).toEqual([]);
  });

  it('finds a split that drops the row without a country', () => {
    expect(check({ unassignedMinor: 60 })).toEqual([`${day}: unassigned is 60, it must be 100`]);
  });

  it("finds one that counts the platform's own unassigned amount twice", () => {
    expect(check({ unassignedMinor: 140 })).toEqual([`${day}: unassigned is 140, it must be 100`]);
  });

  it('finds one that spreads the rest over the countries', () => {
    const countries = [
      { country: 'AT', spendMinor: 360 },
      { country: 'GB', spendMinor: 240 },
    ];
    expect(check({ countries, unassignedMinor: 0 })).toEqual([
      `${day}: AT has 360, its rows have 300`,
      `${day}: GB has 240, its rows have 200`,
      `${day}: unassigned is 0, it must be 100`,
    ]);
  });

  it('finds one that goes below 0', () => {
    // The rows are 550, the account says 500; taking the surplus off goes below what the rows hold.
    expect(check({ unassignedMinor: -50, differs: true }, [{ day, spendMinor: 500 }])).toEqual([
      `${day}: unassigned is below 0`,
      `${day}: unassigned is -50, it must be 50`,
    ]);
  });

  it('says differs only for a surplus above one minor unit for each row', () => {
    const at = (spendMinor: number, differs: boolean) =>
      check({ unassignedMinor: 50, differs }, [{ day, spendMinor }]);
    expect(at(546, false)).toEqual([]);
    expect(at(545, true)).toEqual([]);
    expect(at(545, false)).toEqual([`${day}: differs must be true`]);
    expect(at(546, true)).toEqual([`${day}: differs must be false`]);
  });

  it('wants each day of either list once', () => {
    const later = '2027-03-02';
    const figures = [...account, { day: later, spendMinor: 7 }];
    const second: DaySpend = { day: later, countries: [], unassignedMinor: 7, differs: false };
    expect(countryProblems(rows, figures, [good, second])).toEqual([]);
    expect(countryProblems(rows, figures, [good])).toEqual([`${later}: the day is not there once`]);
    expect(countryProblems(rows, account, [good, good])).toEqual([
      `${day}: the day is not there once`,
    ]);
    expect(countryProblems(rows, account, [good, second])).toEqual([
      `${later}: a day in neither the rows nor the account's figures`,
    ]);
  });
});

// ---------- the five wires in this checkout: listed, not judged (TADRS05b makes it a test) ----------

/** Large enough that no currency's digits leave nothing of it. */
const AMOUNT = 10_000_000;

/** The input with this amount, and the code under test wherever it names a currency. */
function probeInput(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(probeInput);
  if (typeof value !== 'object' || value === null || value instanceof Uint8Array) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => {
      if (name.endsWith('Minor') && typeof item === 'number' && item > 0) return [name, AMOUNT];
      if (name === 'currency' && typeof item === 'string') return [name, CURRENCY_MARK];
      return [name, probeInput(item)];
    }),
  );
}

/**
 * Some recorded inputs hold an amount that the operation sends nowhere (a budget of an ad group at
 * Microsoft, Google's `setAccountCap`).
 */
function sendsIt(operation: AnyOperation, ctx: WireContext, input: unknown): boolean {
  const given = JSON.stringify(input).replaceAll(CURRENCY_MARK, ctx.currency);
  return sendsAmount(operation, ctx, JSON.parse(given));
}

/** The first amount anywhere in a value a wire read. */
function firstAmount(value: unknown): number | null {
  if (typeof value !== 'object' || value === null) return null;
  for (const [name, item] of Object.entries(value)) {
    const found = name.endsWith('Minor') && typeof item === 'number' ? item : firstAmount(item);
    if (found !== null) return found;
  }
  return null;
}

/**
 * What is changed in the recorded answers: amounts become whole numbers that every number of digits
 * can hold, and the currency an answer names is the code under test.
 */
type Changes = readonly (readonly [RegExp, string])[];

const currencyCode: Changes[number] = [
  /"(currency|currencyCode)":"[A-Z]{3}"/g,
  `"$1":"${CURRENCY_MARK}"`,
];

const CHANGES: Readonly<Record<BuiltAdsPlatform, Changes>> = {
  google: [[/"(amountMicros|totalAmountMicros|costMicros)":"[1-9]\d*"/g, '"$1":"10000000000"']],
  meta: [
    [/"(daily_budget|lifetime_budget)":"[1-9]\d*"/g, '"$1":"1000000"'],
    [/"spend":"[\d.]+"/g, '"spend":"10000"'],
    currencyCode,
  ],
  microsoft: [[/"DailyBudget":[\d.]+/g, '"DailyBudget":10000']],
  tiktok: [
    [/"budget":[1-9][\d.]*/g, '"budget":10000'],
    [/"spend":"[\d.]+"/g, '"spend":"10000"'],
    currencyCode,
  ],
  linkedin: [
    [/"amount":"[\d.]+"/g, '"amount":"10000"'],
    [/"costInLocalCurrency":"[\d.]+"/g, '"costInLocalCurrency":"10000"'],
    [/"costInLocalCurrency":[\d.]+/g, '"costInLocalCurrency":10000'],
    currencyCode,
  ],
};

/** A packed file has nothing to change and stays byte for byte. */
function changed({ status, headers, body }: WireResponse, changes: Changes): WireResponse {
  const recorded = new TextDecoder().decode(body);
  const text = changes.reduce((now, [from, to]) => now.replace(from, to), recorded);
  return { status, headers, body: text === recorded ? body : new TextEncoder().encode(text) };
}

/** `name` or `<object>.name` for every operation of a wire. */
function named(groups: Readonly<Record<string, object>>): Map<string, AnyOperation> {
  return new Map(
    Object.entries(groups).flatMap(([prefix, group]) =>
      Object.entries(group).map(
        ([name, operation]) =>
          [prefix === '' ? name : `${prefix}.${name}`, operation as AnyOperation] as const,
      ),
    ),
  );
}

const WIRES: Readonly<Record<BuiltAdsPlatform, Map<string, AnyOperation>>> = {
  google: named({
    '': google.operations,
    manager: google.manager ?? {},
    googleAds: {
      ...googleAds,
      // The fixtures write it as `{ ids, value }`: the ids of the recorded account without a budget.
      accountCapFor: googleAds.accountCapFor({ billingSetupId: '555', accountBudgetId: null }),
    },
  }),
  meta: named({ '': meta.operations, manager: meta.manager ?? {} }),
  microsoft: named({
    '': microsoft.operations,
    manager: microsoft.manager ?? {},
    microsoftCall,
    microsoftTargeting,
  }),
  tiktok: named({ '': tiktok.operations, manager: tiktok.manager ?? {} }),
  linkedin: named({ '': linkedin.operations, manager: linkedin.manager ?? {}, linkedinAds }),
};

const ownInput = ({ operation, input }: RecordedFixture): unknown =>
  operation === 'googleAds.accountCapFor' ? input.value : input;

/**
 * Every operation with a recorded input whose amount it sends, and every one that reads an amount
 * from a recorded answer: none is left out by hand.
 */
function probeOf(platform: BuiltAdsPlatform): CurrencyProbe {
  const source = FIXTURE_SOURCES[platform];
  // `$cursor` is Google's own marker.
  const fixtures = readFixtures({
    ...source,
    markers: {
      ...source.markers,
      $cursor: (value) => {
        const { stage, token } = value as { stage: string; token: string };
        return writeCursor(stage, token);
      },
    },
  });
  const sends = new Map<string, CurrencyProbe['sends'][number]>();
  const reads = new Map<string, CurrencyProbe['reads'][number]>();
  // Of the answers the smallest with an amount: each is read about 900 times.
  const size = ({ response }: RecordedFixture) => response?.body.length ?? 0;
  for (const fixture of [...fixtures].sort((one, other) => size(one) - size(other))) {
    const { kind, operation, ctx, response } = fixture;
    const input = ownInput(fixture);
    const wire = WIRES[platform].get(operation) as AnyOperation;
    if (kind === 'build' && !sends.has(operation)) {
      const holdsAmount = /Minor":[1-9]/.test(JSON.stringify(input));
      const probed = probeInput(input);
      if (holdsAmount && sendsIt(wire, ctx, probed)) {
        sends.set(operation, { operation, ctx, input: probed });
      }
    }
    if (kind === 'answer' && response !== null && !reads.has(operation)) {
      const answer = wire.parse(ctx, input as never, response);
      if (!answer.ok || !firstAmount(answer.value)) continue;
      const body = changed(response, CHANGES[platform]);
      reads.set(operation, { operation, ctx, input, response: body, amountOf: firstAmount });
    }
  }
  return { sends: [...sends.values()], reads: [...reads.values()] };
}

describe('the five wires', () => {
  it.each(Object.keys(WIRES) as BuiltAdsPlatform[])('are listed with what is found: %s', (name) => {
    const probe = probeOf(name);
    const found = currencyProblems(WIRES[name], probe);
    const sends = probe.sends
      .map(({ operation }) => operation)
      .sort()
      .join(', ');
    const reads = probe.reads
      .map(({ operation }) => operation)
      .sort()
      .join(', ');
    console.info(`${name} (sends ${sends}; reads ${reads}): ${found.join('; ') || 'nothing'}`);
    // The probe itself holds: in the currency of its own recordings each read gives an amount.
    for (const read of probe.reads) {
      const wire = WIRES[name].get(read.operation) as AnyOperation;
      const own = { ...read.ctx, currency: 'USD', currencyDigits: 2 };
      const response = changed(read.response, [[/\{currency\}/g, 'USD']]);
      const answer = wire.parse(own, read.input as never, response);
      expect(
        answer.ok ? read.amountOf(answer.value) : answer.error,
        read.operation,
      ).toBeGreaterThan(0);
    }
  });
});
