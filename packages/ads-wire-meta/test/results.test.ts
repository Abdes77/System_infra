// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MAX_RESULTS } from '../src/constants.ts';
import { hashEmail, hashPhone } from '../src/hash.ts';
import { createConversion, listConversions, sendResults } from '../src/results.ts';
import type { SendResultsInput, WireResult } from '../src/wire.ts';
import { errorOf, expectSturdy, goodOf, queryOf, respond, unreadable } from './answer.ts';
import { brokenAnswers, FAKE_TOKEN, seeded } from './broken.ts';
import { defaultContext as ctx } from './conformance/context.ts';
import { bodyOf } from './create-inputs.ts';

const LEAD = '12345678901234567';
const FBCLID = 'IwAR0ExampleAbCdEf-GhIjKl_123';
const HOUR = 3_600_000;
const NOW = Date.parse(ctx.now);
const LIMIT = (7 * 24 - 1) * HOUR;

const result = (more: Partial<WireResult> = {}): WireResult => ({
  key: 'result:1',
  kind: 'won',
  at: '2026-12-20T15:30:00.000Z',
  valueMinor: null,
  currency: null,
  clickIds: {},
  platformLeadId: null,
  email: 'ana@example.com',
  phone: null,
  consent: 'granted',
  ...more,
});
const input = (...results: WireResult[]): SendResultsInput => ({
  conversionId: '7700001',
  results,
});
const buildAll = (...results: WireResult[]) => sendResults.build(ctx, input(...results));

interface Event {
  event_name: string;
  event_time: number;
  event_id: string;
  action_source: string;
  user_data: Record<string, unknown>;
  custom_data?: Record<string, unknown>;
}
const eventsOf = (...results: WireResult[]) => bodyOf(buildAll(...results)).data as Event[];
/** The only event of a request for one result. */
function eventOf(more: Partial<WireResult>): Event {
  const [event, ...rest] = eventsOf(result(more));
  if (event === undefined || rest.length > 0) throw new Error('not exactly one event');
  return event;
}
const answersOf = (results: WireResult[], body: unknown, status = 200) =>
  goodOf(sendResults.parse(ctx, input(...results), respond(body, status)));
/** What comes back for one result that Meta never saw; null when it was sent. */
const refusalOf = (more: Partial<WireResult>) => {
  const [answer] = answersOf([result(more)], { events_received: 1 });
  return answer?.error ?? null;
};

describe('what is sent for a result', () => {
  it.each([
    ['qualified', 'qualified'],
    ['won', 'converted'],
    ['lost', 'lost'],
  ] as const)('results-table: %s with a lead id is %s', (kind, name) => {
    const event = eventOf({ kind, platformLeadId: LEAD, email: null });
    expect(event).toMatchObject({
      event_name: name,
      event_time: Date.parse('2026-12-20T15:30:00Z') / 1000,
      event_id: 'result:1',
      action_source: 'system_generated',
      custom_data: { event_source: 'crm', lead_event_source: 'ERP' },
    });
  });

  it('results-table: a won lead with a value has both', () => {
    const event = eventOf({ platformLeadId: LEAD, valueMinor: 1250, currency: 'USD' });
    expect(event.event_name).toBe('converted');
    expect(event.custom_data).toEqual({
      event_source: 'crm',
      lead_event_source: 'ERP',
      value: '12.50',
      currency: 'USD',
    });
  });

  it('results-table: without a lead id qualified is Lead and never has a value', () => {
    const event = eventOf({ kind: 'qualified', valueMinor: 1250, currency: 'USD' });
    expect(event).toMatchObject({ event_name: 'Lead', action_source: 'other' });
    expect(event).not.toHaveProperty('custom_data');
  });

  it('results-table: without a lead id won is Purchase with its value, else won', () => {
    expect(eventOf({ valueMinor: 1250, currency: 'USD' })).toMatchObject({
      event_name: 'Purchase',
      action_source: 'other',
      custom_data: { value: '12.50', currency: 'USD' },
    });
    const bare = eventOf({});
    expect(bare).toMatchObject({ event_name: 'won', action_source: 'other' });
    expect(bare).not.toHaveProperty('custom_data');
  });

  it('results-table: without a lead id lost is refused', () => {
    expect(eventsOf(result({ kind: 'lost' }))).toEqual([]);
    expect(refusalOf({ kind: 'lost' })).toMatchObject({ class: 'invalid', code: 'not_supported' });
  });

  it.each(['123456789012345', '9007199254740993', '99999999999999999'])(
    'results-table: the lead id %s stands bare in the body, every digit right',
    (platformLeadId) => {
      const { body } = buildAll(result({ platformLeadId }));
      expect(body).toContain(`"lead_id":${platformLeadId},`);
    },
  );

  it('results-table: a result of unknown consent is sent', () => {
    expect(eventsOf(result({ consent: 'unknown' }))).toHaveLength(1);
  });
});

