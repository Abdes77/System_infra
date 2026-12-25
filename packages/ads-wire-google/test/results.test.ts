// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  CURRENCY_CODES,
  DIGITS_NOT_TWO,
  currencyDigits as digitsOfPlatform,
} from '../../money/src/currencies.ts';
import { accountOf } from '../src/account-of.ts';
import { ACCOUNT_REASONS, TOO_NEW_REASON } from '../src/errors.ts';
import { BODY_BYTES } from '../src/request.ts';
import { MAX_RESULTS, sendResults } from '../src/results.ts';
import currencyDigits from '../src/vendor/currency-digits.json' with { type: 'json' };
import type {
  SendResultsInput,
  WireContext,
  WireError,
  WireRequest,
  WireResponse,
  WireResult,
} from '../src/wire.ts';
import { jsonBody, unknownNames } from './fields.ts';
import { CONTEXT, expectRequest, fixturesOf, responseOf } from './fixtures.ts';

type Json = Record<string, unknown>;

const BASE: WireResult = {
  key: 'result-0001',
  kind: 'qualified',
  at: '2026-12-20T09:30:00.000Z',
  valueMinor: null,
  currency: null,
  clickIds: { gclid: 'ExampleGclid0001' },
  platformLeadId: null,
  email: null,
  phone: null,
  consent: 'unknown',
};
const inputOf = (...parts: Partial<WireResult>[]): SendResultsInput => ({
  conversionId: '888',
  results: parts.map((part) => ({ ...BASE, ...part })),
});
const build = (input: SendResultsInput, ctx: WireContext = CONTEXT) =>
  sendResults.build(ctx, input);

/** The events of a request to Data Manager; none for the harmless read. */
function eventsOf(request: WireRequest): Json[] {
  expect(unknownNames(request)).toEqual([]);
  return ((jsonBody(request) as Json).events ?? []) as Json[];
}
const eventOf = (part: Partial<WireResult>, ctx?: WireContext): Json =>
  eventsOf(build(inputOf(part), ctx))[0] as Json;

const answer = (status: number, body: unknown): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const violating = (status: number, ...violations: [field: string, reason: string][]) =>
  answer(status, {
    error: {
      code: status,
      message: 'There was a problem with the request.',
      details: [
        {
          '@type': 'type.googleapis.com/google.rpc.BadRequest',
          fieldViolations: violations.map(([field, reason]) => ({
            field,
            reason,
            description: `Description of ${reason}`,
          })),
        },
      ],
    },
  });
const ACCEPTED = answer(200, { requestId: 't-example-0001' });

function errorsOf(input: SendResultsInput, response = ACCEPTED): (WireError | null)[] {
  const got = sendResults.parse(CONTEXT, input, response);
  if (!got.ok) throw new Error(`the whole answer is ${got.error.code}`);
  expect(got.value.map(({ key }) => key)).toEqual(input.results.map(({ key }) => key));
  return got.value.map(({ error }) => error);
}
const codesOf = (input: SendResultsInput, response = ACCEPTED) =>
  errorsOf(input, response).map((error) => error?.code ?? null);

/** mulberry32: a 32-bit seeded generator returning numbers in [0, 1). */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

// ---------- the fixtures ----------

describe('sendResults, the fixtures', () => {
  const fixtures = fixturesOf('sendResults');

  it('has the effect, and fixtures of each sort', () => {
    expect(sendResults.effect).toBe('change');
    expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
  });

  it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
    const input = f.input as SendResultsInput;
    const request = sendResults.build(f.context, input);
    expect(unknownNames(request)).toEqual([]);
    expect(accountOf(request)).toBe(f.context.accountId);
    if (f.kind === 'build') expectRequest(request, f);
    else expect(sendResults.parse(f.context, input, responseOf(f))).toEqual(f.answer);
  });
});

// ---------- how many ----------

