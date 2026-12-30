// Results back to TikTok (Q41.918): which go, which stay out and why, what an answer means for each,
// and that nothing plain about a person leaves. Also the event sets they are sent to.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createConversion, listConversions } from '../src/conversions.ts';
import { sendResults } from '../src/results.ts';
import words from '../src/vendor/words.json' with { type: 'json' };
import type { SendResultsOutput, WireContext, WireResponse, WireResult } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf } from './support.ts';

const CRM = 'crm:7500000000000000001';
const OFFLINE = 'offline:7500000000000000101';
const SOURCES = [CRM, OFFLINE];
const LEAD_ID = '7300000000000000001';
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const HASHES = { email: sha('alice_abc@gmail.com'), phone: sha('+12133734253') };

const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2026-12-22T15:00:00Z',
};
/** Goes to both sorts of event set. */
const good = (key: string, more: Partial<WireResult> = {}): WireResult => ({
  key,
  kind: 'won',
  at: '2026-12-21T10:15:30.900Z',
  valueMinor: 1_250_050,
  currency: 'USD',
  clickIds: {},
  platformLeadId: LEAD_ID,
  email: ' ALICE_abc@gmail.com ',
  phone: '(+1)2133734253',
  consent: 'granted',
  ...more,
});

interface Event {
  event: string;
  event_time: number;
  event_id: string;
  user?: { email?: string; phone?: string };
  properties?: { currency: string; value: number };
  lead?: { lead_id: string; lead_event_source: string };
}
const eventsOf = (conversionId: string, results: WireResult[], own = ctx): Event[] =>
  JSON.parse(sendResults.build(own, { conversionId, results }).body as string).data;
const oneOf = (conversionId: string, more: Partial<WireResult>, own = ctx) =>
  eventsOf(conversionId, [good('a', more)], own)[0];

const json = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: bytesOf(typeof body === 'string' ? body : JSON.stringify(body)),
});
const answerOf = (conversionId: string, results: WireResult[], response = json({ code: 0 })) =>
  sendResults.parse(ctx, { conversionId, results }, response);
function entriesOf(...args: Parameters<typeof answerOf>): SendResultsOutput {
  const answer = answerOf(...args);
  if (!answer.ok) throw new Error(answer.error.code);
  return answer.value;
}

describe('an event', () => {
  it('has the lead id for a CRM event set and the hashes with consent', () => {
    expect(oneOf(CRM, {})).toEqual({
      event: 'won',
      event_time: Date.UTC(2026, 11, 21, 10, 15, 30) / 1_000,
      event_id: 'a',
      user: HASHES,
      properties: { currency: 'USD', value: 12_500.5 },
      lead: { lead_id: LEAD_ID, lead_event_source: 'crm' },
    });
    for (const kind of ['qualified', 'won', 'lost'] as const) {
      expect(oneOf(CRM, { kind })?.event).toBe(kind);
    }
  });

  it('has only the hashes for an offline event set', () => {
    expect(oneOf(OFFLINE, {})).toEqual({
      event: 'Purchase',
      event_time: Date.UTC(2026, 11, 21, 10, 15, 30) / 1_000,
      event_id: 'a',
      user: HASHES,
      properties: { currency: 'USD', value: 12_500.5 },
    });
  });

  it('leaves out a number or an address that cannot be read', () => {
    for (const conversionId of SOURCES) {
      expect(oneOf(conversionId, { phone: '070-123 45 67' })?.user).toEqual({
        email: HASHES.email,
      });
      expect(oneOf(conversionId, { email: 'alice' })?.user).toEqual({ phone: HASHES.phone });
    }
    expect(oneOf(CRM, { email: '', phone: 'call me' })).not.toHaveProperty('user');
  });

  it('never has a click id', () => {
    const clickIds = { ttclid: 'E.C.P.made-up', gclid: 'made-up-too' };
    for (const conversionId of SOURCES) {
      const request = sendResults.build(ctx, {
        conversionId,
        results: [good('a', { clickIds })],
      });
      expect(request.body).not.toContain('made-up');
    }
  });
});