describe('the value of a result', () => {
  it.each([
    [1250, 'USD', '12.50'],
    [5, 'USD', '0.05'],
    [1250, 'JPY', '1250'],
    [1250, 'HUF', '1250'],
    [1250, 'JOD', '1.250'],
    [Number.MAX_SAFE_INTEGER, 'EUR', '90071992547409.91'],
    // Known to us, and Meta lists them for no ad account.
    [1250, 'GEL', '12.50'],
    [1250, 'KZT', '12.50'],
    [1250, 'MAD', '12.50'],
  ])('results-value: %i in %s is %s, whatever the account has', (valueMinor, currency, value) => {
    for (const [own, currencyDigits] of [
      ['USD', 2],
      ['JPY', 0],
      ['JOD', 3],
    ] as const) {
      const request = sendResults.build(
        { ...ctx, currency: own, currencyDigits },
        input(result({ valueMinor, currency })),
      );
      const [event] = bodyOf(request).data as Event[];
      expect(event?.custom_data).toEqual({ value, currency });
    }
  });

  it('results-value: 0 counts as no value, with or without a currency', () => {
    for (const currency of ['USD', null]) {
      const event = eventOf({ valueMinor: 0, currency });
      expect(event.event_name).toBe('won');
      expect(event).not.toHaveProperty('custom_data');
    }
  });
});

describe('the age of a result', () => {
  const at = (age: number) => ({ at: new Date(NOW - age).toISOString() });

  it('results-age: one second under 7 days minus 1 hour is sent, exactly that age is not', () => {
    expect(eventsOf(result(at(LIMIT - 1000)))).toHaveLength(1);
    expect(refusalOf(at(LIMIT - 1000))).toBeNull();
    for (const age of [LIMIT, LIMIT + 1000, 400 * 24 * HOUR]) {
      expect(eventsOf(result(at(age)))).toEqual([]);
      expect(refusalOf(at(age))).toMatchObject({ class: 'invalid', code: 'too_old' });
    }
  });

  it('results-age: now is sent, the future is not', () => {
    expect(eventsOf(result(at(0)))).toHaveLength(1);
    expect(eventsOf(result(at(-1)))).toEqual([]);
    expect(refusalOf(at(-1))).toMatchObject({ class: 'invalid', code: 'in_future' });
  });

  it('results-age: a time with an offset is read as the same instant', () => {
    const event = eventOf({ at: '2026-12-20T10:30:00.900-05:00' });
    expect(event.event_time).toBe(Date.parse('2026-12-20T15:30:00Z') / 1000);
  });
});

