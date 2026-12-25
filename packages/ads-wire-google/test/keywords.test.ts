// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { addNegativeKeywords, createKeywords } from '../src/keywords.ts';
import type { JsonObject } from '../src/read.ts';
import type { WireAnswer, WireError, WireOperation, WireResponse } from '../src/wire.ts';
import { jsonBody, unknownNames } from './fields.ts';
import { CONTEXT, expectRequest, fixturesOf, responseOf } from './fixtures.ts';

type AnyOperation = WireOperation<unknown, unknown>;
interface Entry {
  text: string;
  id?: string | null;
  error: WireError | null;
}
/** One of the two operations, asked with a list of texts. */
interface Side {
  name: string;
  collection: string;
  parent: string;
  field: string;
  build(texts: readonly string[]): JsonObject;
  parse(texts: readonly string[], response: WireResponse): WireAnswer<Entry[]>;
}

const MATCHES = ['exact', 'phrase', 'broad'] as const;

function sideOf<I>(
  parts: Pick<Side, 'name' | 'collection' | 'parent' | 'field'>,
  operation: WireOperation<I, Entry[]>,
  inputOf: (texts: readonly string[]) => I,
): Side {
  return {
    ...parts,
    build(texts) {
      const request = operation.build(CONTEXT, inputOf(texts));
      expect(unknownNames(request)).toEqual([]);
      expect(accountOf(request)).toBe(CONTEXT.accountId);
      const harmless = !request.url.endsWith(`/${parts.collection}:mutate`);
      if (harmless) expect(request.url).toMatch(/\/googleAds:search$/);
      return jsonBody(request) as JsonObject;
    },
    parse: (texts, response) => operation.parse(CONTEXT, inputOf(texts), response),
  };
}

const SIDES: Side[] = [
  sideOf(
    { name: 'createKeywords', collection: 'adGroupCriteria', parent: '222', field: 'keywords' },
    createKeywords,
    (texts) => ({
      campaignId: '111~777~S',
      adGroupId: '222',
      keywords: texts.map((text, i) => ({ text, match: MATCHES[i % 3] ?? 'exact' })),
    }),
  ),
  sideOf(
    { name: 'addNegativeKeywords', collection: 'campaignCriteria', parent: '111', field: 'texts' },
    addNegativeKeywords,
    (texts) => ({ campaignId: '111~777~S', texts: [...texts] }),
  ),
];

const answered = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const criterion = (side: Side, n: number | string): JsonObject => ({
  resourceName: `customers/1234567890/${side.collection}/${side.parent}~${n}`,
});
/** An error of Google; `index` null: it names no operation. */
const failure = (index: number | null, code = 'KEYWORD_HAS_INVALID_CHARS'): JsonObject => ({
  errorCode: { criterionError: code },
  message: `At ${index}`,
  ...(index === null
    ? {}
    : { location: { fieldPathElements: [{ fieldName: 'operations', index }] } }),
});
const partial = (...errors: JsonObject[]): JsonObject => ({
  partialFailureError: {
    code: 3,
    message: 'Request contains an invalid argument.',
    details: [
      {
        '@type': 'type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure',
        errors,
      },
    ],
  },
});

const NOT_VALID = { class: 'invalid', code: 'keyword_not_valid', outcome: 'not_applied' };
const NO_ANSWER = { class: 'unknown', code: 'unreadable_answer', outcome: 'unknown' };
const LONG = 'x'.repeat(81);

function entriesOf(answer: WireAnswer<Entry[]>): Entry[] {
  if (!answer.ok) throw new Error(`an error: ${answer.error.code}`);
  return answer.value;
}

describe.each([
  ['createKeywords', createKeywords as AnyOperation],
  ['addNegativeKeywords', addNegativeKeywords as AnyOperation],
])('%s, the fixtures', (folder, operation) => {
  const fixtures = fixturesOf(folder);

  it('changes, and has fixtures of each sort', () => {
    expect(operation.effect).toBe('change');
    expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
  });

  it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
    const request = operation.build(f.context, f.input);
    expect(unknownNames(request)).toEqual([]);
    expect(accountOf(request)).toBe(f.context.accountId);
    if (f.kind === 'build') expectRequest(request, f);
    else expect(operation.parse(f.context, f.input, responseOf(f))).toEqual(f.answer);
  });
});