describe('without consent', () => {
  it('a CRM event has the lead id and no hash', () => {
    const [event, other] = eventsOf(CRM, [good('a', { consent: 'unknown' }), good('b')]);
    expect(event).not.toHaveProperty('user');
    expect(event?.lead?.lead_id).toBe(LEAD_ID);
    expect(other?.user).toEqual(HASHES);
  });

  it('an offline event does not go', () => {
    expect(oneOf(OFFLINE, { consent: 'unknown' })).toBeUndefined();
  });

  it('means anything but granted', () => {
    for (const consent of ['', 'GRANTED', 'denied', null, undefined, true]) {
      const more = { consent: consent as WireResult['consent'] };
      expect(oneOf(CRM, more)).not.toHaveProperty('user');
      expect(oneOf(OFFLINE, more)).toBeUndefined();
    }
  });
});

describe('the value', () => {
  it('goes without value and currency when TikTok lacks the currency', () => {
    for (const currency of ['BGN', 'XXX', 'usd', '', 'constructor']) {
      for (const conversionId of SOURCES) {
        const event = oneOf(conversionId, { currency });
        expect(event?.event_id).toBe('a');
        expect(event).not.toHaveProperty('properties');
      }
    }
  });

  it('needs both an amount and a currency', () => {
    expect(oneOf(CRM, { valueMinor: null })).not.toHaveProperty('properties');
    expect(oneOf(CRM, { currency: null })).not.toHaveProperty('properties');
    expect(oneOf(CRM, { valueMinor: 0 })?.properties).toEqual({ currency: 'USD', value: 0 });
  });

  it.each([
    ['JPY', 12_345, 12_345],
    ['SEK', 1, 0.01],
    ['KWD', 1_234_567, 1_234.567],
    ['HUF', 500, 500],
    ['EUR', 1_005, 10.05],
    ['USD', 999_999_999, 9_999_999.99],
  ])('counts %s in its own digits, whatever the account has', (currency, valueMinor, value) => {
    const yen = { ...ctx, currency: 'JPY', currencyDigits: 0 };
    const dinar = { ...ctx, currency: 'KWD', currencyDigits: 3 };
    for (const own of [ctx, yen, dinar]) {
      expect(oneOf(CRM, { currency, valueMinor }, own)?.properties).toEqual({ currency, value });
    }
  });

  it('is left out when a JSON number cannot hold it, and the event still goes', () => {
    const event = oneOf(CRM, { valueMinor: Number.MAX_SAFE_INTEGER });
    expect(event?.event_id).toBe('a');
    expect(event).not.toHaveProperty('properties');
  });

  it('knows the 62 currencies of the page, with the digits our amounts are stored with', () => {
    const table = Object.entries(words.resultCurrencies);
    expect(table).toHaveLength(62);
    for (const [currency, digits] of table) {
      // As in the test of @erp/money, whose table this one must equal.
      const format = new Intl.NumberFormat('en', { style: 'currency', currency });
      expect(digits, currency).toBe(format.resolvedOptions().maximumFractionDigits);
    }
  });
});