describe('a result that is refused', () => {
  const BAD: [string, Partial<WireResult>, string][] = [
    ['an unknown currency', { valueMinor: 100, currency: 'EURO' }, 'bad_currency'],
    ['a currency in small letters', { valueMinor: 100, currency: 'usd' }, 'bad_currency'],
    ['a currency we do not know', { valueMinor: 100, currency: 'BGN' }, 'bad_currency'],
    ['a prototype name as currency', { valueMinor: 1, currency: 'constructor' }, 'bad_currency'],
    ['a value without a currency', { valueMinor: 100, currency: null }, 'bad_currency'],
    ['a bad currency without a value', { currency: '' }, 'bad_currency'],
    ['a value below 0', { valueMinor: -1, currency: 'USD' }, 'bad_value'],
    ['a value with a fraction', { valueMinor: 12.5, currency: 'USD' }, 'bad_value'],
    ['a value that is no number', { valueMinor: Number.NaN, currency: 'USD' }, 'bad_value'],
    ['a value beyond the safe ones', { valueMinor: 2 ** 53, currency: 'USD' }, 'bad_value'],
    ['no time', { at: '' }, 'bad_time'],
    ['a day that does not exist', { at: '2026-02-30T10:00:00Z' }, 'bad_time'],
    ['a time without a zone', { at: '2026-12-20T15:30:00' }, 'bad_time'],
    ['a lead id of 14 digits', { platformLeadId: '12345678901234' }, 'bad_lead_id'],
    ['a lead id of 18 digits', { platformLeadId: '123456789012345678' }, 'bad_lead_id'],
    ['an empty lead id', { platformLeadId: '' }, 'bad_lead_id'],
    ['a lead id that starts with 0', { platformLeadId: '01234567890123456' }, 'bad_lead_id'],
    ['a lead id with a letter', { platformLeadId: 'l:123456789012345' }, 'bad_lead_id'],
    ['no identifier', { email: null }, 'no_identifier'],
    ['an e-mail that is none', { email: 'none' }, 'no_identifier'],
    ['a phone without +', { email: null, phone: '(202) 555-0143' }, 'no_identifier'],
    ['a click id of Google', { email: null, clickIds: { gclid: 'Abc' } }, 'no_identifier'],
    ['only digits as click id', { email: null, clickIds: { fbclid: '1234' } }, 'no_identifier'],
  ];

  it.each(BAD)('results-refused: %s refuses only that result', (_, more, code) => {
    const results = [
      result({ key: 'first' }),
      result({ key: 'bad', ...more }),
      result({ key: 'last' }),
    ];
    expect(eventsOf(...results).map(({ event_id }) => event_id)).toEqual(['first', 'last']);
    expect(answersOf(results, { events_received: 2 })).toEqual([
      { key: 'first', error: null },
      { key: 'bad', error: expect.objectContaining({ class: 'invalid', code }) },
      { key: 'last', error: null },
    ]);
  });

  it('results-refused: all kinds of them together stand in input order, none in the body', () => {
    const results = BAD.map(([, more], i) => result({ ...more, key: `bad-${i}` }));
    expect(buildAll(...results).body).toBe('{"data":[]}');
    const answers = answersOf(results, { events_received: 0 });
    expect(answers.map(({ key }) => key)).toEqual(results.map(({ key }) => key));
    expect(answers.map(({ error }) => error?.code)).toEqual(BAD.map(([, , code]) => code));
    for (const { error } of answers) expect(error?.outcome).toBe('not_applied');
  });

  it('results-refused: a phone without + is not hashed, the e-mail beside it is', () => {
    expect(eventOf({ phone: '(202) 555-0143' }).user_data).toEqual({
      em: hashEmail('ana@example.com'),
    });
  });

  it('results-refused: a refused result keeps its own error when Meta refuses the request', () => {
    const error = { code: 190, message: 'Expired' };
    const answers = answersOf([result({ kind: 'lost' }), result()], { error }, 401);
    expect(answers.map((answer) => answer.error?.code)).toEqual(['not_supported', '190']);
  });
});

describe('an input that breaks the contract', () => {
  it.each([
    ['empty', ''],
    ['too long', 'k'.repeat(101)],
    ['with a blank', 'a b'],
    ['with an e-mail', 'ana@example.com'],
    ['with a line break at the end', 'abc\n'],
    ['with letters beyond Latin', 'ключ'],
  ])('results-throws: a key %s', (_, key) => {
    expect(() => buildAll(result(), result({ key }))).toThrow(TypeError);
  });

  it('results-throws: a key that holds the phone number of its result', () => {
    const phone = '+1 (202) 555-0143';
    for (const key of ['won:12025550143', 'won:202-555-0143', '1.202.555.0143']) {
      expect(() => buildAll(result({ key, phone }))).toThrow(TypeError);
    }
  });

  it('results-throws: the longest key and all its signs pass, also twice', () => {
    const key = 'aZ09_:.-'.repeat(13).slice(0, 100);
    expect(eventsOf(result({ key }), result({ key })).map((e) => e.event_id)).toEqual([key, key]);
  });

  it('results-throws: a key is refused also on a result that is not sent', () => {
    expect(() => buildAll(result({ kind: 'lost', key: '' }))).toThrow(TypeError);
  });

  it('results-throws: no result at all is an empty request', () => {
    expect(buildAll().body).toBe('{"data":[]}');
    expect(answersOf([], { events_received: 0 })).toEqual([]);
  });
});

