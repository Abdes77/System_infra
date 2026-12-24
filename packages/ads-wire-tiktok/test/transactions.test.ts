// @vitest-environment node
// What a managed account needs beyond the wire (Q41.1212). An entry read wrong would free money to
// be sent again, and a closing read wrong cannot be undone. The requests and example answers stand
// here, written from TikTok's pages: a folder of `fixtures/` is a member of the wire.
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { managedExtras, wire } from '../src/index.ts';
import { EXTRA_NOTES } from '../src/notes.ts';
import type { Refusal } from '../src/refuse.ts';
import type { TransferEntry } from '../src/transactions.ts';
import type { WireContext, WireOperation, WireRequest } from '../src/wire.ts';
import { answerFault, leavesOf, TOKEN, withAt } from './harden/common.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf, expectRequest, FIXTURES, loadFixtures } from './support.ts';

const BC = '7000000000000000001';
const ACCOUNT = '7100000000000000001';
const OTHER = '7100000000000000009';
const ctx: WireContext = {
  accountId: BC,
  managerId: BC,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2026-12-23T12:00:00Z',
};
const { targetOf, listTransfers, transferRoom, closeAccount, listTrades, listLinkedIdentities } =
  managedExtras as Required<typeof managedExtras>;

type Any = WireOperation<never, unknown>;
const read = (operation: Any, input: object, body: string, context = ctx) =>
  operation.parse(context, input as never, { status: 200, headers: {}, body: bytesOf(body) });
const success = (data: unknown) => JSON.stringify({ code: 0, message: 'OK', data });
const refused = (operation: Any, input: object, code: Refusal, field: string, context = ctx) =>
  expectRefusal(() => operation.build(context, input as never), code, field);
const lacks = (field: string) => ({
  ok: false,
  error: { code: 'answer_incomplete', field, outcome: 'unknown' },
});
const differs = (field: string) => ({
  ok: false,
  error: { code: 'answer_differs', field, outcome: 'unknown' },
});

// ---------- whose account a request names ----------