describe('the number of results', () => {
  const bytesOf = (value: unknown): number =>
    new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)).length;
  const many = (part: Partial<WireResult>, count: number) =>
    inputOf(...Array.from({ length: count }, () => part));

  it('measured: the largest sendResults body fits the gate', () => {
    const full = fixturesOf('sendResults', 'build')
      .filter(({ file }) => file.includes('/build-full-'))
      .map(({ input }) => (input as SendResultsInput).results[0] as WireResult);
    expect(full).toHaveLength(2);
    const sizes = full.map((result) => bytesOf(eventOf(result)));
    const largest = full[sizes.indexOf(Math.max(...sizes))] as WireResult;

    const one = bytesOf(build(many(largest, 1)).body as string);
    const step = bytesOf(build(many(largest, 2)).body as string) - one;
    const bodyOf = (count: number) => one + (count - 1) * step;
    // The count is right: a real request has this size.
    expect(bytesOf(build(many(largest, MAX_RESULTS)).body as string)).toBe(bodyOf(MAX_RESULTS));

    expect(MAX_RESULTS % 50).toBe(0);
    expect(bodyOf(MAX_RESULTS)).toBeLessThanOrEqual(BODY_BYTES);
    expect(MAX_RESULTS === 2_000 || bodyOf(MAX_RESULTS + 50) > BODY_BYTES).toBe(true);
    console.info(
      `sendResults: entries of ${sizes.join(' and ')} bytes, ${MAX_RESULTS} in one request ` +
        `(${bodyOf(MAX_RESULTS)} of ${BODY_BYTES} bytes; ${bodyOf(MAX_RESULTS + 50)} with 50 more)`,
    );
  });

  it('no input that is not refused makes a request the gate does not take', () => {
    const ctx = { ...CONTEXT, accountId: '9'.repeat(19), managerId: '8'.repeat(19) };
    const input = many(
      {
        // Each takes the most bytes: quotes and control characters are written as escapes.
        key: `${'\u0001'.repeat(16)}kkkk`,
        clickIds: { gbraid: 'c'.repeat(200) },
        // 17 characters, one more than the largest amount has.
        valueMinor: 9_007_199_254_740_991,
        currency: 'CLF',
        consent: 'granted',
      },
      MAX_RESULTS,
    );
    const request = build({ ...input, conversionId: '7'.repeat(19) }, ctx);
    expect(eventsOf(request)).toHaveLength(MAX_RESULTS);
    expect(request.body).toContain('900719925474.0991');
    expect(bytesOf(request.body)).toBeLessThanOrEqual(BODY_BYTES);
  });

  it('counts the bytes of key and click id as the body writes them', () => {
    const codes = (part: Partial<WireResult>) => codesOf(inputOf(part));
    for (const [text, size] of [
      ['k', 1],
      ['"', 2],
      ['\u00e9', 2],
      ['\\', 2],
      ['\u{1f600}', 4],
      ['\u0001', 6],
      ['\ud800', 6],
    ] as const) {
      const fits = (most: number) => text.repeat(Math.floor(most / size));
      const name = JSON.stringify(text);
      expect(codes({ key: fits(100) }), name).toEqual([null]);
      expect(codes({ key: fits(100) + text }), name).toEqual(['key_too_long']);
      // Of a click id only the signs that Google uses are taken, each of one byte.
      const isSign = text === 'k';
      const wanted = isSign ? null : 'no_match_key';
      expect(codes({ clickIds: { wbraid: fits(200) } }), name).toEqual([wanted]);
      const long = isSign ? 'click_id_too_long' : 'no_match_key';
      expect(codes({ clickIds: { wbraid: fits(200) + text } }), name).toEqual([long]);
    }
  });

  it('throws for none and for more than the most', () => {
    expect(() => build(inputOf())).toThrow(TypeError);
    expect(() => build(many({}, MAX_RESULTS + 1))).toThrow(TypeError);
    // Refused ones count too.
    expect(() => build(many({ kind: 'lost' }, MAX_RESULTS + 1))).toThrow(TypeError);
    expect(sendResults.parse(CONTEXT, inputOf(), ACCEPTED)).toMatchObject({
      ok: false,
      error: { class: 'unknown', outcome: 'unknown' },
    });
  });
});