describe('the click id', () => {
  const fbcOf = (fbclid: string, more: Partial<WireResult> = {}) =>
    eventOf({ clickIds: { fbclid }, ...more }).user_data.fbc;

  it('results-hash: fbc is built with the milliseconds of the result, letters unchanged', () => {
    const at = '2026-12-20T15:30:00.123Z';
    expect(fbcOf(FBCLID, { at })).toBe(`fb.1.${Date.parse(at)}.${FBCLID}`);
  });

  it.each([`fb.1.1797600000000.${FBCLID}`, `fb.2.1797600000000.${FBCLID}.AQYBAQAA`])(
    'results-hash: the ready one %s is kept',
    (ready) => {
      expect(fbcOf(ready)).toBe(ready);
    },
  );

  it.each([
    ...['', 'a b', 'a.b', 'a@b', 'é', 'a'.repeat(501), '12025550143', '202-555-0143'],
    ...['fb.', 'fb.1.x.Abc', 'fb.1.1797600000000.', 'fb.1.1797600000000.12025550143'],
    ...['fb.1.1797600000000.Abc.12025550143', `fb.1.1797600000000.${'a'.repeat(501)}`],
  ])('results-hash: %j is no click id and is left out', (fbclid) => {
    expect(eventOf({ clickIds: { fbclid } }).user_data).toEqual({
      em: hashEmail('ana@example.com'),
    });
  });

  it('results-hash: e-mail and phone stand as hashes beside lead id and click id', () => {
    const phone = '+1 (202) 555-0143';
    const { user_data } = eventOf({ platformLeadId: LEAD, phone, clickIds: { fbclid: FBCLID } });
    expect(user_data).toMatchObject({ em: hashEmail('ana@example.com'), ph: hashPhone(phone) });
    expect(Object.keys(user_data)).toEqual(['lead_id', 'em', 'ph', 'fbc']);
  });
});