describe('a result that cannot go', () => {
  const DAY = 86_400_000;
  const at = (ms: number) => new Date(Date.parse(ctx.now) + ms).toISOString();
  const OWN_NUMBER = { platformLeadId: '12133734253' };
  const cases: [string, string, Partial<WireResult>, string, string][] = [
    ['older than 28 days', CRM, { at: at(-28 * DAY - 1) }, 'too_old', 'at'],
    ['older than 28 days', OFFLINE, { at: at(-28 * DAY - 1) }, 'too_old', 'at'],
    ['in the future', CRM, { at: at(1) }, 'in_future', 'at'],
    ['in the future', OFFLINE, { at: at(1) }, 'in_future', 'at'],
    ['without a lead id', CRM, { platformLeadId: null }, 'no_match_key', 'platformLeadId'],
    ['with an empty lead id', CRM, { platformLeadId: '' }, 'no_match_key', 'platformLeadId'],
    ['with the lead id 0', CRM, { platformLeadId: '0' }, 'no_match_key', 'platformLeadId'],
    ['with another lead id', CRM, { platformLeadId: 'l:123' }, 'no_match_key', 'platformLeadId'],
    ['with its number as lead id', CRM, OWN_NUMBER, 'no_match_key', 'platformLeadId'],
    [
      'with a click id alone',
      CRM,
      { platformLeadId: null, email: null, phone: null, clickIds: { ttclid: 'x' } },
      'no_match_key',
      'platformLeadId',
    ],
    [
      'with a click id and a lead id alone',
      OFFLINE,
      { email: null, phone: null, clickIds: { ttclid: 'x' } },
      'no_match_key',
      'email',
    ],
    ['with unreadable keys', OFFLINE, { email: 'x', phone: '070' }, 'no_match_key', 'email'],
    ['without consent', OFFLINE, { consent: 'unknown' }, 'no_match_key', 'consent'],
    ['of kind qualified', OFFLINE, { kind: 'qualified' }, 'kind_not_supported', 'kind'],
    ['of kind lost', OFFLINE, { kind: 'lost' }, 'kind_not_supported', 'kind'],
    ['of no kind', CRM, { kind: 'constructor' as 'won' }, 'kind_not_supported', 'kind'],
    ['on no day', CRM, { at: '2026-02-30T10:00:00Z' }, 'day_invalid', 'at'],
    ['without a time zone', CRM, { at: '2026-12-21T10:00:00' }, 'day_invalid', 'at'],
    ['with a debt', CRM, { valueMinor: -1 }, 'amount_invalid', 'valueMinor'],
    ['with a broken amount', OFFLINE, { valueMinor: 1.5 }, 'amount_invalid', 'valueMinor'],
  ];

  it.each(cases)(
    '%s, to %s: alone and among good ones',
    (_name, conversionId, more, code, field) => {
      const error = {
        class: 'invalid',
        code,
        message: `ads-wire-tiktok: ${code}: ${field}`,
        retryAfterMs: null,
        field,
        outcome: 'not_applied',
      };
      const bad = (key: string) => good(key, more);
      expect(eventsOf(conversionId, [bad('x')])).toEqual([]);
      expect(entriesOf(conversionId, [bad('x')])).toEqual([{ key: 'x', error }]);

      const mixed = [bad('x'), good('a'), bad('y'), good('b'), bad('z')];
      expect(eventsOf(conversionId, mixed).map((event) => event.event_id)).toEqual(['a', 'b']);
      expect(entriesOf(conversionId, mixed)).toEqual([
        { key: 'x', error },
        { key: 'a', error: null },
        { key: 'y', error },
        { key: 'b', error: null },
        { key: 'z', error },
      ]);
    },
  );

  it.each([
    'won-2133734253',
    '+1 (213) 373-4253',
    'Alice_abc@gmail.com:1',
    'x alice_abc@gmail.com',
  ])('has the address or the number of the person in its key: "%s"', (key) => {
    for (const conversionId of SOURCES) {
      // Without consent it must not leave either.
      const consent = conversionId === CRM ? 'unknown' : 'granted';
      const mixed = [good('a'), good(key, { consent }), good('b')];
      expect(eventsOf(conversionId, mixed).map((event) => event.event_id)).toEqual(['a', 'b']);
      const [first, own, last] = entriesOf(conversionId, mixed);
      expect([first?.error, last?.error]).toEqual([null, null]);
      expect(own?.error).toMatchObject({ code: 'id_invalid', field: 'key' });
      expect(own?.error?.message).toBe('ads-wire-tiktok: id_invalid: key');
    }
  });

  it('is none whose ids only look like a number', () => {
    // A lead id of 19 digits that happens to hold the digits of the number, and a short number.
    expect(oneOf(CRM, { platformLeadId: '7302133734253000001' })).toBeDefined();
    expect(oneOf(CRM, { platformLeadId: '71247185198338' })).toBeDefined();
    expect(eventsOf(CRM, [good('evt-70', { phone: '070', email: 'v' })])).toHaveLength(1);
  });

  it('is none that is exactly 28 days old or of this moment', () => {
    for (const time of [at(-28 * DAY), at(0), '2026-12-22T16:00:00+01:00']) {
      expect(oneOf(CRM, { at: time }), time).toBeDefined();
    }
  });
});

