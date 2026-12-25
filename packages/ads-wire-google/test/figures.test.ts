// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { readCursor, writeCursor } from '../src/cursor.ts';
import { readFigures, readSearchTerms } from '../src/figures.ts';
import type { FiguresInput, WireContext, WireOperation, WireResponse } from '../src/wire.ts';
import { jsonBody, readQuery, unknownNames } from './fields.ts';
import { CONTEXT, currencyWith, expectRequest, fixturesOf, responseOf } from './fixtures.ts';

type Json = Record<string, unknown>;
type Level = FiguresInput['level'];
type TermsInput = Parameters<typeof readSearchTerms.build>[1];

const RANGE = { from: '2026-12-01', to: '2026-12-21' };
const LEVELS: Level[] = ['account', 'campaign', 'ad_group', 'ad', 'keyword'];
const TWO_STAGES: Level[] = ['ad_group', 'ad'];

const figures = (level: Level, more: Partial<FiguresInput> = {}): FiguresInput => ({
  level,
  ...RANGE,
  cursor: null,
  ...more,
});
const terms = (more: Partial<TermsInput> = {}): TermsInput => ({ ...RANGE, cursor: null, ...more });

const answered = (body: unknown): WireResponse => ({
  status: 200,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const bodyOf = <I>(operation: WireOperation<I, unknown>, input: I, ctx = CONTEXT) => {
  const request = operation.build(ctx, input);
  expect(unknownNames(request)).toEqual([]);
  return jsonBody(request) as { query: string; pageToken?: string };
};
const unreadable = (why: string) => ({
  ok: false,
  error: {
    class: 'unknown',
    code: 'unreadable_answer',
    message: `The answer of Google cannot be read: ${why}.`,
    retryAfterMs: null,
    field: null,
    outcome: 'unknown',
  },
});

const METRICS = {
  costMicros: '1230000',
  impressions: '90',
  clicks: '4',
  conversions: 1,
  conversionsValue: 20,
};
const CAMPAIGN = {
  id: '111',
  campaignBudget: 'customers/1234567890/campaignBudgets/777',
  advertisingChannelType: 'SEARCH',
};
const dayRow = (metrics: Json = METRICS, more: Json = {}): Json => ({
  customer: { id: '1234567890' },
  segments: { date: '2026-12-01' },
  metrics,
  ...more,
});
const termRow = (metrics: Json = METRICS, more: Json = {}): Json => ({
  searchTermView: { searchTerm: 'roof repair' },
  campaign: CAMPAIGN,
  adGroup: { id: '222' },
  metrics,
  ...more,
});
// The mask of an answer about figures names the cost: one without it is of another question.
const FIGURES_MASK = 'customer.id,segments.date,metrics.costMicros';
const readDays = (results: unknown[], ctx: WireContext = CONTEXT) =>
  readFigures.parse(ctx, figures('account'), answered({ fieldMask: FIGURES_MASK, results }));
const readTerms = (results: unknown[], ctx: WireContext = CONTEXT) =>
  readSearchTerms.parse(ctx, terms(), answered({ fieldMask: 'customer.id', results }));

// ---------- the fixtures ----------

function followsFixtures<I>(name: string, operation: WireOperation<I, unknown>): void {
  describe(`${name}, the fixtures`, () => {
    const fixtures = fixturesOf(name);

    it('only reads', () => {
      expect(operation.effect).toBe('read');
      expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
    });

    it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
      const input = f.input as I;
      const request = operation.build(f.context, input);
      expect(unknownNames(request)).toEqual([]);
      expect(accountOf(request)).toBe(f.context.accountId);
      if (f.kind === 'build') expectRequest(request, f);
      else expect(operation.parse(f.context, input, responseOf(f))).toEqual(f.answer);
    });
  });
}
followsFixtures('readFigures', readFigures);
followsFixtures('readSearchTerms', readSearchTerms);

// ---------- what is asked ----------

describe('the days', () => {
  it('takes 100 days, both included, and refuses one more', () => {
    const hundred = figures('account', { from: '2026-09-13', to: '2026-12-21' });
    expect(() => readFigures.build(CONTEXT, hundred)).not.toThrow();
    const more = { ...hundred, from: '2026-09-12' };
    expect(() => readFigures.build(CONTEXT, more)).toThrow(TypeError);
    expect(readFigures.parse(CONTEXT, more, answered({})).ok).toBe(false);
  });

  it.each([
    ['from after to', { from: '2026-12-22' }],
    ['a day that does not exist', { to: '2026-12-32' }],
    ['no day', { from: "2026-12-01' OR '1" }],
  ])('refuses %s', (_name, more) => {
    expect(() => readFigures.build(CONTEXT, figures('account', more))).toThrow(TypeError);
    expect(() => readSearchTerms.build(CONTEXT, terms(more))).toThrow(TypeError);
  });

  it('asks for search terms over more than 100 days: they are not split by day', () => {
    const { query } = bodyOf(readSearchTerms, terms({ from: '2026-01-01' }));
    expect(query).toContain("segments.date BETWEEN '2026-01-01' AND '2026-12-21'");
  });
});