describe('nothing plain leaves', () => {
  interface Person {
    email: string;
    phone: string;
    /** Every way in which the two could be recognised. */
    plain: string[];
  }
  const NAMES = ['Ana', 'JÖRG', 'Мария', 'Ελένη', 'محمد', '小明', "O'Neil", 'Zoë+shop', 'x_y'];
  const CODES = ['1', '7', '44', '49', '90', '352', '971'];
  const next = seeded(11);
  const pick = (list: readonly string[]) => list[next(list.length)] ?? '';
  const people = Array.from({ length: 500 }, (_, i): Person => {
    const address = `${pick(NAMES)}.${i}${pick(['', '+Tag', '-Z'])}@${pick(['Example', 'почта'])}.com`;
    const code = pick(CODES);
    const own = `${2 + next(8)}${String(next(1_000_000_000)).padStart(9, '0')}`;
    const spaced = `${own.slice(0, 3)}) ${own.slice(3, 6)}-${own.slice(6)}`;
    return {
      email: `${pick(['', ' ', '\t'])}${address}${pick(['', '  ', '\u200B'])}`,
      phone: `${pick(['', ' '])}+${code} (${spaced}`,
      plain: [address, address.toLowerCase(), code + own, own, spaced],
    };
  });
  const expectNothingPlain = (text: string, { plain }: Person) => {
    for (const word of plain) expect(text.includes(word)).toBe(false);
  };
  const wholeOf = (request: object) => {
    const text = JSON.stringify(request);
    return `${text}\n${decodeURIComponent(text)}`;
  };

  it('results-plain: of 500 people both are sent, and only as hashes', () => {
    for (const person of people) {
      const { email, phone } = person;
      const request = buildAll(result({ email, phone, clickIds: { fbclid: FBCLID } }));
      expectNothingPlain(wholeOf(request), person);
      const [event] = bodyOf(request).data as Event[];
      expect(event?.user_data).toMatchObject({
        em: expect.stringMatching(/^[0-9a-f]{64}$/),
        ph: expect.stringMatching(/^[0-9a-f]{64}$/),
      });
    }
  });

  it('results-plain: placed in key, click id or lead id of their own result', () => {
    for (const person of people) {
      const { email, phone, plain } = person;
      const ofPerson = (more: Partial<WireResult>) => result({ email, phone, ...more });
      const inKey = (key: string) => () => buildAll(ofPerson({ key }));
      for (const word of plain) {
        expect(inKey(word)).toThrow(TypeError);
        expect(inKey(`won:${word}`)).toThrow(TypeError);
        let said = '';
        try {
          inKey(word)();
        } catch (cause) {
          said = String(cause);
        }
        expectNothingPlain(said, person);
        const places = [
          { clickIds: { fbclid: word } },
          { clickIds: { fbclid: `Ab_${word}` } },
          { clickIds: { fbclid: `fb.1.1797600000000.Ab${word}` } },
          { platformLeadId: word },
          { platformLeadId: word.padEnd(17, '1') },
        ];
        for (const place of places) {
          expectNothingPlain(wholeOf(buildAll(ofPerson(place))), person);
          const answer = answersOf([ofPerson(place)], { events_received: 1 });
          expectNothingPlain(JSON.stringify(answer), person);
        }
      }
    }
  });

  it('results-plain: repeated by Meta in an error', () => {
    for (const person of people) {
      const { email, phone, plain } = person;
      const error = {
        code: 100,
        message: `Not hashed: ${email}, ${phone}; ${plain.join(' | ')}`,
        error_data: { blame_field_specs: [plain] },
      };
      const answers = answersOf([result({ email, phone })], { error }, 400);
      expect(answers[0]?.error).toMatchObject({ class: 'invalid', code: '100' });
      expect(answers[0]?.error?.message).toMatch(/^Not hashed: /);
      expectNothingPlain(JSON.stringify(answers), person);
    }
  });
});

describe('the size of a request', () => {
  const MAX_BYTES = 262_144;
  const longest = result({
    key: 'k'.repeat(100),
    valueMinor: Number.MAX_SAFE_INTEGER,
    currency: 'USD',
    clickIds: { fbclid: `fb.1.1797600000000.${'A'.repeat(500)}.${'A'.repeat(16)}` },
    platformLeadId: LEAD,
    email: `${'long.name'.repeat(20)}@example.com`,
    phone: '+998765432101234',
  });
  const bytes = (count: number) =>
    Buffer.byteLength(buildAll(...Array.from({ length: count }, () => longest)).body ?? '');

  it('results-size: maxResults is what fits of the longest entry, rounded down to 50', () => {
    const [event] = eventsOf(longest);
    expect(Object.keys(event?.user_data ?? {})).toEqual(['lead_id', 'em', 'ph', 'fbc']);
    expect(Object.keys(event?.custom_data ?? {})).toHaveLength(4);
    const entry = bytes(1) - bytes(0);
    // Each entry but the first has a comma before it.
    const fit = Math.floor((MAX_BYTES - bytes(0) + 1) / (entry + 1));
    expect({ entry, fit }).toEqual({ entry: 1038, fit: 252 });
    expect(MAX_RESULTS).toBe(Math.floor(fit / 50) * 50);
    expect(bytes(MAX_RESULTS)).toBeLessThanOrEqual(MAX_BYTES);
  });

  it('results-size: one more than maxResults throws, refused ones counted too', () => {
    const list = (count: number, more = {}) => Array.from({ length: count }, () => result(more));
    expect(eventsOf(...list(MAX_RESULTS))).toHaveLength(MAX_RESULTS);
    expect(() => buildAll(...list(MAX_RESULTS + 1))).toThrow(TypeError);
    expect(() => buildAll(...list(MAX_RESULTS + 1, { kind: 'lost' }))).toThrow(TypeError);
  });
});