describe('the answer', () => {
  const mixed = [good('a'), good('b', { platformLeadId: null }), good('a'), good('c')];
  const keys = ['a', 'b', 'a', 'c'];

  it('has one entry per result, in order, also for repeated keys', () => {
    expect(eventsOf(CRM, mixed).map((event) => event.event_id)).toEqual(['a', 'a', 'c']);
    const value = entriesOf(CRM, mixed);
    expect(value.map(({ key }) => key)).toEqual(keys);
    expect(value.map(({ error }) => error?.code ?? null)).toEqual([
      null,
      'no_match_key',
      null,
      null,
    ]);
  });

  it('with 20001 is unknown for each one sent', () => {
    const value = entriesOf(CRM, mixed, json({ code: 20001, message: 'Partially successful.' }));
    expect(value.map(({ key }) => key)).toEqual(keys);
    expect(value.map(({ error }) => [error?.class, error?.code, error?.outcome])).toEqual([
      ['unknown', '20001', 'unknown'],
      ['invalid', 'no_match_key', 'not_applied'],
      ['unknown', '20001', 'unknown'],
      ['unknown', '20001', 'unknown'],
    ]);
  });

  it.each([
    [json({ code: 40002, message: 'no' }), 'invalid', '40002', 'not_applied'],
    [json({ code: 40105, message: 'no' }), 'auth', '40105', 'not_applied'],
    [json({ code: 40100, message: 'no' }), 'rate', '40100', 'not_applied'],
    [json({ code: 50000, message: 'no' }), 'transient', '50000', 'unknown'],
    [json({ message: 'OK' }), 'unknown', 'http_200', 'unknown'],
    [json('busy', 502), 'transient', 'http_502', 'unknown'],
  ])('with another code is the error of the whole request (%#)', (response, cls, code, outcome) => {
    const answer = answerOf(CRM, mixed, response);
    expect(answer).toMatchObject({ ok: false, error: { class: cls, code, outcome } });
  });
});

describe('the input', () => {
  const build = (conversionId: string, results: WireResult[] = [], own = ctx) =>
    sendResults.build(own, { conversionId, results });

  it('names an event set of ours', () => {
    const wrong = ['', '7500000000000000001', 'crm:', 'crm:x', 'CRM:1', 'web:1', 'crm:1:2'];
    for (const id of [...wrong, ' crm:1', 'crm:1\n', 'crm:1 ']) {
      expectRefusal(() => build(id), 'id_invalid', 'conversionId');
    }
    expect(JSON.parse(build(OFFLINE).body as string)).toEqual({
      event_source: 'offline',
      event_source_id: '7500000000000000101',
      data: [],
    });
  });

  it('has a key for every result and a time that exists', () => {
    expectRefusal(() => build(CRM, [good('a'), good('')]), 'id_invalid', 'key');
    expectRefusal(() => build(CRM, [], { ...ctx, now: '2026-12-22' }), 'day_invalid', 'now');
  });
});