describe('the query', () => {
  it('has the days as its only condition, so removed objects and every kind count', () => {
    for (const level of LEVELS) {
      const cursors = TWO_STAGES.includes(level) ? [null, writeCursor('asset_group', '')] : [null];
      for (const cursor of cursors) {
        const { where, limit } = readQuery(bodyOf(readFigures, figures(level, { cursor })).query);
        expect(where).toHaveLength(1);
        expect(limit).toBeNull();
      }
    }
    const { where, select } = readQuery(bodyOf(readSearchTerms, terms()).query);
    expect(where).toHaveLength(1);
    expect(select).not.toContain('segments.date');
  });

  it('refuses a level Google has no figures of', () => {
    for (const level of ['asset_group', 'toString', '']) {
      expect(() => readFigures.build(CONTEXT, figures(level as Level))).toThrow(TypeError);
    }
  });
});

describe('the cursor', () => {
  const TOKEN = "x' OR segments.date > '2020-01-01";

  it('puts the token into `pageToken` and nowhere else', () => {
    const cases = [
      ...LEVELS.map((level) => [readFigures, figures(level), level] as const),
      ...TWO_STAGES.map((level) => [readFigures, figures(level), 'asset_group'] as const),
      [readSearchTerms, terms(), 'search_term'] as const,
    ];
    for (const [operation, input, stage] of cases) {
      const run = operation as WireOperation<typeof input, unknown>;
      const first = run.build(CONTEXT, { ...input, cursor: writeCursor(stage, '') });
      const next = run.build(CONTEXT, { ...input, cursor: writeCursor(stage, TOKEN) });
      expect(jsonBody(next)).toEqual({ ...(jsonBody(first) as Json), pageToken: TOKEN });
      expect({ ...next, body: null }).toEqual({ ...first, body: null });
    }
  });

  it('refuses the cursor of another list', () => {
    const cases = [
      [readFigures, figures('campaign'), 'asset_group'],
      [readFigures, figures('ad_group'), 'ad'],
      [readFigures, figures('keyword'), 'search_term'],
      [readSearchTerms, terms(), 'campaign'],
    ] as const;
    for (const [operation, input, stage] of cases) {
      const run = operation as WireOperation<typeof input, unknown>;
      const wrong = { ...input, cursor: writeCursor(stage, 'ExamplePageToken0002') };
      expect(() => run.build(CONTEXT, wrong)).toThrow(TypeError);
      expect(run.parse(CONTEXT, wrong, answered({})).ok).toBe(false);
    }
  });

  it('does not go on with the page it just read', () => {
    const more = { fieldMask: FIGURES_MASK, nextPageToken: 'ExamplePageToken0002' };
    const cursor = (stage: string) => writeCursor(stage, more.nextPageToken);
    const why = unreadable('nextPageToken is the one that was sent');
    const input = figures('ad', { cursor: cursor('ad') });
    expect(readFigures.parse(CONTEXT, input, answered(more))).toEqual(why);
    const search = terms({ cursor: cursor('search_term') });
    expect(readSearchTerms.parse(CONTEXT, search, answered(more))).toEqual(why);
  });
});

// ---------- money ----------

describe('a cost', () => {
  const others = { impressions: '90', clicks: '4', conversions: 1, conversionsValue: 20 };
  const bad: [string, Json, string][] = [
    ['missing', others, 'costMicros is missing'],
    ['null', { ...others, costMicros: null }, 'costMicros is missing'],
    ['empty', { ...others, costMicros: '' }, 'costMicros is not a number'],
    ['no number', { ...others, costMicros: '12 USD' }, 'costMicros is not a number'],
    ['negative', { ...others, costMicros: '-5000' }, 'costMicros is not an amount'],
    ['a fraction', { ...others, costMicros: '0.5' }, 'costMicros is not an amount'],
    ['too large', { ...others, costMicros: '9007199254740993' }, 'costMicros is not an amount'],
  ];

  it.each(bad)('that is %s makes the whole answer unreadable', (_name, metrics, why) => {
    expect(readDays([dayRow(), dayRow(metrics)])).toEqual(unreadable(why));
    expect(readTerms([termRow(), termRow(metrics)])).toEqual(unreadable(why));
  });

  it('that is missing with all other metrics makes it unreadable too', () => {
    const { metrics: _day, ...day } = dayRow();
    const { metrics: _term, ...term } = termRow();
    expect(readDays([day])).toEqual(unreadable('metrics is missing'));
    expect(readTerms([term])).toEqual(unreadable('metrics is missing'));
    expect(readDays([null])).toEqual(unreadable('metrics is missing'));
  });

  it.each([
    [0, '0', 0],
    [0, '1', 1],
    [0, '499999', 1],
    [0, '1000000', 1],
    [2, '4999', 1],
    [2, '10000', 1],
    [2, '10001', 2],
    [2, '12340000', 1234],
    [3, '499', 1],
    [3, '1234001', 1235],
  ])('is rounded up with %s digits: %s is %s', (currencyDigits, costMicros, spendMinor) => {
    const ctx = { ...CONTEXT, ...currencyWith(currencyDigits) };
    const metrics = { ...METRICS, costMicros };
    const items = [expect.objectContaining({ spendMinor })];
    const answer = { ok: true, value: { items, nextCursor: null } };
    expect(readDays([dayRow(metrics)], ctx)).toEqual(answer);
    expect(readTerms([termRow(metrics)], ctx)).toEqual(answer);
  });
});

