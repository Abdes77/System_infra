// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { campaignRequest } from '../src/request.ts';
import {
  createConversion,
  listConversions,
  MAX_RESULTS,
  RESULT_NOTES,
  sendResults,
} from '../src/results.ts';
import type {
  SendResultsInput,
  WireContext,
  WireRequest,
  WireResponse,
  WireResult,
} from '../src/wire.ts';
import { BASE_CONTEXT, refusalProblems, runFixtures } from './fixtures.ts';
import { plainForms, plainFound } from './plain.ts';

runFixtures('listConversions', listConversions, accountOf);
runFixtures('createConversion', createConversion, accountOf);
runFixtures('sendResults', sendResults, accountOf);

const result = (changes: Partial<WireResult> = {}): WireResult => ({
  key: 'result-1',
  kind: 'won',
  at: '2027-01-04T14:00:00Z',
  valueMinor: 90_000,
  currency: 'USD',
  clickIds: { msclkid: '00000000000000000000000000000a01' },
  platformLeadId: null,
  email: null,
  phone: null,
  consent: 'granted',
  ...changes,
});
const inputOf = (...results: WireResult[]): SendResultsInput => ({
  conversionId: 'Won deals',
  results,
});
const answered = (json: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(json)),
});
const partial = (Index: number | null, Message: string, more: object = {}) => ({
  Index,
  Code: 5604,
  ErrorCode: 'OfflineConversionMicrosoftClickIdInvalid',
  Message,
  Type: 'BatchError',
  ...more,
});
const DONE = answered({ PartialErrors: [] });

const entriesOf = (request: WireRequest): Record<string, unknown>[] =>
  JSON.parse(request.body as string).OfflineConversions;
const sentFor = (one: WireResult, ctx: WireContext = BASE_CONTEXT) =>
  entriesOf(sendResults.build(ctx, inputOf(one)));

function errorsOf(input: SendResultsInput, response: WireResponse, ctx = BASE_CONTEXT) {
  const answer = sendResults.parse(ctx, input, response);
  if (!answer.ok) throw new Error('sendResults always answers ok');
  expect(answer.value.map(({ key }) => key)).toEqual(input.results.map(({ key }) => key));
  return answer.value.map(({ error }) => error);
}

/** The code of the wire's refusal of one result, which then is not in the request either. */
function refusedFor(changes: Partial<WireResult>, ctx: WireContext = BASE_CONTEXT): string | null {
  const one = result(changes);
  const [error] = errorsOf(inputOf(one), DONE, ctx);
  expect(sentFor(one, ctx)).toHaveLength(error ? 0 : 1);
  if (error) expect(error).toMatchObject({ class: 'invalid', outcome: 'not_applied' });
  return error?.code ?? null;
}

const refuses = (code: string, field: string | null, run: () => unknown) =>
  expect(refusalProblems({ code, field }, run)).toEqual([]);

describe('goals', () => {
  const make = (name: string, kind: 'won' | 'qualified' = 'won', ctx = BASE_CONTEXT) =>
    createConversion.build(ctx, { name, kind });

  it('refuses a name of white space, with a control character or with half a pair', () => {
    refuses('missing_field', 'name', () => make('  '));
    for (const name of ['Won\ndeals', 'Won\u0000', 'Won \ud83d']) {
      refuses('bad_name', 'name', () => make(name));
      refuses('bad_name', 'conversionId', () =>
        sendResults.build(BASE_CONTEXT, { conversionId: name, results: [] }),
      );
    }
    expect(JSON.parse(make('Won \ud83d\ude00').body as string).ConversionGoals[0].Name).toBe(
      'Won \ud83d\ude00',
    );
  });

  it('refuses a goal for lost customers and a currency that is none', () => {
    refuses('not_supported', 'kind', () => make('Lost', 'lost' as never));
    refuses('bad_currency', 'currency', () =>
      make('Won', 'won', { ...BASE_CONTEXT, currency: '' }),
    );
  });

  it('answers with the name that was sent, never with the number', () => {
    const body = answered({ ConversionGoalIds: [9000000901], PartialErrors: [] });
    const made = createConversion.parse(BASE_CONTEXT, { name: 'Won', kind: 'won' }, body);
    expect(made).toEqual({ ok: true, value: { id: 'Won' } });
  });

  it('does not read a list with something else than goals in it', () => {
    const body = answered({ ConversionGoals: ['Won deals'], PartialErrors: null });
    expect(listConversions.parse(BASE_CONTEXT, { cursor: null }, body)).toMatchObject({
      ok: false,
      error: { class: 'unknown', field: 'ConversionGoals' },
    });
  });
});