describe('no plain personal data', () => {
  const LETTERS = 'qwxzjkvbyh';
  const CODES = ['+46 70-', '0046 (0)70 ', '(+1)213 37', '+1 (415) 7', '070-', '+44 7400 '];
  /** Digits spelled with letters that no word of ours has in this order. */
  const word = (n: number) => [...String(n * 7_919 + 100_003)].map((d) => LETTERS[+d]).join('');
  const digits = (n: number) => String(123_457 + n * 1_733);

  /** Every second one is spelled in another way; some numbers cannot be read. */
  const people = Array.from({ length: 500 }, (_, i) => {
    const name = `${word(i)}.${word(i + 1_000)}`;
    const email = `${name}@${word(i + 2_000)}.example`;
    const code = CODES[i % CODES.length] as string;
    return {
      email: i % 2 === 0 ? email : `  ${email.toUpperCase()} `,
      phone: `${code}${digits(i)}`,
      e164: `+${`${code}${digits(i)}`.replace(/^00/, '').replace('(0)', '').replace(/\D/g, '')}`,
    };
  });

  /** Every part of six characters of what a person gave, as given, in lower case, digits only. */
  const parts = new Set(
    people.flatMap(({ email, phone, e164 }) =>
      [email, email.trim(), phone, phone.replace(/\D/g, ''), e164].flatMap((text) =>
        Array.from({ length: text.length - 5 }, (_, i) => text.slice(i, i + 6).toLowerCase()),
      ),
    ),
  );
  // A hash can hold six of the digits by chance, so the right hashes are taken out first; whatever
  // else stands there is searched.
  const hashes = new Set(
    people.flatMap(({ email, e164 }) => [sha(email.trim().toLowerCase()), sha(e164)]),
  );

  function expectNothingPlain(text: string, where: string): void {
    const rest = text
      .toLowerCase()
      .replace(/[0-9a-f]{64}/g, (hash) => (hashes.has(hash) ? '#' : hash));
    const found = Array.from({ length: Math.max(rest.length - 5, 0) }, (_, i) =>
      rest.slice(i, i + 6),
    ).filter((part) => parts.has(part));
    expect(found, where).toEqual([]);
  }
  function told(run: () => unknown): string {
    try {
      return JSON.stringify(run());
    } catch (error) {
      const { message, stack, cause } = error as Error;
      // Without the folder of the checkout: a long number in its name is a piece of some phone number.
      return `${message}\n${stack?.replaceAll(process.cwd(), '')}\n${JSON.stringify(cause)}`;
    }
  }

  const results = people.map(({ email, phone }, i) =>
    good(`event-${LETTERS[i % 10]}`, {
      email,
      phone,
      kind: (['won', 'qualified', 'lost', 'won'] as const)[i % 4] as WireResult['kind'],
      consent: i % 5 === 0 ? 'unknown' : 'granted',
      platformLeadId: i % 7 === 0 ? null : LEAD_ID,
      at: i % 11 === 0 ? '2025-01-01T00:00:00Z' : '2026-12-21T10:15:30Z',
    }),
  );

  it('finds one that is there', () => {
    const { email, phone, e164 } = people[2] as (typeof people)[number];
    for (const text of [email.slice(3, 9), phone.slice(-6), e164.slice(0, 6), sha('x') + e164]) {
      expect(() => expectNothingPlain(`{"a":"${text}"}`, 'the search')).toThrow();
    }
  });

  it('stands in a body, an address or a header, and the hashes do', () => {
    for (const conversionId of SOURCES) {
      const request = sendResults.build(ctx, { conversionId, results });
      expectNothingPlain(JSON.stringify(request), conversionId);
      const sent = eventsOf(conversionId, results).flatMap(({ user }) => Object.values(user ?? {}));
      expect(sent.length).toBeGreaterThan(150);
      for (const hash of sent) expect(hashes.has(hash)).toBe(true);
    }
  });

  it('stands in an answer or an error', () => {
    const bodies = [{ code: 0 }, { code: 20001, message: 'x' }, { code: 40002, message: 'x' }, 'x'];
    for (const conversionId of SOURCES) {
      for (const body of bodies) {
        const answer = answerOf(conversionId, results, json(body));
        expectNothingPlain(JSON.stringify(answer), `${conversionId} ${JSON.stringify(body)}`);
      }
    }
  });

  it('stands in a refusal', () => {
    const [{ email }] = people as [(typeof people)[number]];
    const refusals = [
      () => sendResults.build(ctx, { conversionId: CRM, results: [...results, ...results] }),
      () => sendResults.build({ ...ctx, now: email }, { conversionId: CRM, results }),
      () => sendResults.build(ctx, { conversionId: email, results }),
      () => sendResults.build(ctx, { conversionId: CRM, results: [good('', { email })] }),
      () => sendResults.build(ctx, { conversionId: CRM, results: [good('{{secret:x', { email })] }),
    ];
    for (const [i, run] of refusals.entries()) {
      expect(run, `refusal ${i}`).toThrow(TypeError);
      expectNothingPlain(told(run), `refusal ${i}`);
    }
  });

  it('gets out by another field', () => {
    for (const { email, phone, e164 } of people.slice(0, 60)) {
      for (const text of [email, phone, e164, phone.replace(/\D/g, ''), e164.slice(1)]) {
        const wrong = [
          { key: text },
          { platformLeadId: text },
          { currency: text },
          { at: text },
          { kind: text as 'won' },
          { consent: text as 'unknown' },
          { clickIds: { ttclid: text } },
          { valueMinor: text as unknown as number },
        ];
        for (const more of wrong) {
          for (const conversionId of SOURCES) {
            const input = { conversionId, results: [good('a', { email, phone, ...more })] };
            const where = Object.keys(more).join();
            expectNothingPlain(
              told(() => sendResults.build(ctx, input)),
              where,
            );
            expectNothingPlain(
              told(() => {
                const answer = sendResults.parse(ctx, input, json({ code: 0 }));
                // The key goes back to the caller as it came.
                return answer.ok ? answer.value.map(({ error }) => error) : answer;
              }),
              where,
            );
          }
        }
      }
    }
  });
});