// ---------- what is sent ----------

describe('an event', () => {
  it('throws for an input that breaks the contract, and quotes no value', () => {
    const secret = 'jane@example.com';
    const wrong: [string, Partial<WireResult>][] = [
      ['at', { at: secret }],
      ['at', { at: '' }],
      ['at', { at: '2026-12-20' }],
      ['at', { at: '2026-12-20T09:30:00' }],
      ['at', { at: '2026-02-30T09:30:00.000Z' }],
      ['at', { at: secret, kind: 'lost' }],
      ['key', { key: '' }],
      ['kind', { kind: secret as 'won' }],
      ['minor', { valueMinor: -1 }],
      ['minor', { valueMinor: 1.5 }],
      ['minor', { valueMinor: Number.NaN }],
    ];
    for (const [name, part] of wrong) {
      const input = inputOf({ email: secret, phone: '+12025550123' }, part);
      let message = '';
      try {
        build(input);
      } catch (error) {
        expect(error).toBeInstanceOf(TypeError);
        message = (error as Error).message;
      }
      expect(message, JSON.stringify(part)).toMatch(new RegExp(`^${name} `));
      expect(message).not.toMatch(/jane|2025550123/);
      for (const response of [ACCEPTED, answer(400, {}), answer(503, {})]) {
        const got = sendResults.parse(CONTEXT, input, response);
        expect(got.ok).toBe(false);
        expect(JSON.stringify(got)).not.toMatch(/jane|2025550123/);
      }
    }
    expect(() => build({ ...inputOf({}), conversionId: 'x' })).toThrow(TypeError);
    expect(() => build(inputOf({}), { ...CONTEXT, now: 'now' })).toThrow(TypeError);
    expect(() => build(inputOf({ valueMinor: 1 }), { ...CONTEXT, currency: '' })).toThrow(
      TypeError,
    );
  });

  it('has its time in UTC, whatever the offset it came with', () => {
    expect(eventOf({ at: '2026-12-20T10:30:00+01:00' }).eventTimestamp).toBe(
      '2026-12-20T09:30:00.000Z',
    );
    expect(eventOf({ at: '2026-12-20T09:30:00.123456789Z' }).eventTimestamp).toBe(
      '2026-12-20T09:30:00.123Z',
    );
    // An hour later than now by the clock on the wall, but not in truth.
    expect(codesOf(inputOf({ at: '2026-12-21T16:00:00+01:00' }))).toEqual([null]);
    expect(codesOf(inputOf({ at: '2026-12-21T14:30:00-01:00' }))).toEqual(['in_future']);
  });

  it('names the first refusal that fits', () => {
    const steps: [string, string, Partial<WireResult>][] = [
      ['not_supported', 'kind', { kind: 'lost' }],
      ['key_too_long', 'key', { key: 'k'.repeat(101) }],
      ['in_future', 'at', { at: '2026-12-21T15:00:00.001Z' }],
      ['currency_not_valid', 'currency', { currency: 'EURO' }],
      ['click_id_too_long', 'clickIds.gbraid', { clickIds: { gbraid: 'c'.repeat(201) } }],
    ];
    for (let from = 0; from < steps.length; from++) {
      const rest = steps.slice(from).reverse();
      const part = Object.assign({}, ...rest.map(([, , one]) => one));
      const [error] = errorsOf(inputOf(part));
      expect(error).toMatchObject({ code: steps[from]?.[0], field: steps[from]?.[1] });
    }
    const old = { at: '2026-09-22T14:59:59.999Z', currency: 'eur', clickIds: {} };
    expect(codesOf(inputOf(old, { currency: 'eur', clickIds: {} }, { clickIds: {} }))).toEqual([
      'too_old',
      'currency_not_valid',
      'no_match_key',
    ]);
  });

  it('takes only three capital letters as a currency', () => {
    for (const currency of ['', 'US', 'usd', 'USDX', 'US1', 'USD\n', ' USD', '\u00c9UR']) {
      expect(codesOf(inputOf({ valueMinor: 1, currency })), currency).toEqual([
        'currency_not_valid',
      ]);
    }
  });

  it('never reads e-mail and phone when a click id is there', () => {
    for (const name of ['gclid', 'gbraid', 'wbraid'] as const) {
      const result = { ...BASE, clickIds: { [name]: 'ExampleId' } };
      for (const member of ['email', 'phone']) {
        Object.defineProperty(result, member, {
          enumerable: true,
          get: () => {
            throw new Error(`${member} was read`);
          },
        });
      }
      const [event] = eventsOf(build({ conversionId: '888', results: [result] }));
      expect(event).not.toHaveProperty('userData');
      expect(event?.adIdentifiers).toEqual({ [name]: 'ExampleId' });
    }
  });

  it('passes over a click id that is empty', () => {
    expect(eventOf({ clickIds: { gclid: '', gbraid: ' ', wbraid: 'W1' } }).adIdentifiers).toEqual({
      wbraid: 'W1',
    });
    const event = eventOf({ clickIds: { gclid: '' }, email: 'jane@example.com' });
    expect(event).not.toHaveProperty('adIdentifiers');
    expect(event).toHaveProperty('userData');
  });

  it('claims consent only for `granted`', () => {
    expect(eventOf({ consent: 'granted' }).consent).toEqual({
      adUserData: 'CONSENT_GRANTED',
      adPersonalization: 'CONSENT_GRANTED',
    });
    for (const consent of ['unknown', 'denied', '', undefined, true] as 'unknown'[]) {
      expect(eventOf({ consent }), String(consent)).not.toHaveProperty('consent');
    }
  });
});