describe('what the wire refuses', () => {
  it('takes only an instant that exists, written in one way', () => {
    for (const at of [
      '2027-01-04T14:00:00',
      '2027-01-04T14:00Z',
      '2027-01-04t14:00:00z',
      '2027-01-04T14:00:00.Z',
      '2027-01-04T14:00:00,5Z',
      '2027-01-04T14:00:00Z ',
      '2027-01-04T14:00:00Z\n',
      '2027-01-03T24:00:00Z',
      '2027-01-03T23:60:00Z',
      '2026-12-31T23:59:60Z',
      '2026-11-31T14:00:00Z',
      '+002027-01-04T14:00:00Z',
      '',
    ]) {
      expect(refusedFor({ at }), at).toBe('bad_time');
    }
    for (const at of [
      '2027-01-04T14:00:00.5Z',
      '2027-01-04T14:00:00.05Z',
      '2026-12-31T00:00:00Z',
    ]) {
      expect(sentFor(result({ at }))[0]?.ConversionTime).toBe(at);
    }
  });

  it('draws both limits of the time to the millisecond', () => {
    const ctx = { ...BASE_CONTEXT, now: '2027-01-04T15:00:00.250Z' };
    expect(refusedFor({ at: '2026-10-06T15:00:00.249Z' }, ctx)).toBe('too_old');
    expect(refusedFor({ at: '2026-10-06T15:00:00.25Z' }, ctx)).toBeNull();
    expect(refusedFor({ at: '2027-01-04T15:00:00.250Z' }, ctx)).toBeNull();
    expect(refusedFor({ at: '2027-01-04T15:00:00.251Z' }, ctx)).toBe('in_future');
  });

  it('refuses the whole call without a present time, and parse still does not throw', () => {
    // Two that go out and two that never do: with such a `now` nobody can tell them apart.
    const input = inputOf(
      result(),
      result({ key: 'b', consent: 'unknown' }),
      result({ key: 'c', at: 'yesterday' }),
      result({ key: 'd' }),
    );
    const throwing = {
      toString() {
        throw new Error('no text');
      },
    };
    const texts = ['now', '', '2027-01-04', '2027-02-30T14:00:00Z'];
    const others = [undefined, null, 5, 5n, true, [], ['2027-01-04T15:00:00Z'], {}, throwing];
    const odd = [Symbol('now'), Object.create(null), new Date(0), () => 1];
    // Reads like an instant, and is no text.
    const boxed = new String('2027-01-04T15:00:00Z');
    for (const now of [...texts, ...others, ...odd, boxed]) {
      const ctx = { ...BASE_CONTEXT, now } as unknown as WireContext;
      refuses('bad_time', 'now', () => sendResults.build(ctx, input));
      for (const response of [DONE, answered({}), answered({}, 401), answered({}, 503)]) {
        expect(errorsOf(input, response, ctx)).toEqual(
          Array(4).fill({
            class: 'invalid',
            code: 'bad_time',
            message: expect.stringMatching(/^.{1,1000}$/),
            retryAfterMs: null,
            field: 'now',
            outcome: 'unknown',
          }),
        );
      }
    }
  });

  it('refuses a time that is no text', () => {
    for (const at of [Symbol('at'), null, 5, ['2027-01-04T14:00:00Z']]) {
      expect(refusedFor({ at: at as never })).toBe('bad_time');
    }
  });

  it('names the first reason in the settled order', () => {
    const wrong: [string, Partial<WireResult>][] = [
      ['no_consent', { consent: 'unknown' }],
      ['not_supported', { kind: 'lost' }],
      ['bad_time', { at: 'yesterday' }],
      ['bad_value', { valueMinor: -1 }],
      ['currency_mismatch', { currency: 'EUR' }],
      ['no_match_key', { clickIds: { gclid: 'example-gclid' } }],
    ];
    wrong.forEach(([code], i) => {
      // A value below zero hides the currency, so all reasons from this one on are put together.
      const changes = Object.assign({}, ...wrong.slice(i).map(([, change]) => change));
      expect(refusedFor(changes)).toBe(code);
    });
    for (const [code, at] of [
      ['too_old', '2026-01-01T00:00:00Z'],
      ['in_future', '2028-01-01T00:00:00Z'],
    ] as const) {
      expect(refusedFor({ at, valueMinor: -1, currency: null, clickIds: {} })).toBe(code);
    }
  });

  it('refuses a consent and a kind it does not know', () => {
    expect(refusedFor({ consent: 'yes' as never })).toBe('no_consent');
    expect(refusedFor({ kind: 'open' as never })).toBe('not_supported');
  });

  it('refuses a value that no number can carry exactly, or in a currency that is none', () => {
    for (const valueMinor of [Number.NaN, Number.POSITIVE_INFINITY, 1.5, Number.MAX_SAFE_INTEGER]) {
      expect(refusedFor({ valueMinor })).toBe('bad_value');
    }
    expect(refusedFor({ currency: 'usd' })).toBe('currency_mismatch');
    // A context whose digits or currency are none holds for all results: the whole call is refused.
    const input = inputOf(result({ currency: 'usd' }));
    refuses('bad_currency', 'currencyDigits', () =>
      sendResults.build({ ...BASE_CONTEXT, currencyDigits: Number.NaN }, input),
    );
    refuses('bad_currency', 'currency', () =>
      sendResults.build({ ...BASE_CONTEXT, currency: 'usd' }, input),
    );
  });

  it('takes a click id of 1 to 64 letters, digits, - and _', () => {
    for (const msclkid of ['a', 'A-b_9', 'a'.repeat(64)]) {
      expect(sentFor(result({ clickIds: { msclkid } }))[0]?.MicrosoftClickId).toBe(msclkid);
    }
    for (const msclkid of ['', 'a'.repeat(65), 'a b', 'a\n', '\u00e9', 'jo@example.com']) {
      expect(refusedFor({ clickIds: { msclkid } })).toBe('no_match_key');
      const [entry] = sentFor(result({ clickIds: { msclkid }, phone: '+12025550142' }));
      expect(entry).not.toHaveProperty('MicrosoftClickId');
    }
  });

  it('answers an empty input with an empty list', () => {
    expect(entriesOf(sendResults.build(BASE_CONTEXT, inputOf()))).toEqual([]);
    expect(errorsOf(inputOf(), DONE)).toEqual([]);
  });
});