describe('listConversions', () => {
  const input = (cursor: string | null) => ({ cursor });

  it('asks for the CRM event sets, then for the offline ones, and ends', () => {
    const urls: string[] = [];
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const { url } = listConversions.build(ctx, input(cursor));
      urls.push(url);
      const list = url.includes('/crm/list/') ? 'crm_event_sets' : 'event_set_list';
      const body = `{"code":0,"data":{"${list}":[{"event_set_id":7500000000000000009,"name":"Same"}]}}`;
      const answer = listConversions.parse(ctx, input(cursor), json(body));
      if (!answer.ok) throw new Error(answer.error.code);
      ids.push(...answer.value.items.map(({ id }) => id));
      cursor = answer.value.nextCursor;
    } while (cursor !== null && urls.length < 5);
    const base = 'https://business-api.tiktok.com/open_api/v1.3';
    expect(urls).toEqual([
      `${base}/crm/list/?advertiser_id=${ctx.accountId}`,
      `${base}/offline/get/?advertiser_id=${ctx.accountId}`,
    ]);
    // The same number in both lists: the sort keeps them apart, and no digit is lost.
    expect(ids).toEqual(['crm:7500000000000000009', 'offline:7500000000000000009']);
    for (const id of ids) expect(eventsOf(id, [good('a')])).toHaveLength(1);
  });

  it('takes only its own cursor', () => {
    for (const cursor of ['', 'crm', 'offline:1', 'OFFLINE', 'constructor']) {
      expectRefusal(() => listConversions.build(ctx, input(cursor)), 'cursor', 'cursor');
    }
  });

  it.each([
    [{}, 'crm_event_sets'],
    [{ event_set_list: [] }, 'crm_event_sets'],
    [{ crm_event_sets: [{ name: 'a' }] }, 'event_set_id'],
    [{ crm_event_sets: [{ event_set_id: '0', name: 'a' }] }, 'event_set_id'],
    [{ crm_event_sets: [{ event_set_id: '1' }] }, 'name'],
  ])('does not hide what it cannot read (%#)', (data, field) => {
    const answer = listConversions.parse(ctx, input(null), json({ code: 0, data }));
    expect(answer).toMatchObject({ ok: false, error: { code: 'answer_incomplete', field } });
  });
});

describe('createConversion', () => {
  const build = (name: string) => createConversion.build(ctx, { name, kind: 'won' });

  it('sends the trimmed name, at most 40 characters', () => {
    const name = 'n'.repeat(40);
    expect(JSON.parse(build(`  ${name}\n`).body as string)).toEqual({
      advertiser_id: ctx.accountId,
      name,
    });
    expectRefusal(() => build(`${name}n`), 'too_long', 'name');
    for (const empty of ['', '   '])
      expectRefusal(() => build(empty), 'text_not_supported', 'name');
  });

  it('answers an id that sendResults takes', () => {
    const response = json('{"code":0,"data":{"event_set_id":7500000000000000009}}');
    const answer = createConversion.parse(ctx, { name: 'a', kind: 'won' }, response);
    expect(answer).toEqual({ ok: true, value: { id: 'crm:7500000000000000009' } });
    expect(eventsOf('crm:7500000000000000009', [good('a')])).toHaveLength(1);
  });

  it('is an error with the id 0', () => {
    const response = json({ code: 0, data: { event_set_id: '0' } });
    const answer = createConversion.parse(ctx, { name: 'a', kind: 'won' }, response);
    expect(answer).toMatchObject({ ok: false, error: { field: 'event_set_id' } });
  });
});