describe('the value', () => {
  const YEN = { ...CONTEXT, currency: 'JPY', currencyDigits: 0 };
  const value = (valueMinor: number, currency: string | null, ctx = CONTEXT) => {
    const event = eventOf({ valueMinor, currency }, ctx);
    return [event.conversionValue, event.currency];
  };

  it('counts in the digits of its own currency', () => {
    expect(value(12_345, 'EUR')).toEqual([123.45, 'EUR']);
    expect(value(12_345, 'JPY')).toEqual([12_345, 'JPY']);
    expect(value(12_345, 'KWD')).toEqual([12.345, 'KWD']);
    expect(value(12_345, 'CLF')).toEqual([1.2345, 'CLF']);
    expect(value(12_345, 'EUR', YEN)).toEqual([123.45, 'EUR']);
    expect(value(12_345, 'USD', YEN)).toEqual([123.45, 'USD']);
    expect(value(12_345, null, YEN)).toEqual([12_345, 'JPY']);
    expect(value(0, null)).toEqual([0, 'USD']);
  });

  it("throws when the digits of the context are not those of the account's currency", () => {
    const ctx = { ...CONTEXT, currency: 'HUF', currencyDigits: 2 };
    expect(() => value(12_345, null, ctx)).toThrow(TypeError);
    expect(() => value(12_345, 'HUF', ctx)).toThrow(TypeError);
    expect(value(12_345, 'EUR', ctx)).toEqual([123.45, 'EUR']);
    expect(value(12_345, 'HUF')).toEqual([12_345, 'HUF']);
  });

  it('knows the same currencies as the platform, all of them and no other, with the same digits', () => {
    // The second list holds withdrawn codes that the first has no more.
    const codes = [...new Set([...CURRENCY_CODES, ...Object.keys(DIGITS_NOT_TWO)])];
    expect(codes.length).toBeGreaterThan(150);
    expect(currencyDigits).toEqual(
      Object.fromEntries(codes.map((code) => [code, digitsOfPlatform(code)])),
    );
  });

  it('refuses a result in a currency nobody knows by itself, with and without a value', () => {
    for (const currency of ['XYZ', 'ABC', 'TOS']) {
      for (const valueMinor of [12_345, null]) {
        const input = inputOf({ currency, valueMinor }, {});
        expect(eventsOf(build(input))).toHaveLength(1);
        expect(codesOf(input)).toEqual(['currency_not_valid', null]);
      }
    }
  });

  it('throws for a value in the currency of the account when nobody knows that one', () => {
    const ctx = { ...CONTEXT, currency: 'XYZ' };
    expect(() => value(12_345, null, ctx)).toThrow(TypeError);
    expect(value(12_345, 'EUR', ctx)).toEqual([123.45, 'EUR']);
  });
});