describe('the answer to the results', () => {
  const three = inputOf(
    result({ key: 'a' }),
    result({ key: 'b', consent: 'unknown' }),
    result({ key: 'c' }),
    result({ key: 'd', kind: 'lost' }),
    result({ key: 'e' }),
  );
  const codes = (response: WireResponse) => errorsOf(three, response).map((e) => e?.code ?? null);

  it('puts each error on its entry, whatever its place in the list', () => {
    const errors = [partial(2, 'Third.'), partial(0, 'First.', { Code: 5607, ErrorCode: null })];
    expect(codes(answered({ PartialErrors: errors }))).toEqual([
      '5607',
      'no_consent',
      null,
      'not_supported',
      '5604',
    ]);
  });

  it('puts an error whose index is no place in the list on every sent entry', () => {
    for (const Index of [3, -1, null, 'x']) {
      const body = { PartialErrors: [partial(null, 'No.', { Index })] };
      expect(codes(answered(body))).toEqual([
        '5604',
        'no_consent',
        '5604',
        'not_supported',
        '5604',
      ]);
    }
  });

  it('says for every sent entry how long to wait after too many calls', () => {
    const response = { ...answered({}, 429), headers: { 'retry-after': '7' } };
    const [first, refused, second] = errorsOf(three, response);
    expect(first).toMatchObject({ class: 'rate', retryAfterMs: 7000 });
    expect(refused).toMatchObject({ code: 'no_consent', retryAfterMs: null });
    expect(second).toEqual(first);
  });

  it('has only the refusals when nothing was sent, whatever the answer', () => {
    const input = inputOf(result({ consent: 'unknown' }), result({ kind: 'lost' }));
    const responses = [DONE, answered({}), answered({ PartialErrors: [partial(0, 'x')] })];
    for (const response of [...responses, answered({}, 401), answered(null, 503)]) {
      expect(errorsOf(input, response).map((e) => e?.code)).toEqual([
        'no_consent',
        'not_supported',
      ]);
    }
  });
});

// ---------- plain values ----------

