// @vitest-environment node
// The speaker of Meta where a mistake would cost a lead or leak one: the token of the Page, results by
// the batch, hashes, and figures in a wrong unit.
import { createHash } from 'node:crypto';
import type { WireError, WireResponse, WireResult } from '@erp/ads-wire-meta';
import { describe, expect, it } from 'vitest';
import { PAGE_OPERATIONS } from '../../../../src/advertising/platforms/meta/pages.ts';
import { type AnyOperation, allOperations } from './fixtures.ts';
import { type Json, type Look, metaSpeaker, refusalOf } from './speaker.ts';
import { checkSpeaker, lookOf } from './speaker-check.ts';

const ctx = {
  accountId: '1001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: '3001',
  now: '2026-12-22T12:00:00.000Z',
};
const operationOf = (name: string): AnyOperation => {
  const found = allOperations.get(name);
  if (!found) throw new Error(`${name} is no operation`);
  return found;
};
const build = (name: string, input: Record<string, unknown>) => operationOf(name).build(ctx, input);
const jsonOf = ({ body }: WireResponse) => JSON.parse(new TextDecoder().decode(body));

const form = {
  name: 'Spring form [k3x9m2p7q4wd]',
  marker: 'k3x9m2p7q4wd',
  headline: 'Get a free quote',
  description: 'Tell us what you need.',
  privacyUrl: 'https://example.com/privacy',
  thankYouUrl: 'https://example.com/thanks',
  fields: ['full_name', 'email', 'message'],
  notify: null,
};
/** The four operations of a Page, each with what it answers when all is well. */
const PAGE_CASES: [string, Record<string, unknown>, Json][] = [
  ['listLeadForms', { cursor: null }, { items: [], nextCursor: null }],
  ['createLeadForm', form, { id: '9001' }],
  ['subscribeLeads', { identityId: '3001' }, { ok: true }],
  [
    'listLeads',
    { formId: '9001', from: '2026-12-20', cursor: null },
    { items: [], nextCursor: null },
  ],
];

describe('the token of the Page', () => {
  it('is asked of exactly the operations of pages.ts', () => {
    expect(PAGE_CASES.map(([name]) => name).sort()).toEqual([...PAGE_OPERATIONS].sort());
  });

  const look: Look = lookOf(ctx);
  const nobody: Look = { ...look, pageOf: () => null };

  describe.each(PAGE_CASES)('%s', (name, input, value) => {
    const request = build(name, input);
    it.each<[string, string | null, string | null]>([
      ['its own token', '3001', null],
      ['no token', null, '190'],
      ['the token of another Page', '3002', '200'],
    ])('with %s', (_what, asPage, code) => {
      const speaker = metaSpeaker(look);
      const heard = speaker.hear(request, { asPage });
      expect(refusalOf(heard, look)).toBe(code);
      const response = speaker.say(heard, { ok: true, value });
      const answer = operationOf(name).parse(ctx, input, response);
      if (code === null) expect(answer).toEqual({ ok: true, value });
      else {
        expect(jsonOf(response).error.code).toBe(Number(code));
        expect(answer).toMatchObject({ ok: false, error: { code, outcome: 'not_applied' } });
      }
      // A failure that was asked for never hides the refusal.
      const failed = speaker.say(heard, { ok: false, code: '80005' });
      expect(jsonOf(failed).error.code).toBe(code === null ? 80005 : Number(code));
    });
  });

  it('of a form that nobody knows counts as another Page’s', () => {
    const request = build('listLeads', { formId: '9009', from: '2026-12-20', cursor: null });
    const heard = metaSpeaker(nobody).hear(request, { asPage: '3001' });
    expect(refusalOf(heard, nobody)).toBe('200');
    expect(refusalOf({ ...heard, asPage: null }, nobody)).toBe('190');
  });
  it('is not asked for one lead', () => {
    const heard = metaSpeaker(look).hear(build('getLead', { id: '910000000000001' }), {
      asPage: null,
    });
    expect(refusalOf(heard, look)).toBeNull();
  });
});

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const result = (n: number, more: Partial<WireResult> = {}): WireResult => ({
  key: `result:${n}`,
  kind: n % 2 ? 'won' : 'qualified',
  at: '2026-12-20T15:30:00.000Z',
  valueMinor: n % 2 ? 1000 + n : null,
  currency: n % 2 ? 'EUR' : null,
  clickIds: {},
  platformLeadId: n % 3 ? null : String(12_345_678_901_234_000n + BigInt(n)),
  email: `person${n}@example.com`,
  phone: null,
  consent: 'granted',
  ...more,
});
const send = (results: WireResult[]) => {
  const input = { conversionId: '7700001', results };
  const request = build('sendResults', input);
  const heard = metaSpeaker(lookOf(ctx)).hear(request, { asPage: null });
  return { input, request, heard };
};
const parsed = (input: Record<string, unknown>, response: WireResponse) => {
  const answer = operationOf('sendResults').parse(ctx, input, response);
  if (!answer.ok) throw new Error(answer.error.code);
  return answer.value as { key: string; error: WireError | null }[];
};