describe.each(SIDES.map((side) => [side.name, side] as const))('%s', (_name, side) => {
  it('takes 1 to 100 entries', () => {
    const texts = (n: number): string[] => Array.from({ length: n }, (_, i) => `roof ${i}`);
    expect(side.build(texts(100)).operations).toHaveLength(100);
    expect(side.build(texts(1)).operations).toHaveLength(1);
    for (const n of [0, 101]) {
      expect(() => side.build(texts(n))).toThrow(TypeError);
      expect(side.parse(texts(n), answered({}))).toMatchObject({ ok: false, error: NO_ANSWER });
    }
    // The ones that are not sent count too.
    expect(() => side.build([...texts(100), LONG])).toThrow(TypeError);
  });

  it('throws for an entry that is not a text', () => {
    const texts = ['roof', 5 as unknown as string];
    expect(() => side.build(texts)).toThrow(TypeError);
    expect(side.parse(texts, answered({}))).toMatchObject({ ok: false, error: NO_ANSWER });
  });

  it('lists every text when none was sent, whatever comes back', () => {
    const texts = [LONG, '', '  '];
    expect(side.build(texts)).toEqual({ query: 'SELECT customer.id FROM customer LIMIT 1' });
    const noJson: WireResponse = { status: 200, headers: {}, body: new Uint8Array([60, 104]) };
    for (const response of [
      answered({}),
      answered({ results: [criterion(side, 1)] }),
      answered(partial(failure(0), failure(null))),
      answered({}, 500),
      answered({}, 401),
      noJson,
    ]) {
      const entries = entriesOf(side.parse(texts, response));
      expect(entries.map(({ text }) => text)).toEqual(texts);
      for (const { error } of entries) {
        expect(error).toMatchObject({ ...NOT_VALID, field: side.field });
      }
    }
  });

  it('gives an error to an entry with neither a result nor an error', () => {
    for (const nothing of [{}, null, { resourceName: null }, 'text']) {
      const answer = side.parse(['a', 'b'], answered({ results: [criterion(side, 1), nothing] }));
      const [a, b] = entriesOf(answer);
      expect(a?.error).toBeNull();
      expect(b?.error).toMatchObject(NO_ANSWER);
    }
  });

  it('does not take a name of another account, parent or collection for the new one', () => {
    for (const name of [
      `customers/9876543210/${side.collection}/${side.parent}~2`,
      `customers/1234567890/${side.collection}/999~2`,
      `customers/1234567890/${side.collection}/${side.parent}`,
      `customers/1234567890/${side.collection}/${side.parent}~-2`,
      `customers/1234567890/adGroups/${side.parent}~2`,
      `${side.parent}~2`,
    ]) {
      const json = { results: [criterion(side, 1), { resourceName: name }] };
      const [a, b] = entriesOf(side.parse(['a', 'b'], answered(json)));
      expect(a?.error).toBeNull();
      expect(b?.error, name).toMatchObject(NO_ANSWER);
    }
  });

  it('trusts no place when there is not one result for each text', () => {
    // The failed one is left out, so what stands first belongs to the second text.
    const json = { ...partial(failure(0)), results: [criterion(side, 2), criterion(side, 3)] };
    const entries = entriesOf(side.parse(['a', 'b', 'c'], answered(json)));
    expect(entries.map(({ error }) => error?.message)).toEqual([
      'At 0',
      entries[1]?.error?.message,
      entries[1]?.error?.message,
    ]);
    expect(entries[1]?.error).toMatchObject(NO_ANSWER);
    expect(entries.every(({ id }) => id === undefined || id === null)).toBe(true);
  });

  it('reads the errors also when no result is listed', () => {
    const entries = entriesOf(side.parse(['a', 'b'], answered(partial(failure(1), failure(0)))));
    expect(entries.map(({ error }) => [error?.message, error?.outcome])).toEqual([
      ['At 0', 'not_applied'],
      ['At 1', 'not_applied'],
    ]);
  });

  it('gives an error without a place to the text that has no result', () => {
    for (const index of [null, 2]) {
      const json = { ...partial(failure(index)), results: [criterion(side, 1), {}] };
      const [a, b] = entriesOf(side.parse(['a', 'b'], answered(json)));
      expect(a?.error).toBeNull();
      expect(b?.error).toMatchObject(NO_ANSWER);
    }
  });

  it('never passes over an error that fits no text', () => {
    for (const json of [
      { ...partial(failure(null)), results: [criterion(side, 1), criterion(side, 2)] },
      { ...partial(failure(2)), results: [criterion(side, 1), criterion(side, 2)] },
      { ...partial(failure(1), failure(null)), results: [criterion(side, 1), {}] },
      { partialFailureError: 'text', results: [criterion(side, 1), criterion(side, 2)] },
    ]) {
      expect(side.parse(['a', 'b'], answered(json))).toMatchObject({ ok: false, error: NO_ANSWER });
    }
  });

  it('takes of several errors the first that is not only our wrong input', () => {
    const policy = { ...failure(0), errorCode: { policyViolationError: 'POLICY_ERROR' } };
    const json = { ...partial(failure(0), policy), results: [{}] };
    const [a] = entriesOf(side.parse(['a'], answered(json)));
    expect(a?.error).toMatchObject({ class: 'policy', outcome: 'not_applied' });
  });

  it('does not say "not applied" when a text has both an error and a result', () => {
    const json = { ...partial(failure(0)), results: [criterion(side, 1)] };
    const [a] = entriesOf(side.parse(['a'], answered(json)));
    expect(a?.error).toMatchObject({ class: 'invalid', outcome: 'unknown' });
    expect(a?.id ?? null).toBeNull();
  });
});