/** The same numbers at every run. */
function generator(seed: number) {
  let state = seed;
  const next = (below: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * below);
  };
  return { next, pick: <T>(list: readonly T[]): T => list[next(list.length)] as T };
}

function generated(seed: number): WireResult[] {
  const { next, pick } = generator(seed);
  return Array.from({ length: 12 }, (_, i) => {
    const name = `${pick(['Jo', 'ANNA', 'li', 'J\u00f6rg'])}${pick(['', '.', '_'])}Ex${next(100_000)}`;
    const last = String(next(100)).padStart(2, '0');
    return result({
      key: `result-${i}`,
      kind: pick(['won', 'won', 'qualified', 'lost']),
      consent: pick(['granted', 'granted', 'granted', 'unknown']),
      at: pick(['2027-01-04T14:00:00Z', '2027-01-04T14:00:00Z', 'yesterday']),
      clickIds: pick([{}, { msclkid: `00000000000000000000000000000a${last}` }]),
      email: pick([
        null,
        `${name}@example.com`,
        ` ${name}+news@Shop.Example.com\t`,
        `${name} @example.com`,
        `${name}.example.com`,
      ]),
      phone: pick([
        null,
        `+120255501${last}`,
        ` +1 (202) 555-01${last}`,
        `(202) 555-01${last}`,
        `+1/202/555/01${last}`,
      ]),
    });
  });
}

function thrownText(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    const { message, stack, cause } = error as TypeError;
    return `${message}\n${stack}\n${JSON.stringify(cause)}`;
  }
  throw new Error('nothing was refused');
}

