// @vitest-environment node
// Q41.1024: conversion rules, and results sent as hashes, each with its own answer.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { emailHash, phoneHash } from '../src/hash.ts';
import { WIRE_NOTES, wire } from '../src/index.ts';
import type {
  SendResultsInput,
  WireContext,
  WireOperations,
  WireResponse,
  WireResult,
} from '../src/wire.ts';
import { BASE_CONTEXT, buildFixture, fixtureFile } from './fixtures.ts';

const { listConversions, createConversion, sendResults } =
  wire.operations as Required<WireOperations>;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const EMAIL = 'jane@example.com';
const PHONE = '+16505551212';
/** LinkedIn's own value for `16505551212`. */
const PHONE_HASH = 'e323ec626319ca94ee8bff2e4c87cf613be6ea19919ed1364124e16807ab3176';

const response = (status: number, body: unknown = ''): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body)),
});
const result = (more: Partial<WireResult> = {}): WireResult => ({
  key: 'res_01',
  kind: 'qualified',
  at: '2026-12-20T10:00:00.000Z',
  valueMinor: null,
  currency: null,
  clickIds: {},
  platformLeadId: null,
  email: EMAIL,
  phone: null,
  consent: 'granted',
  ...more,
});
const inputOf = (...results: WireResult[]): SendResultsInput => ({
  conversionId: '104012',
  results,
});

interface Element {
  conversionHappenedAt: number;
  eventId: string;
  conversionValue?: { currencyCode: string; amount: string };
  user: { userIds: { idType: string; idValue: string }[]; lead?: string };
}
const elements = (input: SendResultsInput, ctx: WireContext = BASE_CONTEXT): Element[] =>
  JSON.parse(String(sendResults.build(ctx, input).body)).elements;
/** The only element of a batch with one result. */
const element = (more: Partial<WireResult>, ctx?: WireContext): Element => {
  const [one, ...others] = elements(inputOf(result(more)), ctx);
  if (!one || others.length > 0) throw new Error('not one element');
  return one;
};
const parse = (input: SendResultsInput, answer: WireResponse) =>
  sendResults.parse(BASE_CONTEXT, input, answer);
/** The code of each entry, null for one that was accepted. */
const codes = (input: SendResultsInput, answer: WireResponse) => {
  const read = parse(input, answer);
  return read.ok ? read.value.map(({ key, error }) => [key, error?.code ?? null]) : read.error;
};

describe('listConversions', () => {
  const parseList = (body: unknown, status = 200) =>
    listConversions.parse(BASE_CONTEXT, { cursor: null }, response(status, body));
  const rule = (more: object = {}) => ({
    id: 1,
    name: 'A',
    conversionMethod: 'CONVERSIONS_API',
    ...more,
  });

  it('takes no cursor, and names its account', () => {
    expect(() => listConversions.build(BASE_CONTEXT, { cursor: '1' })).toThrow(TypeError);
    const request = listConversions.build(BASE_CONTEXT, { cursor: null });
    expect(wire.accountOf(request)).toBe(BASE_CONTEXT.accountId);
  });

  it('leaves out other methods and disabled rules, whatever else they hold', () => {
    const others = [
      { conversionMethod: undefined, id: null },
      { conversionMethod: 'INSIGHT_TAG' },
      { enabled: false, name: null },
    ];
    expect(parseList({ elements: others.map(rule) })).toEqual({
      ok: true,
      value: { items: [], nextCursor: null },
    });
  });

  it('reads an id over the safe range without rounding', () => {
    const body = JSON.stringify({ elements: [rule()] }).replace('"id":1', '"id":9007199254740993');
    expect(parseList(body)).toMatchObject({ value: { items: [{ id: '9007199254740993' }] } });
  });

  it.each([
    ['no JSON', '<html>'],
    ['no elements', {}],
    ['a rule that is a text', { elements: ['a'] }],
    ['a rule without an id', { elements: [rule({ id: undefined })] }],
    ['a rule without a name', { elements: [rule({ name: 1 })] }],
  ])('%s is class unknown', (_, body) => {
    expect(parseList(body)).toMatchObject({ ok: false, error: { class: 'unknown' } });
  });
});