// ---------- what comes back ----------

describe('an answer', () => {
  const three = inputOf({ key: 'a' }, { key: 'b' }, { key: 'c' });

  it('has one entry for each result in its place, also when a key comes twice', () => {
    const input = inputOf(
      { key: 'same' },
      { key: 'same', kind: 'lost' },
      { key: 'same', clickIds: { gclid: 'ExampleGclid0002' } },
      { key: 'other', clickIds: {} },
      { key: 'same', clickIds: { gclid: 'ExampleGclid0003' } },
    );
    expect(codesOf(input)).toEqual([null, 'not_supported', null, 'no_match_key', null]);
    const second = violating(400, ['events.events[1].ad_identifiers.gclid', 'WRONG']);
    expect(codesOf(input, second)).toEqual([
      'not_processed',
      'not_supported',
      'WRONG',
      'no_match_key',
      'not_processed',
    ]);
  });

  it('gives the refusals whatever the harmless read brought', () => {
    const input = inputOf({ kind: 'lost' }, { clickIds: {} });
    const nothing: WireResponse = { status: 200, headers: {}, body: new Uint8Array() };
    const named = violating(400, ['events.events[0].currency', 'WRONG']);
    for (const response of [ACCEPTED, nothing, named, answer(401, {}), answer(503, {})]) {
      expect(codesOf(input, response)).toEqual(['not_supported', 'no_match_key']);
    }
  });

  it('counts nothing as sent when the answer cannot be read', () => {
    for (const body of ['', 'x', '[]', 'null']) {
      const response = { status: 200, headers: {}, body: new TextEncoder().encode(body) };
      expect(sendResults.parse(CONTEXT, three, response), body).toMatchObject({
        ok: false,
        error: { class: 'unknown', outcome: 'unknown' },
      });
    }
  });

  it('blames single results only for a status 400', () => {
    const named: [string, string] = ['events.events[1].currency', 'INVALID_CURRENCY_CODE'];
    expect(codesOf(three, violating(400, named))).toEqual([
      'not_processed',
      'INVALID_CURRENCY_CODE',
      'not_processed',
    ]);
    for (const [status, wanted, outcome] of [
      [401, 'auth', 'not_applied'],
      [403, 'permission', 'not_applied'],
      [404, 'notFound', 'not_applied'],
      [429, 'rate', 'not_applied'],
      [500, 'transient', 'unknown'],
      [503, 'transient', 'unknown'],
    ] as const) {
      expect(
        sendResults.parse(CONTEXT, three, violating(status, named)),
        `${status}`,
      ).toMatchObject({ ok: false, error: { class: wanted, outcome } });
    }
  });

  it('gives the error that names no event to the whole answer, wherever it stands', () => {
    const event: [string, string] = ['events.events[0].currency', 'INVALID_CURRENCY_CODE'];
    for (const field of [
      'destinations[0].product_destination_id',
      '',
      'events',
      'events.events',
      'events.events[]',
      'events.events[x].currency',
      'events.events[-1].currency',
      'events.events[3].currency',
      'events.events[99999999999999999999999].currency',
      'other.events[0].currency',
    ]) {
      for (const violations of [
        [event, [field, 'OTHER']],
        [[field, 'OTHER'], event],
      ] as [string, string][][]) {
        expect(sendResults.parse(CONTEXT, three, violating(400, ...violations)), field).toEqual({
          ok: false,
          error: {
            class: 'invalid',
            code: 'OTHER',
            message: 'Description of OTHER',
            retryAfterMs: null,
            field: field || null,
            outcome: 'not_applied',
          },
        });
      }
    }
  });

  it('waits six hours for a conversion that is too new, whatever else is wrong (C15)', () => {
    const event: [string, string] = ['events.events[1].currency', 'INVALID_CURRENCY_CODE'];
    const terms: [string, string] = ['destinations[0]', 'NOT_ALLOWLISTED'];
    for (const field of ['events.events[2]', 'destinations[0].product_destination_id', '']) {
      const response = violating(400, event, terms, [field, TOO_NEW_REASON]);
      expect(sendResults.parse(CONTEXT, three, response), field).toMatchObject({
        ok: false,
        error: {
          class: 'rate',
          code: TOO_NEW_REASON,
          retryAfterMs: 21_600_000,
          outcome: 'not_applied',
        },
      });
    }
  });

  it('says that a person must act when terms are not accepted, whatever the status (C16)', () => {
    expect(ACCOUNT_REASONS).toHaveLength(6);
    for (const reason of ACCOUNT_REASONS) {
      for (const status of [400, 403, 412]) {
        const named = violating(status, ['events.events[1].user_data', reason]);
        expect(errorsOf(three, named), reason).toMatchObject([
          { class: 'rate', code: 'not_processed', outcome: 'not_applied' },
          { class: 'permission', code: reason, retryAfterMs: null, outcome: 'not_applied' },
          { class: 'rate', code: 'not_processed', outcome: 'not_applied' },
        ]);
        const whole = violating(status, ['destinations[0].operating_account', reason]);
        expect(sendResults.parse(CONTEXT, three, whole), reason).toMatchObject({
          ok: false,
          error: { class: 'permission', code: reason, outcome: 'not_applied' },
        });
      }
    }
  });
});