describe('the other metrics', () => {
  it('are 0 when they are missing', () => {
    const metrics = { costMicros: '1230000' };
    const zero = { spendMinor: 123, clicks: 0, leads: 0 };
    const day = { ...zero, day: '2026-12-01', level: 'account', id: '1234567890' };
    expect(readDays([dayRow(metrics)])).toEqual({
      ok: true,
      value: { items: [{ ...day, impressions: 0, valueMinor: 0 }], nextCursor: null },
    });
    const term = { ...zero, term: 'roof repair', campaignId: '111~777~S', adGroupId: '222' };
    expect(readTerms([termRow(metrics)])).toEqual({
      ok: true,
      value: { items: [term], nextCursor: null },
    });
  });

  it.each([
    [0, 1234.5, 1235],
    [2, '1.005', 101],
    [3, 1.0005, 1001],
  ])('have a value in the currency, with %s digits %s is %s', (currencyDigits, value, minor) => {
    const row = dayRow({ ...METRICS, conversionsValue: value });
    expect(readDays([row], { ...CONTEXT, ...currencyWith(currencyDigits) })).toMatchObject({
      ok: true,
      value: { items: [{ valueMinor: minor }] },
    });
  });

  it.each([-1, 1e300])('make the answer unreadable with a value of %s', (conversionsValue) => {
    const row = dayRow({ ...METRICS, conversionsValue });
    expect(readDays([row])).toEqual(unreadable('conversionsValue is not an amount'));
  });
});

// ---------- whose and when ----------

describe('a row', () => {
  it.each([
    ['another account', { customer: { id: '9876543210' } }, 'id is of another account'],
    ['no account', { customer: {} }, 'id is missing'],
    ['no day', { segments: {} }, 'date is missing'],
    ['a broken day', { segments: { date: '2026-12-1' } }, 'date is not a day'],
    ['a day before', { segments: { date: '2026-11-30' } }, 'date is not a day that was asked for'],
    ['a day after', { segments: { date: '2026-12-22' } }, 'date is not a day that was asked for'],
  ])('of %s is not taken', (_name, more, why) => {
    expect(readDays([dayRow(), dayRow(METRICS, more)])).toEqual(unreadable(why));
  });

  it('gives the first and the last day as Google does, whatever the zone', () => {
    const rows = [RANGE.from, RANGE.to].map((date) => dayRow(METRICS, { segments: { date } }));
    for (const timeZone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      const answer = readDays(rows, { ...CONTEXT, timeZone });
      if (!answer.ok) throw new Error(answer.error.message);
      expect(answer.value.items.map(({ day }) => day)).toEqual([RANGE.from, RANGE.to]);
    }
  });

  it('of search terms names its words, campaign and ad group', () => {
    const missing = [
      [{ searchTermView: {} }, 'searchTerm is missing'],
      [{ campaign: { ...CAMPAIGN, id: '0' } }, 'id is not an id'],
      [{ adGroup: null }, 'adGroup is missing'],
    ] as const;
    for (const [more, why] of missing) {
      expect(readTerms([termRow(METRICS, more)])).toEqual(unreadable(why));
    }
  });
});

// ---------- nothing lost, nothing twice ----------

/** mulberry32: a seeded generator, so that every machine reads the same pages. */
function seeded(seed: number): (count: number) => number {
  let state = seed;
  return (count) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * count);
  };
}

interface Spent {
  id: string;
  day: string;
  micros: bigint;
}
interface GooglePage {
  results?: Json[];
  nextPageToken?: string;
}