describe('results', () => {
  const results = Array.from({ length: 250 }, (_none, n) => result(n));
  results[100] = result(100, { kind: 'lost', platformLeadId: null });
  const { input, heard } = send(results);
  const heardResults = (heard.input as { results: Record<string, Json>[] }).results;

  it('250 of them, one refused by the wire, are heard without that one', () => {
    expect(heardResults.map(({ key }) => key)).toEqual(
      results.filter((one) => one !== results[100]).map(({ key }) => key),
    );
    expect(heardResults[3]).toEqual({
      key: 'result:3',
      kind: 'won',
      at: '2026-12-20T15:30:00.000Z',
      valueMinor: 1003,
      currency: 'EUR',
      clickIds: {},
      platformLeadId: '12345678901234003',
      email: sha('person3@example.com'),
      phone: null,
    });
  });
  it('are counted by what the platform took, and only the refused one keeps an error', () => {
    const value = results.map(({ key }) => ({ key, error: null }));
    const response = metaSpeaker(lookOf(ctx)).say(heard, { ok: true, value });
    expect(jsonOf(response).events_received).toBe(249);
    const errors = parsed(input, response).filter(({ error }) => error !== null);
    expect(errors).toMatchObject([{ key: 'result:100', error: { code: 'not_supported' } }]);
  });
  it('carry one error for the whole request, and none for a part of it', () => {
    const speaker = metaSpeaker(lookOf(ctx));
    const response = speaker.say(heard, { ok: false, code: '100' });
    expect(parsed(input, response)[0]?.error).toMatchObject({ code: '100', outcome: 'unknown' });
    const value = results.map(({ key }, n) => ({
      key,
      error: n === 0 ? { code: '100', message: 'Invalid parameter' } : null,
    }));
    expect(() => speaker.say(heard, { ok: true, value })).toThrow('no way to say');
    expect(() => speaker.say(heard, { ok: true, value: [] })).toThrow('nothing about the result');
  });
});

describe('datasets', () => {
  // No fixture of the wire has a second page of them.
  it('go on with the next page, and the wire reads that they do', () => {
    const input = { cursor: null };
    const speaker = metaSpeaker(lookOf(ctx));
    const heard = speaker.hear(build('listConversions', input), { asPage: null });
    const value = { items: [{ id: '7700001', name: 'Website' }], nextCursor: 'Qg' };
    const response = speaker.say(heard, { ok: true, value });
    const answer = operationOf('listConversions').parse(ctx, input, response);
    expect(answer).toEqual({ ok: true, value });
    const next = build('listConversions', { cursor: 'Qg' });
    expect(speaker.hear(next, { asPage: null }).input).toEqual({ cursor: 'Qg' });
  });
});

describe('a request with results that Meta would refuse', () => {
  const lead = result(0, { phone: '+1 (202) 555-0143', clickIds: { fbclid: 'IwAR0Example' } });
  const { request } = send([lead, result(1)]);
  const body = String(request.body);
  const heardWith = (from: string, to: string) => {
    if (!body.includes(from)) throw new Error(`${from} is not in the body`);
    const changed = { ...request, body: body.replace(from, to) };
    return () => metaSpeaker(lookOf(ctx)).hear(changed, { asPage: null });
  };

  it.each<[string, RegExp, string, string]>([
    ['a plain e-mail', /em is not hashed/, sha('person0@example.com'), 'person0@example.com'],
    ['a plain number', /ph is not hashed/, sha('12025550143'), '+12025550143'],
    [
      'a lead id as text',
      /lead_id/,
      '"lead_id":12345678901234000',
      '"lead_id":"12345678901234000"',
    ],
    [
      'a lead id as text in the form the speaker keeps',
      /lead_id/,
      '"lead_id":12345678901234000',
      '"lead_id":"#12345678901234000"',
    ],
    ['an address as the name of our tool', /lead_event_source/, '"ERP"', '"person0@example.com"'],
    ['a bare click id', /fbc is/, 'fb.1.1797780600000.IwAR0Example', 'IwAR0Example'],
    ['consent', /consent is not known/, '"event_id"', '"consent":"granted","event_id"'],
    ['a test code', /test_event_code/, '{"data"', '{"test_event_code":"T1","data"'],
    ['a name of no stage', /event_name/, '"qualified"', '"Lead"'],
    ['a sale without a value', /Purchase/, '"qualified"', '"Purchase"'],
    ['a value under a name of our own', /no Purchase/, '"Purchase"', '"won"'],
    ['a value finer than its currency', /value is/, '"10.01"', '"10.001"'],
    ['an unknown currency', /currency/, '"EUR"', '"XXX"'],
  ])('%s', (_what, why, from, to) => {
    expect(heardWith(from, to)).toThrow(why);
  });
});

describe('a figure in the wrong unit planted in the wire', () => {
  const found = (change: (real: AnyOperation) => Partial<AnyOperation>) => {
    const real = operationOf('readFigures');
    return checkSpeaker(metaSpeaker, new Map([['readFigures', { ...real, ...change(real) }]]));
  };

  it('is found', () => {
    const unit = found(({ parse }) => ({
      parse: (at, input, response) => parse({ ...at, currencyDigits: 0 }, input, response),
    }));
    expect(unit.join('\n')).toContain('readFigures/answer-usd.json: the wire reads');
    expect(found(() => ({}))).toEqual([]);
  });
});