describe('createConversion', () => {
  const input = { name: 'A', kind: 'won' } as const;

  it('names its account, and takes no other kind', () => {
    expect(wire.accountOf(createConversion.build(BASE_CONTEXT, input))).toBe('510000001');
    for (const kind of ['lost', 'toString'] as unknown as ['won']) {
      expect(() => createConversion.build(BASE_CONTEXT, { ...input, kind })).toThrow(TypeError);
    }
  });

  it.each([
    [200, { 'x-restli-id': '1' }],
    [201, {}],
    [201, { 'x-restli-id': 'urn:li:sponsoredCampaign:1' }],
  ])('a %i with %j is class unknown', (status, headers) => {
    const read = createConversion.parse(BASE_CONTEXT, input, { ...response(status), headers });
    expect(read).toMatchObject({ ok: false, error: { class: 'unknown', outcome: 'unknown' } });
  });

  it('reads the id as a URN too', () => {
    const headers = { 'x-restli-id': 'urn:lla:llaPartnerConversion:7' };
    const read = createConversion.parse(BASE_CONTEXT, input, { ...response(201), headers });
    expect(read).toEqual({ ok: true, value: { id: '7' } });
  });
});

describe('the hashes', () => {
  it("give LinkedIn's own value for its phone number", () => {
    expect(phoneHash(PHONE)).toBe(PHONE_HASH);
  });

  it.each([
    ['16505551212'],
    ['+06505551212'],
    ['+1 650 555 1212'],
    ['+123456'],
    ['+1234567890123456'],
    ['+١٦٥٠٥٥٥١٢١٢'],
    [`${PHONE}\n`],
    [''],
  ])('leave out the phone %j', (phone) => {
    expect(phoneHash(phone)).toBeNull();
  });

  it.each([
    ['+1234567', '1234567'],
    ['+123456789012345', '123456789012345'],
  ])('take the phone %s', (phone, digits) => {
    expect(phoneHash(phone)).toBe(sha256(digits));
  });

  it.each([
    [EMAIL, EMAIL],
    [' Jane@Example.COM\t\n', EMAIL],
    ['jane @\u00a0example.com', EMAIL],
    ['Jörg+Ads@example.com', 'jörg+ads@example.com'],
  ])('take the address %j', (email, normal) => {
    expect(emailHash(email)).toBe(sha256(normal));
  });

  it.each(['', ' ', 'jane.example.com', 'jane@@example.com', 'a@b@c', '@', 'jane@', '@b.com'])(
    'leave out the address %j',
    (email) => {
      expect(emailHash(email)).toBeNull();
    },
  );
});

describe('what sendResults sends', () => {
  it('names no account, only the rule', () => {
    expect(wire.accountOf(sendResults.build(BASE_CONTEXT, inputOf(result())))).toBeNull();
  });

  it.each<[string, Partial<WireResult>, Partial<WireContext>, Element['conversionValue']]>([
    ['a value', { valueMinor: 1, currency: 'USD' }, {}, { currencyCode: 'USD', amount: '0.01' }],
    ['no value', { currency: 'USD' }, {}, undefined],
    ['no currency', { valueMinor: 1 }, {}, undefined],
    ['another currency', { valueMinor: 1, currency: 'EUR' }, {}, undefined],
    [
      'a currency without digits',
      { valueMinor: 5000, currency: 'JPY' },
      { currency: 'JPY', currencyDigits: 0 },
      { currencyCode: 'JPY', amount: '5000' },
    ],
  ])('%s', (_, more, ctx, expected) => {
    expect(element(more, { ...BASE_CONTEXT, ...ctx }).conversionValue).toEqual(expected);
  });

  it('leaves out a wrong phone or address, and the click ids of others', () => {
    const clickIds = { gclid: 'a b', fbclid: 'x', li_fat_id: 'click' };
    const { user } = element({ email: 'jane', phone: '1', clickIds });
    const id = { idType: 'LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID', idValue: 'click' };
    expect(user).toEqual({ userIds: [id] });
  });

  it('takes a lead id in the wider form of Q41.1024', () => {
    const platformLeadId = 'a.b_c:d-1';
    expect(element({ platformLeadId }).user.lead).toBe(
      `urn:li:leadGenFormResponse:${platformLeadId}`,
    );
  });
});