describe('createKeywords', () => {
  const INPUT = {
    campaignId: '111~777~S',
    adGroupId: '222',
    keywords: [{ text: 'roof', match: 'exact' as const }],
  };

  it.each([
    ['a match that is not known', { keywords: [{ text: 'roof', match: 'toString' as 'exact' }] }],
    ['a campaign id that is none', { campaignId: '111' }],
    ['a group id that is none', { adGroupId: '222~555' }],
  ])('throws for %s', (_name, wrong) => {
    const input = { ...INPUT, ...wrong };
    expect(() => createKeywords.build(CONTEXT, input)).toThrow(TypeError);
    expect(createKeywords.parse(CONTEXT, input, answered({}))).toMatchObject({
      ok: false,
      error: NO_ANSWER,
    });
  });

  it('refuses an asset group also when no keyword is valid', () => {
    const input = {
      ...INPUT,
      adGroupId: 'g333',
      keywords: [{ text: '', match: 'exact' as const }],
    };
    expect(createKeywords.parse(CONTEXT, input, answered({}, 500))).toMatchObject({
      ok: false,
      error: { code: 'not_supported', field: 'adGroupId', outcome: 'not_applied' },
    });
  });
});

it('addNegativeKeywords throws for an id that is no campaign', () => {
  expect(() => addNegativeKeywords.build(CONTEXT, { campaignId: '222', texts: ['jobs'] })).toThrow(
    TypeError,
  );
});

// ---------- generated ----------

/** mulberry32: a 32-bit seeded generator returning numbers in [0, 1). */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `lost`: Google gives neither a result nor an error for it. */
type Fate = 'made' | 'fails' | 'lost' | 'not sent';

/** Each text holds the number of its input, and so does what Google says about it. */
function generate(count: number): { text: string; fate: Fate }[][] {
  const random = mulberry32(41617);
  const below = (n: number): number => Math.floor(random() * n);
  return Array.from({ length: count }, (_, n) => {
    // Every tenth list has bad texts only.
    const isBad = n % 10 === 9;
    return Array.from({ length: 1 + below(random() < 0.2 ? 100 : 12) }, (_entry, i) => {
      const chance = isBad ? 0 : random();
      if (chance < 0.25) {
        const bad = [
          `${i} `.padEnd(81, 'x'),
          `${i} b c d e f g h i j k`,
          `${i} `.padEnd(79, 'x').concat('😀😀'),
          ' '.repeat(i % 5),
        ];
        return { text: bad[below(bad.length)] as string, fate: 'not sent' };
      }
      const good = [
        `roof ${i}`,
        `${i} `.padEnd(80, 'x'),
        `${i} b c d e f g h i j`,
        `${i} `.padEnd(79, 'x').concat('😀'),
      ];
      const fate = chance < 0.7 ? 'made' : chance < 0.95 ? 'fails' : 'lost';
      return { text: good[below(good.length)] as string, fate };
    });
  });
}

describe('300 generated lists', () => {
  const lists = generate(300);

  it('mix good, bad, failing and lost texts', () => {
    const fates = lists.map((list) => new Set(list.map(({ fate }) => fate)));
    expect(fates.filter(({ size }) => size >= 3).length).toBeGreaterThan(100);
    expect(fates.filter((one) => one.size === 1 && one.has('not sent')).length).toBeGreaterThan(20);
  });

  it.each(SIDES.map((side) => [side.name, side] as const))(
    '%s puts every id and error on its own input',
    (_name, side) => {
      for (const list of lists) {
        const texts = list.map(({ text }) => text);
        const sent = list.flatMap((one, input) =>
          one.fate === 'not sent' ? [] : [{ ...one, input }],
        );
        const body = side.build(texts);
        if (sent.length === 0) {
          expect(body).toHaveProperty('query');
        } else {
          const operations = body.operations as { create: { keyword: { text: string } } }[];
          expect(body.partialFailure).toBe(true);
          expect(operations.map(({ create }) => create.keyword.text)).toEqual(
            sent.map(({ text }) => text),
          );
        }

        // Google counts what was sent; the number of the input stands in the id and the message.
        const errors = sent.flatMap(({ fate, input }, index) =>
          fate === 'fails' ? [{ ...failure(index), message: `Input ${input}` }] : [],
        );
        const results = sent.map(({ fate, input }) =>
          fate === 'made' ? criterion(side, 1000 + input) : {},
        );
        const json = { ...(errors.length > 0 ? partial(...errors.reverse()) : {}), results };
        const entries = entriesOf(side.parse(texts, answered(json)));

        expect(entries.map(({ text }) => text)).toEqual(texts);
        entries.forEach(({ id, error }, input) => {
          const fate = list[input]?.fate;
          if (side.name === 'createKeywords') {
            expect(id).toBe(fate === 'made' ? `222~${1000 + input}` : null);
          }
          if (fate === 'made') expect(error).toBeNull();
          if (fate === 'fails') {
            expect(error).toMatchObject({ message: `Input ${input}`, outcome: 'not_applied' });
          }
          if (fate === 'lost') expect(error).toMatchObject(NO_ANSWER);
          if (fate === 'not sent') expect(error).toMatchObject(NOT_VALID);
        });
      }
    },
  );
});