const request = (url: string, body?: unknown): WireRequest => ({
  method: body === undefined ? 'GET' : 'POST',
  url: `https://business-api.tiktok.com/open_api/v1.3${url}`,
  headers: {},
  secrets: [],
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const query = (value: unknown) => encodeURIComponent(JSON.stringify(value));

describe('targetOf', () => {
  /** These name no one account, or name it only as a search word. */
  const NOBODY = [
    'listAccounts/build-center.json',
    'listAccounts/build-assets.json',
    'listAccounts/build-centers.json',
    'listAccounts/build-managed-later.json',
    'listAccounts/build-managed.json',
    'manager.createAccount/build-full.json',
    'manager.createAccount/build-plain.json',
    'manager.findAccounts/build-all-later.json',
    'manager.findAccounts/build-marker.json',
    'manager.readBalance/build.json',
    'sendResults/build.json',
  ];

  it('of every request of the package is the one account it names, or null', () => {
    const found: Record<string, string | null> = {};
    const wanted: Record<string, string | null> = {};
    for (const folder of readdirSync(FIXTURES).filter((name) => name !== 'leadHook')) {
      for (const fixture of loadFixtures(folder)) {
        if (fixture.kind !== 'build') continue;
        const where = `${folder}/${fixture.file}`;
        const { accountId } = fixture.input as { accountId?: string };
        found[where] = targetOf(fixture.request);
        // A request of the Business Center names the account of its input, every other its own.
        wanted[where] = NOBODY.includes(where) ? null : (accountId ?? fixture.account);
      }
    }
    expect(Object.keys(found).length).toBeGreaterThan(30);
    expect(found).toStrictEqual(wanted);
  });

  it('reads the query, the body and the filter', () => {
    const list = `/bc/account/transaction/get/?bc_id=${BC}&filtering=${query({ account_ids: [ACCOUNT] })}`;
    expect(targetOf(request(list))).toBe(ACCOUNT);
    expect(
      targetOf(request('/bc/advertiser/disable/', { bc_id: BC, advertiser_ids: [ACCOUNT] })),
    ).toBe(ACCOUNT);
    expect(targetOf(request('/bc/transfer/', { bc_id: BC, advertiser_id: ACCOUNT }))).toBe(ACCOUNT);
    expect(targetOf(request(`/identity/get/?advertiser_id=${ACCOUNT}`))).toBe(ACCOUNT);
  });

  const filtered = (ids: unknown) =>
    request(`/bc/account/transaction/get/?bc_id=${BC}&filtering=${query({ account_ids: ids })}`);
  it.each<[string, WireRequest]>([
    [
      'two in the body',
      request('/bc/advertiser/disable/', { bc_id: BC, advertiser_ids: [ACCOUNT, OTHER] }),
    ],
    ['none in the list', request('/bc/advertiser/disable/', { bc_id: BC, advertiser_ids: [] })],
    ['two in the filter', filtered([ACCOUNT, OTHER])],
    ['the same twice in the filter', filtered([ACCOUNT, ACCOUNT])],
    ['none in the filter', filtered([])],
    ['a filter that is no list', filtered(ACCOUNT)],
    ['a number in the filter', filtered([7])],
    ['another in the body', request(`/a/?advertiser_id=${ACCOUNT}`, { advertiser_id: OTHER })],
    ['the query twice', request(`/a/?advertiser_id=${ACCOUNT}&advertiser_id=${ACCOUNT}`)],
    ['a number as id', request('/bc/transfer/', { advertiser_id: 7 })],
    [
      'another account deeper',
      request('/a/', { advertiser_id: ACCOUNT, x: { advertiser_id: OTHER } }),
    ],
    [
      'our Business Center as the advertiser',
      request('/bc/transfer/', { bc_id: BC, advertiser_id: BC }),
    ],
    [
      'our Business Center in the filter',
      request(`/bc/account/transaction/get/?bc_id=${BC}&filtering=${query({ account_ids: [BC] })}`),
    ],
    [
      'the Business Center of the identities as the advertiser',
      request(`/identity/get/?advertiser_id=${BC}&identity_authorized_bc_id=${BC}`),
    ],
    ['only a Business Center', request('/bc/transfer/', { bc_id: BC, child_bc_id: OTHER })],
    [
      'another advertiser beside the filter',
      request(
        `/bc/account/transaction/get/?bc_id=${BC}&filtering=${query({ account_ids: [ACCOUNT], advertiser_ids: [OTHER] })}`,
      ),
    ],
    [
      'another account in a list of the body',
      request('/bc/transfer/', {
        bc_id: BC,
        advertiser_id: ACCOUNT,
        payees: [{ account_id: OTHER }],
      }),
    ],
    [
      'other accounts beside the list',
      request('/bc/advertiser/disable/', {
        bc_id: BC,
        advertiser_ids: [ACCOUNT],
        account_ids: [ACCOUNT, OTHER],
      }),
    ],
    [
      'the account only deeper inside',
      request('/bc/transfer/', { bc_id: BC, x: { advertiser_id: ACCOUNT } }),
    ],
    ['another host', { ...request('/a/'), url: `https://example.com/?advertiser_id=${ACCOUNT}` }],
  ])('is null with %s', (_name, value) => {
    expect(targetOf(value)).toBeNull();
  });
});

// ---------- each operation as TikTok's page says ----------

const DOCS = 'https://business-api.tiktok.com/portal/docs?id=';

const wanted = (method: 'GET' | 'POST', path: string, sent: object): WireRequest => {
  const url = `https://business-api.tiktok.com/open_api/v1.3${path}`;
  const token = { 'Access-Token': '{{secret:oauthAccessToken}}' };
  const secrets = ['oauthAccessToken' as const];
  if (method === 'POST') {
    const headers = { ...token, 'Content-Type': 'application/json' };
    return { method, url, headers, secrets, body: JSON.stringify(sent) };
  }
  const parts = Object.entries(sent).map(([name, value]) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return `${name}=${encodeURIComponent(text)}`;
  });
  return { method, url: `${url}?${parts.join('&')}`, headers: token, secrets };
};

const transactions = (page: number) => ({
  bc_id: BC,
  filtering: {
    account_ids: [ACCOUNT],
    start_time: '2026-11-30 00:00:00',
    end_time: '2026-12-23 23:59:59',
  },
  page,
  page_size: 50,
});
const span = {
  accountId: ACCOUNT,
  from: '2026-12-01T00:00:00Z',
  to: '2026-12-22T23:59:59Z',
  cursor: null,
};
const roomFields = [
  'budget_remaining',
  'budget_frequency_restriction',
  'budget_amount_restriction',
  'min_transferable_amount',
  'max_transferable_amount',
  'balance_info',
];

/** Name, the documentation page read on 2026-12-23, operation, input, request, whose it names. */
const REQUESTS: [string, string, Any, object, WireRequest, string | null][] = [
  [
    'listTransfers',
    '1792849810925569',
    listTransfers,
    span,
    wanted('GET', '/bc/account/transaction/get/', transactions(1)),
    ACCOUNT,
  ],
  [
    'listTransfers',
    '1792849810925569',
    listTransfers,
    { ...span, cursor: 'transfers:2:51' },
    wanted('GET', '/bc/account/transaction/get/', transactions(2)),
    ACCOUNT,
  ],
  [
    'transferRoom',
    '1739939106470913',
    transferRoom,
    { accountId: ACCOUNT },
    wanted('GET', '/advertiser/balance/get/', {
      bc_id: BC,
      filtering: { keyword: ACCOUNT },
      fields: roomFields,
      page: 1,
      page_size: 1,
    }),
    // The account stands in it as a search word only.
    null,
  ],
  [
    'closeAccount',
    '1752349244331009',
    closeAccount,
    { accountId: ACCOUNT },
    wanted('POST', '/bc/advertiser/disable/', { bc_id: BC, advertiser_ids: [ACCOUNT] }),
    ACCOUNT,
  ],
  [
    'listTrades',
    '1883256234796033',
    listTrades,
    { cursor: null },
    wanted('GET', '/bc/industry/get/', { lang: 'en' }),
    null,
  ],
  [
    'listLinkedIdentities',
    '1740218420781057',
    listLinkedIdentities,
    { accountId: ACCOUNT, cursor: null },
    wanted('GET', '/identity/get/', {
      advertiser_id: ACCOUNT,
      identity_type: 'BC_AUTH_TT',
      identity_authorized_bc_id: BC,
      page: 1,
      page_size: 100,
    }),
    ACCOUNT,
  ],
];

describe('the requests', () => {
  it.each(REQUESTS)('%s (doc %s)', (name, page, operation, input, expected, target) => {
    const built = operation.build(ctx, input as never);
    expectRequest(built, expected);
    expect(targetOf(built)).toBe(target);
    expect(EXTRA_NOTES[name]?.page).toBe(`${DOCS}${page}`);
    expect(operation.effect).toBe(name === 'closeAccount' ? 'change' : 'read');
    // What `accountOf` says of it: the Business Center, or the advertiser of the identities.
    if (name === 'listTrades') {
      // TADT's `accountOf` knows no such path, so it refuses: nothing is sent for it yet.
      expect(() => wire.accountOf(built)).toThrow('no account');
    } else {
      expect(wire.accountOf(built)).toBe(name === 'listLinkedIdentities' ? ACCOUNT : BC);
    }
  });

  it('have notes that say what is not confirmed', () => {
    const names = Object.keys(managedExtras).filter((n) => n !== 'platform' && n !== 'targetOf');
    expect(Object.keys(EXTRA_NOTES).sort()).toEqual(names.sort());
    for (const { confirmed, note, read: day } of Object.values(EXTRA_NOTES)) {
      expect(day).toBe('2026-12-23');
      expect(/not confirmed/i.test(note)).toBe(!confirmed);
    }
  });
});

/** The example answers of `docs/research/advertising-managed-tiktok.md`. */
describe("TikTok's examples", () => {
  const example = (values: object) => ({ account_id: ACCOUNT, bc_id: BC, ...values });
  const answered = (rows: object[], context: WireContext) => {
    const info = { page: 1, page_size: 50, total_number: rows.length, total_page: 1 };
    const body = success({ transaction_list: rows.map(example), page_info: info });
    return read(listTransfers, span, body, context);
  };

  it('two entries of ADD_BALANCE, with tax, in a currency without decimals', () => {
    const vnd = {
      transaction_type: 'ADD_BALANCE',
      amount_type: 'POSITIVE',
      subtotal: 200000,
      tax_amount: 21607,
      amount: 221607,
      currency: 'VND',
      timezone: 'UTC-05:00',
    };
    const rows = [
      { ...vnd, transaction_id: '9000000000000000001', create_time: '2026-12-01 09:00:00' },
      { ...vnd, transaction_id: '9000000000000000002', create_time: '2026-12-02 09:30:00' },
    ];
    const entry = { accountId: ACCOUNT, deltaMinor: 200000, outOfCenterMinor: 221607 };
    expect(answered(rows, { ...ctx, currency: 'VND', currencyDigits: 0 })).toStrictEqual({
      ok: true,
      value: {
        items: [
          { id: '9000000000000000001', ...entry, at: '2026-12-01T14:00:00Z', transfer: false },
          { id: '9000000000000000002', ...entry, at: '2026-12-02T14:30:00Z', transfer: false },
        ],
        nextCursor: null,
      },
    });
  });

  it('a transfer each way, one with tax', () => {
    const aud = { currency: 'AUD', timezone: 'UTC+12:00' };
    const rows = [
      {
        ...aud,
        transaction_id: '9000000000000000003',
        transaction_type: 'INCREASE_BALANCE',
        amount_type: 'POSITIVE',
        subtotal: 9.41,
        amount: 10.35,
        create_time: '2026-12-03 10:15:00',
      },
      {
        ...aud,
        transaction_id: '9000000000000000004',
        transaction_type: 'DECREASE_BALANCE',
        amount_type: 'NEGATIVE',
        subtotal: 5,
        amount: 5,
        create_time: '2026-12-03 12:00:00',
      },
    ];
    expect(answered(rows, { ...ctx, currency: 'AUD' })).toMatchObject({
      ok: true,
      value: {
        items: [
          { deltaMinor: 941, outOfCenterMinor: 1035, at: '2026-12-02T22:15:00Z', transfer: true },
          { deltaMinor: -500, outOfCenterMinor: -500, at: '2026-12-03T00:00:00Z', transfer: true },
        ],
      },
    });
  });

  it('the trades that can be chosen', () => {
    const trade = (id: string, name: string, chosen: boolean, parent: string | null) => ({
      industry_id: id,
      industry_name: name,
      is_selectable: chosen,
      parent_industry_id: parent,
    });
    const industries = [
      trade('1002', 'Apparel and accessories', false, null),
      trade('1022101418', 'Truth or dare', true, '10221014'),
      trade('1022101919', 'Turn-based strategy', true, null),
    ];
    expect(read(listTrades, { cursor: null }, success({ industries }))).toStrictEqual({
      ok: true,
      value: {
        items: [
          { id: '1022101418', name: 'Truth or dare', parentId: '10221014' },
          { id: '1022101919', name: 'Turn-based strategy', parentId: null },
        ],
        nextCursor: null,
      },
    });
    expect(read(listTrades, { cursor: null }, success({}))).toMatchObject(lacks('industries'));
  });
});

describe('a damaged answer', () => {
  const rows = [{ account_id: ACCOUNT, transaction_type: 'REFUND' }];
  const bodies = success({
    transaction_list: rows,
    advertiser_account_list: rows,
    identity_list: rows,
    industries: rows,
    disabled_advertiser_ids: [ACCOUNT],
    failed_infos: {},
    page_info: { page: 1, page_size: 50, total_number: 1, total_page: 1 },
  });
  const swaps = ['null', '-1', '"x"', '[]', '{}', '[null]', '1e400'];

  it.each(REQUESTS)('never makes %s throw or succeed by half', (_name, _page, op, input) => {
    const damaged = [...bodies].flatMap((_, i) => [
      bodies.slice(0, i),
      ...swaps.map((swap) => bodies.slice(0, i) + swap + bodies.slice(i + 1)),
    ]);
    for (const body of damaged) {
      const answer = read(op, input, body);
      // What is read as a success is whole: no member of it is undefined.
      if (answer.ok) expect(JSON.stringify(answer.value)).not.toContain('undefined');
      else expect(answer.error.message).not.toBe('');
    }
    expect(read(op, input, '{"code":0}').ok).toBe(false);
  });
});

// ---------- the rules of every operation ----------

/**
 * What `conformance.test.ts` and `harden/` ask of the members of the wire, which these are not: a
 * good answer to each, and then the same with something wrong in it.
 */
const GOOD: Record<string, object> = {
  listTransfers: {
    transaction_list: [
      {
        transaction_id: '9000000000000000001',
        account_id: ACCOUNT,
        bc_id: BC,
        currency: 'USD',
        transaction_type: 'INCREASE_BALANCE',
        amount_type: 'POSITIVE',
        subtotal: 10,
        amount: 11,
        create_time: '2026-12-10 12:00:00',
        timezone: 'UTC+00:00',
      },
    ],
    page_info: { page: 1, page_size: 50, total_number: 1, total_page: 1 },
  },
  transferRoom: {
    advertiser_account_list: [
      {
        advertiser_id: ACCOUNT,
        currency: 'USD',
        transferable_amount: 25.5,
        min_transferable_amount: { cash_amount: '10.00' },
      },
    ],
    page_info: { page: 1, page_size: 1, total_number: 1, total_page: 1 },
  },
  closeAccount: { disabled_advertiser_ids: [ACCOUNT], failed_infos: {} },
  listTrades: {
    industries: [
      { industry_id: '12', industry_name: 'A', is_selectable: true, parent_industry_id: '1' },
    ],
  },
  listLinkedIdentities: {
    identity_list: [
      {
        identity_type: 'BC_AUTH_TT',
        identity_id: '7300000000000000005',
        display_name: 'Fjord Dental',
        identity_authorized_bc_id: BC,
      },
    ],
    page_info: { page: 1, page_size: 100, total_number: 1, total_page: 1 },
  },
};
const FIRST = REQUESTS.filter(([, , , input]) => !('cursor' in input) || input.cursor === null);
/** `valueFault` knows the identities by this name: their ids are no digits. */
const nameOf = (name: string) => (name === 'listLinkedIdentities' ? 'listIdentities' : name);

describe.each(FIRST)('every rule of the wire holds for %s', (name, _page, operation, input) => {
  const data = GOOD[name] as object;

  it('no other code, no code 0 alone and no cut answer is a success', () => {
    const body = success(data);
    expect(read(operation, input, body).ok).toBe(true);
    for (const code of [20001, 40002, 40202, 50000]) {
      expect(read(operation, input, JSON.stringify({ code, data })).ok, `${code}`).toBe(false);
    }
    const none = [
      '{"code":0}',
      success({}),
      `{"code":0,"data":{"__proto__":${JSON.stringify(data)}}}`,
      '<html></html>',
    ];
    for (let length = 0; length < body.length; length++) none.push(body.slice(0, length));
    for (const text of none) {
      const answer = read(operation, input, text);
      expect(answer.ok, text).toBe(false);
      expect(answerFault(name, answer), text).toBeNull();
    }
  });

  it('gives whole values or an error for a wrong type in every place', () => {
    const swaps = [
      ...[null, true, false, 0, -1, 1.5, 1e300, '', '0', 'x', ' ', '-1', '1e9', '9'.repeat(1_000)],
      ...['\ud83d', 'a\u0000b', [], {}, [null], [[]], [{}], { constructor: 1, length: 3 }],
    ];
    const places = new Set<string>();
    for (const [path] of leavesOf(data)) {
      for (let end = 0; end <= path.length; end++) places.add(JSON.stringify(path.slice(0, end)));
    }
    for (const place of places) {
      for (const swap of swaps) {
        const answer = read(operation, input, success(withAt(data, JSON.parse(place), swap)));
        expect(answerFault(nameOf(name), answer), `${place}: ${JSON.stringify(swap)}`).toBeNull();
      }
    }
  });

  it('builds the same twice, with the credential in its header only, or refuses', () => {
    const built = operation.build(ctx, Object.freeze({ ...input }) as never);
    expect(operation.build(ctx, input as never)).toStrictEqual(built);
    for (const text of [`${ACCOUNT}&advertiser_id=${OTHER}`, `"${OTHER}"`, TOKEN, `${BC}\n`, '']) {
      for (const [from, own] of [
        [{ ...ctx, accountId: text, managerId: text }, input],
        ...Object.keys(input).map((key) => [ctx, { ...input, [key]: text }]),
      ] as [WireContext, object][]) {
        // No text of ours but an id, an instant or a cursor goes out: whatever is none is refused.
        if (name === 'listTrades' && from !== ctx) continue;
        expect(() => operation.build(from, own as never), text).toThrow(/^ads-wire-tiktok: /);
      }
    }
    const { url, body = '', headers, secrets } = built;
    expect(decodeURIComponent(url) + body).not.toMatch(/\{\{\s*secret/i);
    expect(headers['Access-Token']).toBe(TOKEN);
    expect(secrets).toEqual(['oauthAccessToken']);
  });
});

// ---------- the list of transfers ----------

const tx = (more: object = {}) => ({
  transaction_id: '9000000000000000001',
  account_id: ACCOUNT,
  bc_id: BC,
  currency: 'USD',
  transaction_type: 'INCREASE_BALANCE',
  amount_type: 'POSITIVE',
  subtotal: 10,
  amount: 11,
  tax_amount: 1,
  create_time: '2026-12-10 12:00:00',
  timezone: 'UTC+00:00',
  ...more,
});
const page = (rows: object[], total = rows.length, total_page = 1) =>
  success({
    transaction_list: rows,
    page_info: { page: 1, page_size: 50, total_number: total, total_page },
  });
const list = (more: object = {}, context = ctx) =>
  read(listTransfers, span, page([tx(more)]), context);
const entries = (more: object = {}, context = ctx) => {
  const answer = list(more, context);
  if (!answer.ok) throw new Error(answer.error.message);
  return (answer.value as { items: TransferEntry[] }).items;
};

describe('the list of transfers', () => {
  it.each([
    ['INCREASE_BALANCE', 'POSITIVE', true, 1000],
    ['DECREASE_BALANCE', 'NEGATIVE', true, -1000],
    ['ADD_BALANCE', 'POSITIVE', false, 1000],
    ['REFUND', 'NEGATIVE', false, -1000],
    ['CARD_VERIFICATION', 'POSITIVE', false, 1000],
    ['SOMETHING_NEW', 'NEGATIVE', false, -1000],
  ])('passes on %s, %s, with transfer %s', (transaction_type, amount_type, transfer, delta) => {
    expect(entries({ transaction_type, amount_type })).toMatchObject([
      { transfer, deltaMinor: delta, outOfCenterMinor: delta * 1.1 },
    ]);
  });

  it.each([
    { transaction_type: 'BILL_PAYMENT', amount_type: 'OTHER' },
    { transaction_type: 'BILL_PAYMENT', amount_type: 'NEGATIVE' },
    { transaction_type: 'CARD_VERIFICATION', amount_type: 'OTHER' },
    { transaction_type: 'CARD_VERIFICATION_REFUND', amount_type: 'OTHER' },
  ])('leaves out %j', (more) => {
    expect(entries(more)).toEqual([]);
  });

  it('keeps a minus that NEGATIVE says twice', () => {
    const more = {
      transaction_type: 'REFUND',
      amount_type: 'NEGATIVE',
      subtotal: -10,
      amount: -11,
    };
    expect(entries(more)).toMatchObject([{ deltaMinor: -1000, outOfCenterMinor: -1100 }]);
  });

  it.each<[string, object, string]>([
    ['below 0 under POSITIVE', { amount: -11 }, 'amount'],
    ['a fraction below 0 under POSITIVE', { subtotal: -0.001 }, 'subtotal'],
    ['no subtotal', { subtotal: undefined }, 'subtotal'],
    ['an amount in words', { amount: 'much' }, 'amount'],
    ['INCREASE_BALANCE with NEGATIVE', { amount_type: 'NEGATIVE' }, 'amount_type'],
    ['DECREASE_BALANCE with POSITIVE', { transaction_type: 'DECREASE_BALANCE' }, 'amount_type'],
    ['no amount_type', { amount_type: undefined }, 'amount_type'],
    ['OTHER on a transfer', { amount_type: 'OTHER' }, 'amount_type'],
    ['OTHER on an unknown type', { transaction_type: 'NEW', amount_type: 'OTHER' }, 'amount_type'],
    ['no type', { transaction_type: undefined }, 'transaction_type'],
    ['no id', { transaction_id: '' }, 'transaction_id'],
    ['no timezone', { timezone: undefined }, 'create_time'],
    ['a named timezone', { timezone: 'Europe/Oslo' }, 'create_time'],
    ['no time', { create_time: undefined }, 'create_time'],
    ['a day there is not', { create_time: '2026-02-30 00:00:00' }, 'create_time'],
    ['an hour there is not', { create_time: '2026-12-10 24:00:00' }, 'create_time'],
  ])('is no answer with %s', (_name, more, field) => {
    expect(list(more)).toMatchObject(lacks(field));
  });

  it.each<[string, object, string]>([
    ['another account', { account_id: OTHER }, 'account_id'],
    ['no account', { account_id: null }, 'account_id'],
    ['another Business Center', { bc_id: OTHER }, 'bc_id'],
    ['another currency', { currency: 'EUR' }, 'currency'],
  ])('differs with %s', (_name, more, field) => {
    expect(list(more)).toMatchObject(differs(field));
  });

  it('reads the time in the zone of the entry and keeps what falls in the range', () => {
    const at = (create_time: string, timezone: string) =>
      entries({ create_time, timezone }).map((entry) => entry.at);
    expect(at('2026-12-01 05:45:00', 'UTC+05:45')).toEqual(['2026-12-01T00:00:00Z']);
    expect(at('2026-11-30 19:00:00', 'UTC-05:00')).toEqual(['2026-12-01T00:00:00Z']);
    expect(at('2026-11-30 23:59:59', 'UTC+00:00')).toEqual([]);
    expect(at('2026-12-23 09:59:59', 'UTC+10:00')).toEqual(['2026-12-22T23:59:59Z']);
    expect(at('2026-12-23 00:00:00', 'UTC+00:00')).toEqual([]);
  });

  it('keeps the entry of the second in which the range begins', () => {
    const finer = { ...span, from: '2026-12-10T12:00:00.700Z', to: '2026-12-10T12:00:01.200Z' };
    const kept = (create_time: string) => {
      const answer = read(listTransfers, finer, page([tx({ create_time })]));
      return answer.ok && (answer.value as { items: TransferEntry[] }).items.length;
    };
    const times = ['11:59:59', '12:00:00', '12:00:01', '12:00:02'];
    expect(times.map((time) => kept(`2026-12-10 ${time}`))).toEqual([0, 1, 1, 0]);
  });

  it('rounds what is finer than the currency up, and reads three decimals and none', () => {
    const minors = (more: object, currency: string, currencyDigits: number) =>
      entries({ currency, ...more }, { ...ctx, currency, currencyDigits }).map((entry) => [
        entry.deltaMinor,
        entry.outOfCenterMinor,
      ]);
    const back = { transaction_type: 'DECREASE_BALANCE', amount_type: 'NEGATIVE' };
    const fine = { subtotal: 10.001, amount: 11.009 };
    expect(minors(fine, 'USD', 2)).toEqual([[1001, 1101]]);
    expect(minors({ ...back, ...fine }, 'USD', 2)).toEqual([[-1000, -1100]]);
    expect(minors({ subtotal: 1.234, amount: 1.357 }, 'KWD', 3)).toEqual([[1234, 1357]]);
    expect(minors({ ...back, subtotal: 1200, amount: 1320 }, 'JPY', 0)).toEqual([[-1200, -1320]]);
  });

  it('keeps every digit of a large amount and of an id written as a number', () => {
    const body = page([tx({ subtotal: 1, amount: 2 })])
      .replace('"subtotal":1', '"subtotal":90071992547409.91')
      .replace('"amount":2', '"amount":"90071992547409.91"')
      .replace('"9000000000000000001"', '9000000000000000001');
    expect(read(listTransfers, span, body)).toMatchObject({
      ok: true,
      value: {
        items: [
          {
            id: '9000000000000000001',
            deltaMinor: Number.MAX_SAFE_INTEGER,
            outOfCenterMinor: Number.MAX_SAFE_INTEGER,
          },
        ],
      },
    });
  });

  /** `count` entries, each with its own id. */
  const many = (count: number, from = 0) =>
    Array.from({ length: count }, (_, i) =>
      tx({ transaction_id: `90000000000000${String(from + i).padStart(5, '0')}` }),
    );
  const paged = (cursor: string | null, rows: object[], info: object) => {
    const page_info = { page: 1, page_size: 50, total_page: 1, total_number: rows.length, ...info };
    const body = success({ transaction_list: rows, page_info });
    return read(listTransfers, { ...span, cursor }, body);
  };

  it('goes over two pages, each entry once', () => {
    const first = paged(null, many(50), { total_number: 51, total_page: 2 });
    expect(first).toMatchObject({ ok: true, value: { nextCursor: 'transfers:2:51' } });
    const info = { page: 2, total_number: 51, total_page: 2 };
    const second = paged('transfers:2:51', many(1, 50), info);
    expect(second).toMatchObject({ ok: true, value: { nextCursor: null } });
    const ids = [first, second].flatMap((answer) =>
      answer.ok ? (answer.value as { items: TransferEntry[] }).items.map(({ id }) => id) : [],
    );
    expect(new Set(ids).size).toBe(51);
    expect(ids).toHaveLength(51);
    expect(paged(null, [], {})).toEqual({ ok: true, value: { items: [], nextCursor: null } });
  });

  it('takes the smaller pages that TikTok states', () => {
    const info = { page_size: 20, total_number: 21, total_page: 2 };
    expect(paged(null, many(20), info)).toMatchObject({
      ok: true,
      value: { nextCursor: 'transfers:2:21' },
    });
    expect(paged('transfers:2:21', many(1, 20), { ...info, page: 2 }).ok).toBe(true);
  });

  it.each<[string, string | null, number, object]>([
    ['a page before the last that is not full', null, 49, { total_number: 99, total_page: 2 }],
    ['one entry too few at the end', null, 1, { total_number: 2 }],
    ['none where one is counted', null, 0, { total_number: 1 }],
    ['one entry more than counted', null, 2, { total_number: 1 }],
    ['no count', null, 1, { total_number: undefined }],
    [
      'a full page before the last and no count',
      null,
      50,
      { total_number: undefined, total_page: 2 },
    ],
    ['no number of the page', null, 1, { page: undefined }],
    ['a second page that is short', 'transfers:2:60', 9, { page: 2, total_number: 60 }],
    ['an entry fewer than on page 1', 'transfers:2:61', 10, { page: 2, total_number: 60 }],
    ['an entry more than on page 1', 'transfers:2:59', 10, { page: 2, total_number: 60 }],
    ['the pages gone since page 1', 'transfers:2:51', 0, { page: 2, total_number: 50 }],
  ])('is no answer with %s', (_name, cursor, rows, info) => {
    expect(paged(cursor, many(rows), info)).toMatchObject(lacks('transaction_list'));
  });

  it('is no answer with page 1 in place of page 2, or with one transaction twice', () => {
    const again = paged('transfers:2:100', many(50), { total_number: 100, total_page: 2 });
    expect(again).toMatchObject(lacks('page_info'));
    const twice = [tx({ amount: 11 }), tx({ amount: 22 })];
    expect(paged(null, twice, {})).toMatchObject({
      ok: false,
      error: { code: 'answer_ambiguous', field: 'transaction_id', outcome: 'unknown' },
    });
  });

  it('asks for at most 363 days, one day wider at each end, and never filters by type', () => {
    const year = { ...span, from: '2026-01-01T00:00:00Z', to: '2026-12-30T00:00:00Z' };
    const sent = new URL(listTransfers.build(ctx, year).url).searchParams;
    expect(JSON.parse(sent.get('filtering') as string)).toStrictEqual({
      account_ids: [ACCOUNT],
      start_time: '2025-12-31 00:00:00',
      end_time: '2026-12-31 00:00:00',
    });
    // TikTok takes 365 days between the two, wherever in the day the range begins.
    const late = { ...span, from: '2026-01-01T13:30:00.500Z', to: '2026-12-30T13:30:00.500Z' };
    const asked = new URL(listTransfers.build(ctx, late).url).searchParams.get('filtering');
    const { start_time, end_time } = JSON.parse(asked as string);
    expect([start_time, end_time]).toEqual(['2025-12-31 13:30:00', '2026-12-31 13:30:00']);
    expect(Date.parse(`${end_time}Z`) - Date.parse(`${start_time}Z`)).toBe(365 * 86_400_000);
    refused(listTransfers, { ...year, to: '2026-12-30T00:00:01Z' }, 'range_too_long', 'to');
    refused(listTransfers, { ...span, to: '2026-11-30T00:00:00Z' }, 'day_invalid', 'to');
    refused(listTransfers, { ...span, from: '2026-12-01' }, 'day_invalid', 'from');
    refused(listTransfers, { ...span, to: null }, 'day_invalid', 'to');
    for (const cursor of ['linked:2', 'transfers:2', 'transfers:0:5', 'transfers:2:x']) {
      refused(listTransfers, { ...span, cursor }, 'cursor', 'cursor');
    }
    refused(listTransfers, { ...span, accountId: 'x' }, 'id_invalid', 'accountId');
  });
});

// ---------- the room for a transfer ----------

const row = (more: object = {}) => ({
  advertiser_id: ACCOUNT,
  currency: 'USD',
  transferable_amount: 25.509,
  min_transferable_amount: { cash_amount: '10.001' },
  ...more,
});
const room = (rows: object[], total: number | undefined = rows.length) =>
  read(
    transferRoom,
    { accountId: ACCOUNT },
    success({
      advertiser_account_list: rows,
      page_info: { page: 1, page_size: 1, total_number: total, total_page: total ?? 1 },
    }),
  );
const limits = (minInMinor: number | null, maxBackMinor: number | null) => ({
  ok: true,
  value: { minInMinor, maxBackMinor },
});

describe('the room for a transfer', () => {
  it('rounds the smallest amount up and the largest down', () => {
    expect(room([row()])).toEqual(limits(1001, 2550));
    const printed = {
      transferable_amount: 25.5,
      min_transferable_amount: { cash_amount: '10.00' },
    };
    expect(room([row(printed)])).toEqual(limits(1000, 2550));
    // Not found: TikTok counts none and gives none.
    expect(room([])).toEqual(limits(null, null));
  });

  it('is unsaid where TikTok says nothing', () => {
    const silent = { transferable_amount: undefined, min_transferable_amount: undefined };
    expect(room([row(silent)])).toEqual(limits(null, null));
    expect(room([row({ min_transferable_amount: {} })])).toEqual(limits(null, 2550));
    expect(room([row({ advertiser_id: OTHER })])).toEqual(limits(null, null));
    expect(room([row()], 2)).toEqual(limits(null, null));
  });

  it.each([{ payment_portfolio_id: 7500000000000001 }, { payment_portfolio_type: 'SHARED' }])(
    'names no largest amount beside a portfolio: %j',
    (more) => {
      expect(room([row(more)])).toEqual(limits(1001, null));
    },
  );

  it('is no answer with a negative or unreadable amount, no count or another currency', () => {
    expect(room([row({ transferable_amount: -1 })])).toMatchObject(lacks('transferable_amount'));
    const negative = { min_transferable_amount: { cash_amount: '-10' } };
    expect(room([row(negative)])).toMatchObject(lacks('min_transferable_amount'));
    expect(room([row()], null as never)).toMatchObject(lacks('total_number'));
    expect(room([row({ advertiser_id: undefined })])).toMatchObject(lacks('advertiser_id'));
    expect(room([row({ currency: 'EUR' })])).toMatchObject(differs('currency'));
  });
});

// ---------- closing ----------

const closing = (data: object) => read(closeAccount, { accountId: ACCOUNT }, success(data));

describe('closing an account', () => {
  it('is done only when the account is in the one list and not in the other', () => {
    const done = { ok: true, value: { ok: true } };
    expect(closing({ disabled_advertiser_ids: [ACCOUNT] })).toEqual(done);
    expect(closing({ disabled_advertiser_ids: [ACCOUNT], failed_infos: null })).toEqual(done);
  });

  it('is refused by failed_infos although code is 0, also for a reason we do not know', () => {
    expect(closing({ failed_infos: { [ACCOUNT]: ['a new reason'] } })).toMatchObject({
      ok: false,
      error: {
        code: 'close_refused',
        message: 'TikTok did not close the account',
        outcome: 'not_applied',
      },
    });
  });

  it.each<[string, object]>([
    ['in both', { disabled_advertiser_ids: [ACCOUNT], failed_infos: { [ACCOUNT]: [] } }],
    ['in neither', {}],
  ])('is unknown with the account %s', (_name, data) => {
    expect(closing(data)).toMatchObject(lacks('disabled_advertiser_ids'));
  });

  it('is unknown with another account, a list in another form, or a conflict', () => {
    expect(closing({ disabled_advertiser_ids: [ACCOUNT, OTHER] })).toMatchObject(
      differs('advertiser_ids'),
    );
    expect(closing({ failed_infos: { [OTHER]: [] } })).toMatchObject(differs('advertiser_ids'));
    expect(closing({ disabled_advertiser_ids: ACCOUNT })).toMatchObject(
      lacks('disabled_advertiser_ids'),
    );
    expect(closing({ disabled_advertiser_ids: [[ACCOUNT]] })).toMatchObject(
      differs('advertiser_ids'),
    );
    const listed = { disabled_advertiser_ids: [ACCOUNT], failed_infos: [ACCOUNT] };
    expect(closing(listed)).toMatchObject(lacks('failed_infos'));
    const conflict = '{"code":40202,"message":"Conflict"}';
    expect(read(closeAccount, { accountId: ACCOUNT }, conflict)).toMatchObject({
      ok: false,
      error: { class: 'conflict', outcome: 'unknown' },
    });
  });
});

// ---------- the trades ----------

describe('the trades', () => {
  const trade = { industry_id: '1', industry_name: 'A', is_selectable: true };
  const trades = (more: object) =>
    read(listTrades, { cursor: null }, success({ industries: [{ ...trade, ...more }] }));

  it('have no pages', () => {
    refused(listTrades, { cursor: 'page:2' }, 'cursor', 'cursor');
  });

  it.each<[object, string]>([
    [{ is_selectable: 'true' }, 'is_selectable'],
    [{ industry_id: undefined }, 'industry_id'],
    [{ industry_name: '' }, 'industry_name'],
    [{ parent_industry_id: 'x' }, 'parent_industry_id'],
  ])('are no list with %j', (more, field) => {
    expect(trades(more)).toMatchObject(lacks(field));
  });
});

// ---------- the linked TikTok accounts ----------

describe('the linked TikTok accounts', () => {
  const input = { accountId: ACCOUNT, cursor: null };

  it('leave out another kind and another Business Center', () => {
    const row = (identity_id: string, identity_type: string, bc: string) => ({
      identity_id,
      identity_type,
      display_name: 'Fjord Dental',
      identity_authorized_bc_id: bc,
    });
    const rows = [
      row('7300000000000000005', 'BC_AUTH_TT', BC),
      row('7300000000000000006', 'TT_USER', BC),
      row('7300000000000000007', 'BC_AUTH_TT', OTHER),
    ];
    const info = { page: 1, page_size: 100, total_number: 3, total_page: 1 };
    const body = success({ identity_list: rows, page_info: info });
    const id = `BC_AUTH_TT:7300000000000000005:${BC}`;
    expect(read(listLinkedIdentities, input, body)).toStrictEqual({
      ok: true,
      value: { items: [{ id, name: 'Fjord Dental', kind: 'identity' }], nextCursor: null },
    });
    const short = { identity_list: rows, page_info: { ...info, total_number: 4 } };
    expect(read(listLinkedIdentities, input, success(short))).toMatchObject(lacks('identity_list'));
    const uncounted = { identity_list: rows, page_info: { page: 1, total_page: 1 } };
    expect(read(listLinkedIdentities, input, success(uncounted))).toMatchObject(
      lacks('identity_list'),
    );
  });

  it('are asked for one account and our Business Center only', () => {
    refused(listLinkedIdentities, input, 'id_invalid', 'managerId', { ...ctx, managerId: null });
    refused(listLinkedIdentities, { ...input, accountId: '' }, 'id_invalid', 'accountId');
    const sent = new URL(
      listLinkedIdentities.build(ctx, { accountId: ACCOUNT, cursor: 'linked:2' }).url,
    ).searchParams;
    expect(Object.fromEntries(sent)).toStrictEqual({
      advertiser_id: ACCOUNT,
      identity_type: 'BC_AUTH_TT',
      identity_authorized_bc_id: BC,
      page: '2',
      page_size: '100',
    });
  });

  /** TADT's answer for the kind of a Business Center: page 1 of 2, asked there as `center:1`. */
  const [center] = loadFixtures('listIdentities').filter((f) => f.file === 'answer-center.json');
  if (center?.kind !== 'answer') throw new Error('no fixture');

  it('are read as listIdentities reads them, page after page', () => {
    const answer = listLinkedIdentities.parse(center.ctx, input, center.response);
    const { items } = center.value as { items: unknown[] };
    expect(answer).toStrictEqual({ ok: true, value: { items, nextCursor: 'linked:2' } });
  });

  it('are none of another Business Center, and only those an ad can use', () => {
    const elsewhere = { ...center.ctx, managerId: OTHER };
    expect(listLinkedIdentities.parse(elsewhere, input, center.response)).toMatchObject({
      ok: true,
      value: { items: [] },
    });
    const rows = [
      { identity_type: 'BC_AUTH_TT', identity_id: '1', is_gpppa: true },
      { identity_type: 'CUSTOMIZED_USER' },
    ];
    const info = { page: 1, page_size: 100, total_number: 2, total_page: 1 };
    const body = success({ identity_list: rows, page_info: info });
    expect(read(listLinkedIdentities, input, body)).toMatchObject({
      ok: true,
      value: { items: [] },
    });
  });

  it.each<[object, string]>([
    [{}, 'identity_type'],
    [{ identity_type: 'BC_AUTH_TT', identity_id: '1' }, 'display_name'],
    [
      { identity_type: 'BC_AUTH_TT', identity_id: '1', display_name: 'A' },
      'identity_authorized_bc_id',
    ],
  ])('are no list with the row %j', (row, field) => {
    const info = { page: 1, page_size: 100, total_number: 1, total_page: 1 };
    const body = success({ identity_list: [row], page_info: info });
    expect(read(listLinkedIdentities, input, body)).toMatchObject(lacks(field));
  });
});