describe('plain values', () => {
  it.each([
    [1, 2],
    [3, 4],
    [5, 6],
    [7, 8],
    [9, 10],
    [11, 12],
    [13, 14],
    [15, 16],
  ])('stand in no request, error or refusal, in any spelling (inputs %i and %i)', (...seeds) => {
    let entries = 0;
    let echoes = 0;
    for (const input of seeds.map((seed) => inputOf(...generated(seed)))) {
      const forms = input.results.flatMap(plainForms);
      const request = sendResults.build(BASE_CONTEXT, input);
      const { length } = entriesOf(request);
      entries += length;
      // The text of the body too as its reader sees it, without the escapes of JSON.
      const texts = [
        JSON.stringify(request),
        request.body as string,
        ...entriesOf(request).flatMap((entry) => Object.values(entry).map(String)),
      ];
      // Microsoft repeats a value in every text it writes, on the right entry and on others.
      const errors = forms.map((form, i) =>
        partial(length === 0 ? null : i % length, `Wrong: "${form}".`, {
          FieldPath: `Rows/${form}`,
          ...(i % 3 === 0 ? { Code: null, ErrorCode: `Bad ${form}` } : {}),
        }),
      );
      const faults = forms.slice(0, 3).map((form) => ({
        Type: 'ApiFaultDetail',
        OperationErrors: [
          { Code: 5600, Message: `${'wrong '.repeat(164)} ${form}`, Location: form },
        ],
      }));
      const responses = [
        // One error for each entry at a time: of two on the same entry only the first counts.
        ...errors.flatMap((_, i) =>
          i % Math.max(length, 1) === 0
            ? [answered({ PartialErrors: errors.slice(i, i + Math.max(length, 1)) })]
            : [],
        ),
        ...faults.map((fault) => answered(fault, 400)),
      ];
      for (const response of responses) {
        for (const error of errorsOf(input, response)) {
          if (error === null) continue;
          echoes += 1;
          expect(error.message).not.toBe('');
          texts.push(error.message, error.code, error.field ?? '');
        }
      }
      for (const run of [
        () => sendResults.build(BASE_CONTEXT, { ...input, conversionId: '' }),
        () => sendResults.build({ ...BASE_CONTEXT, now: '' }, input),
        () =>
          sendResults.build(BASE_CONTEXT, {
            ...input,
            results: Array(MAX_RESULTS + 1).fill(input.results[0]),
          }),
      ]) {
        texts.push(thrownText(run));
      }
      expect(plainFound([...new Set(texts)], forms)).toEqual([]);
    }
    // The search looked at something.
    expect(entries).toBeGreaterThan(5);
    expect(echoes).toBeGreaterThan(100);
  });

  it('are found by this search where they do stand', () => {
    const one = result({ email: ' Jo@Example.com', phone: '+12025550142' });
    for (const text of ['x jo@example.com', 'q=Jo%40Example.com', 'Kjo %2B12025550142']) {
      expect(plainFound([text], plainForms(one))).not.toEqual([]);
    }
  });

  it('and their hashes are cut out of an error, and nothing else', () => {
    const one = result({ email: 'Jo@Example.com', phone: '+12025550142' });
    const [entry] = sentFor(one);
    const response = (Message: string, more = {}) =>
      answered({ PartialErrors: [partial(0, Message, more)] });
    const say = (Message: string, more = {}) => errorsOf(inputOf(one), response(Message, more))[0];

    expect(say(`Hash ${entry?.HashedEmailAddress} of jo@example.com is bad.`)).toMatchObject({
      code: '5604',
      class: 'invalid',
      message: 'Hash  of  is bad.',
    });
    expect(say(`${entry?.HashedPhoneNumber}`)?.message).toMatch(/^Microsoft's message held/);
    expect(say('No.', { FieldPath: '+12025550142' })?.field).toBeNull();
    expect(say('No.', { FieldPath: 'OfflineConversions[0]' })?.field).toBe('OfflineConversions[0]');
    expect(say('No.', { Code: null, ErrorCode: 'jo@example.com' })?.code).toBe('withheld');
  });

  it('leave no beginning in a message that quotes a shortened code', () => {
    const one = result({ email: 'Jo.Example@Example.com' });
    const hash = sentFor(one)[0]?.HashedEmailAddress as string;
    for (const [value, start] of [
      ['Jo.Example@Example.com', 'Jo.Example@Ex'],
      [hash, hash.slice(0, 13)],
    ] as const) {
      // 100 characters of a name are read, so 13 of the value.
      const ErrorCode = `${'Bad '.repeat(21)}(: ${value}`;
      const response = answered({ PartialErrors: [partial(0, '', { Code: null, ErrorCode })] });
      const [error] = errorsOf(inputOf(one), response);
      expect(error?.code).toMatch(/^(Bad ){21}\(:$/);
      expect(error?.message).toContain(error?.code);
      expect(error?.message).not.toContain(start);
    }
  });

  it('leave no beginning in a shortened message that also quotes the code', () => {
    const one = result({ email: 'Jo.Example@Example.com' });
    const ErrorCode = 'Bad Jo.Example@Example.com';
    const Message = `${ErrorCode} ${'wrong '.repeat(160)}Jo.Example@Example.com`;
    const response = answered({ PartialErrors: [partial(0, Message, { Code: null, ErrorCode })] });
    const [error] = errorsOf(inputOf(one), response);
    expect(error?.code).toBe('Bad');
    expect(error?.message).toMatch(/^Bad +(wrong ?){160}$/);
  });

  it('that are no real values do not take a code away', () => {
    const one = result({ email: 'no', phone: '5604' });
    const response = answered({ PartialErrors: [partial(0, 'Not known.')] });
    expect(errorsOf(inputOf(one), response)[0]).toMatchObject({
      code: '5604',
      message: 'Not known.',
    });
  });
});

// ---------- how many ----------

describe('how many go at once', () => {
  const PATH = 'OfflineConversions/Apply';
  // The most digits a number carries exactly, with a point: 17 characters.
  const longest = result({
    at: '2027-01-04T14:00:00.123Z',
    valueMinor: 7_036_874_417_766_399,
    clickIds: { msclkid: 'a'.repeat(64) },
    email: 'jo@example.com',
    phone: '+12025550142',
  });
  const many = (count: number, letter: string): SendResultsInput => ({
    conversionId: letter.repeat(100),
    results: Array.from({ length: count }, (_, i) => ({ ...longest, key: `result-${i}` })),
  });
  /** The finished request with more entries than `sendResults` itself takes. */
  function requestWith(count: number, letter: string): WireRequest {
    const [entry] = entriesOf(sendResults.build(BASE_CONTEXT, many(1, letter)));
    const body = { OfflineConversions: Array(count).fill(entry) };
    return campaignRequest(BASE_CONTEXT, 'POST', PATH, body);
  }
  const bytes = (request: WireRequest) => new TextEncoder().encode(request.body as string).length;

  it('maxResults is measured: the longest entries fit, 50 more do not', () => {
    const input = many(MAX_RESULTS, '\u20ac');
    const request = sendResults.build(BASE_CONTEXT, input);
    const entries = entriesOf(request);
    expect(entries).toHaveLength(MAX_RESULTS);
    expect(entries[0]).toEqual({
      ConversionName: '\u20ac'.repeat(100),
      ConversionTime: '2027-01-04T14:00:00.123Z',
      MicrosoftClickId: 'a'.repeat(64),
      ConversionValue: 70_368_744_177_663.99,
      ConversionCurrencyCode: 'USD',
      HashedEmailAddress: expect.stringMatching(/^[0-9a-f]{64}$/),
      HashedPhoneNumber: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(bytes(request)).toBeLessThanOrEqual(262_144);
    expect(request).toEqual(requestWith(MAX_RESULTS, '\u20ac'));
    expect(MAX_RESULTS % 50).toBe(0);
    refuses('too_large', null, () => requestWith(MAX_RESULTS + 50, '\u20ac'));
  });

  it('no name or value the wire accepts makes a longer entry', () => {
    const size = (
      letter: string,
      changes: Partial<WireResult> = {},
      [currency, currencyDigits]: readonly [string, number] = ['USD', 2],
    ) => {
      const ctx = { ...BASE_CONTEXT, currency, currencyDigits };
      const input = { conversionId: letter, results: [{ ...longest, currency, ...changes }] };
      return bytes(sendResults.build(ctx, input));
    };
    const most = size('\u20ac'.repeat(100));
    for (const name of ['"', '\\', '\u2028', '\ufffd', '\ud83d\ude00', '\u007e']) {
      expect(
        size(`a${name.repeat(Math.floor(99 / name.length))}`),
        JSON.stringify(name),
      ).toBeLessThanOrEqual(most);
    }
    // No currency has one digit.
    for (const pair of [
      ['JPY', 0],
      ['USD', 2],
      ['KWD', 3],
      ['CLF', 4],
    ] as const) {
      for (const valueMinor of [0, 1, 1111, 7_036_874_417_766_399, 1_234_567_890_123_457]) {
        const length = size('\u20ac'.repeat(100), { valueMinor }, pair);
        expect(length, `${valueMinor} ${pair}`).toBeLessThanOrEqual(most);
      }
    }
  });

  it('refuses one more, also when it would not be sent', () => {
    const { conversionId, results } = many(MAX_RESULTS + 1, 'a');
    refuses('too_many', 'results', () =>
      sendResults.build(BASE_CONTEXT, { conversionId, results }),
    );
    const none = results.map((r) => ({ ...r, consent: 'unknown' as const }));
    refuses('too_many', 'results', () =>
      sendResults.build(BASE_CONTEXT, { conversionId, results: none }),
    );
  });

  it('the note names the number, its test and how many plain entries would fit', () => {
    const note = RESULT_NOTES.sendResults?.note ?? '';
    expect(note).toContain(`At most ${MAX_RESULTS} results`);
    expect(note).toContain('maxResults is measured: the longest entries fit, 50 more do not');
    const plain = Number(/plain ASCII ([0-9]+) of the longest/.exec(note)?.[1]);
    expect(bytes(requestWith(plain, 'a'))).toBeLessThanOrEqual(262_144);
    refuses('too_large', null, () => requestWith(plain + 1, 'a'));
  });
});

describe('the notes of the results', () => {
  it('are one for each operation and say what a caller must know', () => {
    expect(Object.keys(RESULT_NOTES)).toEqual([
      'listConversions',
      'createConversion',
      'sendResults',
    ]);
    expect(RESULT_NOTES.createConversion?.note).toContain('unique in the whole customer');
    expect(RESULT_NOTES.listConversions?.note).toContain('IsEnhancedConversionsEnabled');
    for (const text of [
      'same ctx (its now)',
      'class auth and rate included',
      '5615',
      'outcome unknown',
      'MSCLKIDAutoTaggingEnabled',
      "goal's own value",
      'another person',
    ]) {
      expect(RESULT_NOTES.sendResults?.note).toContain(text);
    }
  });
});

it('a goal whose kind or status cannot be read is not passed over', () => {
  const goal = { Name: 'Won deals', Type: 'OfflineConversion', Status: 'Active' };
  for (const change of [{ Type: null }, { Status: undefined }]) {
    const body = answered({ ConversionGoals: [{ ...goal, ...change }] });
    expect(listConversions.parse(BASE_CONTEXT, { cursor: null }, body)).toMatchObject({
      ok: false,
      error: { field: 'ConversionGoals' },
    });
  }
});