/** Google's report of one resource in pages, and what each of its rows says. */
function report(below: (count: number) => number, level: Level, from: string) {
  const second = from === 'asset_group';
  const pages: GooglePage[] = [];
  const spent: Spent[] = [];
  const pageCount = 1 + below(5);
  for (let page = 0; page < pageCount; page += 1) {
    const results: Json[] = [];
    // An empty page may also stand before the last one.
    for (let left = below(30); left > 0; left -= 1) {
      const row = spent.length;
      // The numbers are the same in both stages: only the form of the id tells them apart.
      const number = String(501 + Math.floor(row / 21));
      const day = `2026-12-${String((row % 21) + 1).padStart(2, '0')}`;
      // Every third cost is a whole number of units with 0, 2 or 3 digits, or a millionth above.
      const unit = BigInt([1_000_000, 10_000, 1_000][below(3)] as number);
      const micros =
        below(3) === 0 ? BigInt(below(1000)) * unit + BigInt(below(2)) : BigInt(below(90_000_000));
      const object = second
        ? { assetGroup: { id: number } }
        : { adGroup: { id: '222' }, adGroupAd: { ad: { id: number } } };
      if (!second && level === 'ad_group') object.adGroup = { id: number };
      const metrics = { ...METRICS, costMicros: micros.toString() };
      results.push({ ...object, segments: { date: day }, metrics });
      const own = level === 'ad' ? `222~${number}` : number;
      const group = level === 'ad' ? `g${number}~ad` : `g${number}`;
      spent.push({ id: second ? group : own, day, micros });
    }
    pages.push({
      fieldMask: FIGURES_MASK,
      ...(results.length > 0 ? { results } : {}),
      ...(page < pageCount - 1 ? { nextPageToken: `${from}-${page + 1}` } : {}),
    });
  }
  return { pages, spent };
}

const PAGES = 300;

it(`loses no row of ${PAGES} generated pages, over both stages, and counts none twice`, () => {
  const below = seeded(12_618);
  let read = 0;
  let rows = 0;
  for (let run = 0; read < PAGES; run += 1) {
    const level = TWO_STAGES[run % 2] as Level;
    const currencyDigits = [0, 2, 3][below(3)] as number;
    const ctx = { ...CONTEXT, ...currencyWith(currencyDigits) };
    const google = new Map(
      [level === 'ad' ? 'ad_group_ad' : 'ad_group', 'asset_group'].map((from) => [
        from,
        report(below, level, from),
      ]),
    );
    const got: { id: string; day: string; spendMinor: number }[] = [];
    const idsOfStage = new Map<string, Set<string>>();
    let cursor: string | null = null;
    do {
      const { query, pageToken } = bodyOf(readFigures, figures(level, { cursor }), ctx);
      const { from } = readQuery(query);
      const page = google.get(from)?.pages[Number(pageToken?.split('-')[1] ?? 0)];
      if (page === undefined) throw new Error('a page that Google does not have');
      if (pageToken !== undefined) expect(pageToken.startsWith(`${from}-`)).toBe(true);
      const answer = readFigures.parse(ctx, figures(level, { cursor }), answered(page));
      if (!answer.ok) throw new Error(answer.error.message);
      const ids = idsOfStage.get(from) ?? new Set();
      for (const item of answer.value.items) {
        got.push({ id: item.id, day: item.day, spendMinor: item.spendMinor });
        ids.add(item.id);
      }
      idsOfStage.set(from, ids);
      cursor = answer.value.nextCursor;
      read += 1;
      expect(read, 'the pages do not end').toBeLessThan(PAGES + 20);
    } while (cursor !== null);

    // Up, worked out here again and not with the function of the package.
    const unit = 10n ** BigInt(6 - currencyDigits);
    const wanted = [...google.values()].flatMap(({ spent }) =>
      spent.map(({ id, day, micros }) => ({
        id,
        day,
        spendMinor: Number(micros / unit) + (micros % unit > 0n ? 1 : 0),
      })),
    );
    expect(got).toEqual(wanted);
    const sum = (list: { spendMinor: number }[]) =>
      list.reduce((total, { spendMinor }) => total + spendMinor, 0);
    expect(sum(got)).toBe(sum(wanted));
    expect(idsOfStage.size).toBe(2);
    const [first, second] = [...idsOfStage.values()] as [Set<string>, Set<string>];
    expect([...first].filter((id) => second.has(id))).toEqual([]);
    rows += got.length;
  }
  expect(read).toBeGreaterThanOrEqual(PAGES);
  expect(rows).toBeGreaterThan(PAGES);
});

it('reads the second stage also when the first had no rows', () => {
  for (const level of TWO_STAGES) {
    const answer = readFigures.parse(
      CONTEXT,
      figures(level),
      answered({ fieldMask: FIGURES_MASK }),
    );
    if (!answer.ok) throw new Error(answer.error.message);
    expect(answer.value.items).toEqual([]);
    const next = readCursor(answer.value.nextCursor as string, ['asset_group']);
    expect(next).toEqual({ stage: 'asset_group', token: '' });
  }
});