describe('an answer to results', () => {
  const two = [result({ key: 'a' }), result({ key: 'b' })];

  it.each([
    [400, { error: { code: 100, message: 'Invalid parameter' } }, 'invalid', '100'],
    [401, { error: { code: 190, message: 'Expired' } }, 'auth', '190'],
    [200, { error: { code: 200, message: 'No right' } }, 'permission', '200'],
    [500, '<html>', 'transient', 'http_500'],
  ])('results-whole-error: status %i goes to every sent result', (status, body, kind, code) => {
    const error = expect.objectContaining({ class: kind, code, outcome: 'unknown' });
    expect(answersOf(two, body, status)).toEqual([
      { key: 'a', error },
      { key: 'b', error },
    ]);
  });

  it('results-whole-error: the message keeps to 1,000 characters when something is hidden', () => {
    const error = { code: 100, message: '@ '.repeat(500) };
    const [answer] = answersOf([result()], { error }, 400);
    expect(answer?.error?.message).toHaveLength(1_000);
    expect(answer?.error?.message).toMatch(/^\[hidden\] \[hidden\]/);
  });

  it.each([6200, 6202])('results-whole-error: %i of createConversion is conflict', (code) => {
    const response = respond({ error: { code, message: 'A pixel exists' } }, 400);
    const answer = createConversion.parse(ctx, { name: 'Results', kind: 'won' }, response);
    expect(errorOf(answer)).toMatchObject({ class: 'conflict', outcome: 'not_applied' });
  });

  it.each([
    ['is missing', {}],
    ['is null', { events_received: null }],
    ['is no number', { events_received: 'two' }],
    ['is smaller', { events_received: 1 }],
    ['is 0', { events_received: 0 }],
    ['is larger', { events_received: 3 }],
    ['is not there because it is no JSON', 'OK'],
  ])('results-count: events_received %s: every sent result is unknown', (_, body) => {
    const error = expect.objectContaining({ class: 'unknown', outcome: 'unknown' });
    expect(answersOf([...two, result({ key: 'c', kind: 'lost' })], body)).toEqual([
      { key: 'a', error },
      { key: 'b', error },
      { key: 'c', error: expect.objectContaining({ code: 'not_supported' }) },
    ]);
  });

  it('results-count: the number sent proves them all', () => {
    const good = two.map(({ key }) => ({ key, error: null }));
    expect(answersOf(two, { events_received: 2 })).toEqual(good);
  });

  it('broken: 5,000 broken answers never throw, and each result has its own answer', () => {
    for (const response of brokenAnswers(7, 5_000, [{ events_received: 2 }])) {
      const answers = goodOf(sendResults.parse(ctx, input(...two), response));
      expect(answers.map(({ key }) => key)).toEqual(['a', 'b']);
      expect(JSON.stringify(answers)).not.toContain(FAKE_TOKEN);
    }
    expectSturdy(listConversions, { cursor: null }, [{ data: [{ id: '7700001', name: 'A' }] }]);
    expectSturdy(createConversion, { name: 'Results', kind: 'won' }, [{ id: '7700001' }]);
  });
});

describe('datasets', () => {
  it('lists those of the account and asks for the next page', () => {
    const { url } = listConversions.build(ctx, { cursor: 'Qg' });
    expect(new URL(url).pathname).toBe('/v27.0/act_1001/adspixels');
    expect(queryOf(url)).toMatchObject({ fields: 'id,name', after: 'Qg' });
    expect(() => listConversions.build(ctx, { cursor: '' })).toThrow(TypeError);
  });

  it('takes a dataset without an id or name for unreadable', () => {
    for (const body of [{ data: [{ id: '1' }] }, { data: [{ name: 'A' }] }, {}]) {
      const answer = listConversions.parse(ctx, { cursor: null }, respond(body));
      expect(errorOf(answer)).toMatchObject(unreadable);
    }
  });

  it('refuses a dataset id that is no number', () => {
    const at = { conversionId: '77/../1', results: [result()] };
    expect(() => sendResults.build(ctx, at)).toThrow(TypeError);
  });
});