// ---------- personal data ----------

describe('personal data', () => {
  const random = mulberry32(41_624);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const number = (digits: number) =>
    String(Math.floor(random() * 10 ** digits)).padStart(digits, '0');

  interface Person {
    result: WireResult;
    email: string;
    /** The number without `+`, such as `12025550123`. */
    phone: string;
  }
  function person(i: number): Person {
    const domain = pick([
      'example.com',
      'Example.com',
      'gmail.com',
      'googlemail.com',
      'mail.example',
    ]);
    const email = `${pick(['jane', 'Omar', 'li.wei', 'anne-marie'])}.${number(6)}${pick(['', '+roof', '.x'])}@${domain}`;
    const line = `55501${number(2)}`;
    const area = pick(['202', '212', '415', '512', '800']);
    const phone = pick([
      `+1${area}${line}`,
      `+1 (${area}) ${line.slice(0, 3)}-${line.slice(3)}`,
      `${area}-${line.slice(0, 3)}-${line.slice(3)}`,
    ]);
    const has = random();
    const at = pick([
      BASE.at,
      BASE.at,
      BASE.at,
      '2026-12-22T09:30:00.000Z',
      '2026-01-01T00:00:00Z',
    ]);
    const result: WireResult = {
      ...BASE,
      key: `result-${i}`,
      kind: pick(['qualified', 'won', 'qualified', 'won', 'lost']),
      at,
      valueMinor: pick([null, 0, 12_345]),
      currency: pick([null, 'EUR', 'JPY', 'eur']),
      clickIds: pick([{}, {}, {}, { gclid: 'G1' }, { fbclid: 'F1' }, { wbraid: 'c'.repeat(201) }]),
      email: has < 0.1 ? null : pick([email, ` ${email} `, email, email.replace('@', ' ')]),
      phone: has > 0.9 ? null : phone,
      consent: pick(['granted', 'unknown']),
    };
    return { result, email, phone: `1${area}${line}` };
  }

  /** Every way in which a value could stand readable in a text. */
  function formsOf({ result, email, phone }: Person): string[] {
    const mail = [email, email.toLowerCase()];
    const [name = '', domain = ''] = email.toLowerCase().split('@');
    mail.push(name, `${name.replace(/\+.*/, '').replaceAll('.', '')}@${domain}`);
    const phones = [phone, phone.slice(1), result.phone ?? phone, `+${phone}`];
    const plain = [...mail, ...phones, ...(result.email === null ? [] : [result.email])];
    return plain.flatMap((text) => {
      const bytes = Buffer.from(text);
      // In base64 a text looks different at each of three places; its middle is always there.
      const base64 = [0, 1, 2].flatMap((shift) => {
        const all = Buffer.concat([Buffer.alloc(shift, 'x'), bytes]).toString('base64');
        const inner = all.slice(4, -4);
        return [inner, inner.replaceAll('+', '-').replaceAll('/', '_')];
      });
      const form = new URLSearchParams({ x: text }).toString().slice(2);
      return [text, encodeURIComponent(text), form, bytes.toString('hex'), ...base64];
    });
  }
  const formsByKey = new Map<string, string[]>();
  /** The same forms in small letters, worked out once for each person. */
  function smallFormsOf(one: Person): string[] {
    const known = formsByKey.get(one.result.key);
    if (known !== undefined) return known;
    const forms = [...new Set(formsOf(one).map((form) => form.toLowerCase()))];
    // A shorter one could stand somewhere by chance.
    if (forms.some((form) => form.length < 8)) throw new Error('a form is too short');
    formsByKey.set(one.result.key, forms);
    return forms;
  }
  function expectNoneIn(text: string, people: readonly Person[]): void {
    const small = text.toLowerCase();
    for (const one of people) {
      const found = smallFormsOf(one).find((form) => small.includes(form));
      if (found !== undefined) throw new Error(`${one.result.key}: ${found}`);
    }
  }

  const people = Array.from({ length: 500 }, (_, i) => person(i));

  it('the search finds each way of writing a value', () => {
    const [one] = people as [Person];
    for (const form of formsOf(one)) {
      expect(() => expectNoneIn(`{"x":"-${form}-"}`, [one]), form).toThrow();
    }
  });

  it('personal data: no plain e-mail or phone in a built request', () => {
    let hashes = 0;
    let refusals = 0;
    for (let from = 0; from < people.length; from += 10) {
      const some = people.slice(from, from + 10);
      const input = inputOf(...some.map(({ result }) => result));
      const request = build(input);
      expectNoneIn(JSON.stringify(request), some);
      const events = eventsOf(request);
      for (const event of events) {
        const { userIdentifiers = [] } = (event.userData ?? {}) as { userIdentifiers?: Json[] };
        for (const identifier of userIdentifiers) {
          hashes += 1;
          expect(Object.values(identifier)).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);
        }
      }
      const failed = violating(400, ['events.events[0].user_data.user_identifiers[0]', 'WRONG']);
      for (const response of [ACCEPTED, failed, answer(400, {}), answer(503, {})]) {
        const got = sendResults.parse(CONTEXT, input, response);
        expectNoneIn(JSON.stringify(got), some);
        if (response === ACCEPTED && got.ok) {
          refusals += got.value.filter(({ error }) => error !== null).length;
        }
      }
      for (const { result } of some) {
        // A broken member holds the values themselves: the message must not quote it.
        for (const broken of [
          { ...result, at: `${result.email} ${result.phone}` },
          { ...result, kind: result.email as 'won' },
        ]) {
          let message = '';
          try {
            build({ conversionId: '888', results: [broken] });
          } catch (error) {
            message = `${(error as Error).message} ${(error as Error).stack?.split('\n')[0]}`;
          }
          expect(message).not.toBe('');
          expectNoneIn(message, some);
        }
      }
    }
    // The search looked at something.
    expect(hashes).toBeGreaterThan(150);
    expect(refusals).toBeGreaterThan(100);
  });
});