describe('what the wire refuses itself', () => {
  const nobody = { email: null };
  it.each<[string, Partial<WireResult>, string]>([
    ['a millisecond over 90 days', { at: '2026-09-22T09:59:59.999Z' }, 'too_old'],
    ['a millisecond from now', { at: '2026-12-21T10:00:00.001Z' }, 'in_future'],
    ['nobody', nobody, 'no_identifier'],
    ['an address and a phone that are none', { email: 'a@b@c', phone: '1' }, 'no_identifier'],
    ['only the click id of another', { ...nobody, clickIds: { gclid: 'a' } }, 'no_identifier'],
    ['a lost one', { kind: 'lost' }, 'not_supported'],
    ['a click id with an @', { clickIds: { li_fat_id: EMAIL } }, 'bad_identifier'],
    ['an empty click id', { clickIds: { li_fat_id: '' } }, 'bad_identifier'],
    ['a click id with a +', { clickIds: { li_fat_id: PHONE } }, 'bad_identifier'],
    ['a long lead id', { platformLeadId: 'a'.repeat(101) }, 'bad_identifier'],
    ['a lead as a URN with a sign', { platformLeadId: 'urn:li:(a)' }, 'bad_identifier'],
  ])('%s', (_, more, code) => {
    const input = inputOf(result(more));
    expect(elements(input)).toEqual([]);
    for (const answer of [response(200), response(201)]) {
      const read = parse(input, answer);
      expect(read).toMatchObject({
        ok: true,
        value: [{ key: 'res_01', error: { class: 'invalid', code, outcome: 'not_applied' } }],
      });
      expect(JSON.stringify(read)).not.toContain(EMAIL);
      expect(JSON.stringify(read)).not.toContain('6505551212');
    }
  });

  it.each<[string, Partial<WireResult>]>([
    ['exactly 90 days ago', { at: '2026-09-22T10:00:00.000Z' }],
    ['exactly now', { at: BASE_CONTEXT.now }],
    ['a phone alone', { ...nobody, phone: PHONE }],
    ['a lead alone', { ...nobody, platformLeadId: 'a' }],
    ['a click alone', { ...nobody, clickIds: { li_fat_id: 'a'.repeat(100) } }],
  ])('but not %s', (_, more) => {
    expect(elements(inputOf(result(more)))).toHaveLength(1);
    expect(codes(inputOf(result(more)), response(201))).toEqual([['res_01', null]]);
  });
});

describe('an input that breaks the contract', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => result({ key: `k${i}` }));
  it.each<[string, SendResultsInput]>([
    ['too many results', inputOf(...many(wire.maxResults + 1))],
    ['an address as key', inputOf(result({ key: EMAIL }))],
    ['a phone as key', inputOf(result({ key: PHONE }))],
    ['an empty key', inputOf(result({ key: '' }))],
    ['a long key', inputOf(result({ key: 'k'.repeat(101) }))],
    ['an address as rule', { ...inputOf(result()), conversionId: EMAIL }],
    ['an address as time', inputOf(result({ at: EMAIL }))],
    ['a kind nobody knows', inputOf(result({ kind: 'maybe' as 'won' }))],
    ['a consent nobody knows', inputOf(result({ consent: 'denied' as 'unknown' }))],
    ['a kind of every object', inputOf(result({ kind: 'constructor' as 'won' }))],
    ['a time without its zone', inputOf(result({ at: '2026-12-20T10:00:00' }))],
    ['a value below zero', inputOf(result({ valueMinor: -1, currency: 'USD' }))],
  ])('throws for %s, and says no value', (_, input) => {
    let thrown: unknown;
    try {
      sendResults.build(BASE_CONTEXT, input);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(TypeError);
    expect((thrown as Error).message).not.toMatch(/jane|@|650|kkk|2026/);
    expect((thrown as Error).cause).toBeUndefined();
    expect(parse(input, response(201))).toMatchObject({ ok: false, error: { class: 'unknown' } });
  });

  it('takes as many as maxResults', () => {
    expect(elements(inputOf(...many(wire.maxResults)))).toHaveLength(wire.maxResults);
  });
});

describe('the answer of LinkedIn', () => {
  const batch = inputOf(
    result({ key: 'a', kind: 'lost' }),
    result({ key: 'b' }),
    result({ key: 'c' }),
    result({ key: 'd', email: null }),
    result({ key: 'e' }),
  );
  const item = (index: number | string, type = 'BAD', message = 'Not good.') =>
    `{field=Some field, batchIndex=${index}, type=${type}, message=${message}}`;
  const refusal = (...items: string[]) =>
    response(400, { status: 400, message: `Validation failed because [${items.join(', ')}]` });

  it('a 201 accepts what was sent, in the order of the input', () => {
    const expected = [
      ['a', 'not_supported'],
      ['b', null],
      ['c', null],
      ['d', 'no_identifier'],
      ['e', null],
    ];
    expect(codes(batch, response(201))).toEqual(expected);
  });

  it.each([
    [200, ''],
    [200, { elements: [] }],
    [202, ''],
    [204, ''],
    [207, ''],
    [302, ''],
  ])('a %i with %j is class unknown: they may have arrived', (status, body) => {
    const error = { class: 'unknown', outcome: 'unknown' };
    expect(parse(batch, response(status, body))).toMatchObject({ ok: false, error });
  });

  it('several entries named in one message, counted over what was sent', () => {
    const read = parse(batch, refusal(item(2, 'LATE', 'Too late.'), item(0, 'EARLY', 'Early: }.')));
    const invalid = { class: 'invalid', field: 'Some field', outcome: 'not_applied' };
    const other = { class: 'conflict', code: 'batch_rejected', outcome: 'not_applied' };
    expect(read).toMatchObject({
      ok: true,
      value: [
        { key: 'a', error: { code: 'not_supported' } },
        { key: 'b', error: { ...invalid, code: 'EARLY', message: 'Early: }.' } },
        { key: 'c', error: other },
        { key: 'd', error: { code: 'no_identifier' } },
        { key: 'e', error: { ...invalid, code: 'LATE', message: 'Too late.' } },
      ],
    });
  });

  it("keeps LinkedIn's words when they hold commas, signs and brackets", () => {
    const text = 'One of (firstName and lastName) or lead, and no empty string. Available: [1, 7]';
    const read = parse(batch, refusal(item(0, 'A_B', text), item(1, 'A_B', text)));
    const error = { code: 'A_B', message: text };
    expect(read).toMatchObject({ value: [{}, { error }, { error }, {}, {}] });
  });

  it('names an entry also when the parts stand otherwise or are missing', () => {
    const message = 'Failed: {batchIndex=1}, {batchIndex: 0, type=A}';
    expect(codes(batch, response(400, { message }))).toEqual([
      ['a', 'not_supported'],
      ['b', 'A'],
      ['c', '400'],
      ['d', 'no_identifier'],
      ['e', 'batch_rejected'],
    ]);
  });

  it('keeps the first reason when one entry is named twice', () => {
    expect(codes(batch, refusal(item(0, 'FIRST'), item(0, 'SECOND')))).toContainEqual([
      'b',
      'FIRST',
    ]);
  });

  it('a 400 for want of payment is the error of the whole answer, also with an index', () => {
    const answer = refusal(item(0, 'BILLING_HOLD'));
    expect(parse(batch, answer)).toMatchObject({ ok: false, error: { class: 'billing' } });
  });

  it('a 200 that says something is unknown, also when nothing was sent', () => {
    const input = inputOf(result({ kind: 'lost' }));
    const read = parse(input, response(200, { elements: [] }));
    expect(read).toMatchObject({ ok: false, error: { class: 'unknown' } });
  });

  it('reads all of a message far longer than an error may hold', () => {
    const results = Array.from({ length: wire.maxResults }, (_, i) => result({ key: `k${i}` }));
    const all = results.map((_, i) => item(i, 'BAD', 'x'.repeat(1_200)));
    const read = parse(inputOf(...results), refusal(...all));
    expect(read.ok && read.value.every(({ error }) => error?.class === 'invalid')).toBe(true);
    expect(read.ok && read.value.every(({ error }) => (error?.message ?? '').length < 1_001)).toBe(
      true,
    );
  });

  it.each([
    ['an index after the last one sent', refusal(item(3))],
    ['one index inside and one outside', refusal(item(0), item(3))],
    ['an index below zero', refusal(item(-1))],
    ['no index', refusal('{field=x, type=y, message=z}')],
    ['an index that is a word', refusal(item('null'))],
    ['no message', response(400, { status: 400 })],
  ])('%s: the whole answer is the error', (_, answer) => {
    const error = { class: 'invalid', outcome: 'not_applied' };
    expect(parse(batch, answer)).toMatchObject({ ok: false, error });
  });

  it.each([
    [400, 'unknown', 'unknown', '<html>'],
    [401, 'auth', 'not_applied', ''],
    [403, 'permission', 'not_applied', ''],
    [408, 'transient', 'unknown', ''],
    [422, 'invalid', 'not_applied', { message: 'ERROR :: batchIndex=0' }],
    [429, 'rate', 'not_applied', ''],
    [500, 'transient', 'unknown', { message: `[${item(0)}]` }],
    [503, 'transient', 'unknown', ''],
  ] as const)('a %i is one error, class %s, outcome %s', (status, kind, outcome, body) => {
    expect(parse(batch, response(status, body))).toMatchObject({
      ok: false,
      error: { class: kind, outcome },
    });
  });

  it("takes addresses and numbers out of LinkedIn's words", () => {
    for (const said of [EMAIL, encodeURIComponent(EMAIL), PHONE, '16505551212', '1234567']) {
      for (const pad of ['', 'x '.repeat(490)]) {
        const text = `${pad}Not valid: "${said}" (${said})`;
        const whole = response(422, { code: said, message: text });
        for (const answer of [refusal(item(0, 'BAD', text)), whole]) {
          const read = JSON.stringify(parse(batch, answer));
          expect(read).toContain(pad === '' ? 'Not valid' : 'x x');
          expect(read).not.toMatch(/jane|example\.com|[0-9]{7}|\+1650/);
        }
      }
    }
  });

  it.each([
    ['the type', '{field=f, batchIndex=0, type=jane@example.com, message=Bad.}'],
    ['the type at the end', '{batchIndex=0, message=Bad., type=jane@example.com}'],
    ['the field', '{field="jane,doe"@example.com, batchIndex=0, type=BAD, message=Bad.}'],
    ['the field in brackets', '{field={jane}@example.com, batchIndex=0, type=BAD, message=Bad.}'],
    ['a text of two lines', '{batchIndex=0, type=BAD, message=Bad.\u2028jane@example.com}'],
  ])('leaves no part of an address that stands in %s', (_, said) => {
    const read = parse(batch, refusal(said));
    expect(read).toMatchObject({ value: [{}, { error: { class: 'invalid' } }, {}, {}, {}] });
    expect(read.ok && read.value[1]?.error?.message).toMatch(/^Bad\./);
    expect(JSON.stringify(read)).not.toMatch(/jane|doe|example/);
  });

  it('a batch of nothing gives an empty answer', () => {
    expect(elements(inputOf())).toEqual([]);
    expect(parse(inputOf(), response(200))).toEqual({ ok: true, value: [] });
  });
});

describe('the notes', () => {
  it('say what the callers must know', () => {
    expect(WIRE_NOTES.createConversion?.note).toMatch(/exist at that moment: at most 200/);
    expect(WIRE_NOTES.createConversion?.note).toMatch(/MAX_QUALIFIED_LEAD, which ours do not use/);
    expect(WIRE_NOTES.sendResults?.note).toMatch(/no field for consent.*TADC decides first/);
    expect(WIRE_NOTES.sendResults?.note).toMatch(/another currency.*left out/);
  });

  it('the build fixture carries the hash of the page', () => {
    const { request } = buildFixture(fixtureFile('sendResults', 'build'));
    expect(request.body).toContain(PHONE_HASH);
  });
});
