// @vitest-environment node
// Our Business Center (Q41.919) beyond the fixtures: a transfer that is sent twice, or that is read
// as "not made" although it was, is money twice.
import { describe, expect, it } from 'vitest';
import { WIRE_NOTES, wire } from '../src/index.ts';
import { createAccount, findAccounts, moveBalance, readBalance } from '../src/manager.ts';
import type { Refusal } from '../src/refuse.ts';
import type { CreateAccountInput, WireContext, WireOperation } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf } from './support.ts';

const BC = '7100000000000000001';
const ACCOUNT = '7000000000000000001';
const OTHER = '7000000000000000009';
const OTHER_BC = '7100000000000000009';
const ctx: WireContext = {
  accountId: BC,
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2027-01-05T15:00:00.000Z',
};
const money = (currency: string, currencyDigits: number) => ({ ...ctx, currency, currencyDigits });

type Any = WireOperation<never, unknown>;
const bodyOf = (operation: Any, input: object, context = ctx) =>
  JSON.parse(operation.build(context, input as never).body as string);
const refused = (operation: Any, input: object, code: Refusal, field: string, context = ctx) =>
  expectRefusal(() => operation.build(context, input as never), code, field);
const read = (operation: Any, input: object, body: string, context = ctx) =>
  operation.parse(context, input as never, { status: 200, headers: {}, body: bytesOf(body) });
const success = (data: unknown) => JSON.stringify({ code: 0, message: 'OK', data });
/** What the caller must read back before anything else. */
const doubtful = { ok: false, error: { class: 'unknown', outcome: 'unknown' } };

// ---------- moving money ----------

const transfer = {
  accountId: ACCOUNT,
  deltaMinor: 12345,
  requestId: '0190f2a4c7e87d3f9b1c2d3e4f5a6b7c',
};
const party = (account_id: unknown, account_type: unknown) => ({ account_id, account_type });
const entry = (payee: unknown, remitter: unknown, transaction_id: unknown = '1') => ({
  payee_account: payee,
  remitter_account: remitter,
  transaction_id,
  transaction_type: 'CASH',
});
const good = [entry(party(ACCOUNT, 'ADVERTISER'), null), entry(null, party(BC, 'BC'), '2')];
const moved = { advertiser_id: ACCOUNT, bc_id: BC, transaction_infos: good };
const answer = (data: object) => read(moveBalance, transfer, success({ ...moved, ...data }));

describe('money moves once and the right way', () => {
  it('to the account above zero, back below zero, always as a positive amount', () => {
    const sent = (deltaMinor: number) => {
      const { transfer_type, cash_amount } = bodyOf(moveBalance, { ...transfer, deltaMinor });
      return [transfer_type, cash_amount];
    };
    expect(sent(12345)).toEqual(['RECHARGE', 123.45]);
    expect(sent(-12345)).toEqual(['REFUND', 123.45]);
    expect(sent(1)).toEqual(['RECHARGE', 0.01]);
    expect(sent(-1)).toEqual(['REFUND', 0.01]);
  });

  it('with these fields and no other', () => {
    expect(bodyOf(moveBalance, transfer)).toStrictEqual({
      bc_id: BC,
      transfer_level: 'ADVERTISER',
      advertiser_id: ACCOUNT,
      transfer_type: 'RECHARGE',
      cash_amount: 123.45,
      request_id: expect.stringMatching(/^[1-9]\d{0,9}$/),
    });
  });

  it.each([0, -0])('never as %s', (deltaMinor) => {
    refused(moveBalance, { ...transfer, deltaMinor }, 'amount_zero', 'deltaMinor');
  });

  it('never as an amount that is no whole safe number', () => {
    for (const deltaMinor of [
      0.5,
      -1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      2 ** 53,
      '5',
      null,
    ]) {
      refused(moveBalance, { ...transfer, deltaMinor }, 'amount_invalid', 'deltaMinor');
    }
  });

  it('never as the largest safe amount, whose JSON number would lose a cent', () => {
    for (const deltaMinor of [Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER]) {
      refused(moveBalance, { ...transfer, deltaMinor }, 'amount_precision', 'deltaMinor');
    }
    // Without decimals the same number is exact.
    const { cash_amount } = bodyOf(
      moveBalance,
      { ...transfer, deltaMinor: Number.MAX_SAFE_INTEGER },
      money('JPY', 0),
    );
    expect(cash_amount).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('in a currency without decimals as whole numbers', () => {
    const sent = (deltaMinor: number, context: WireContext) =>
      bodyOf(moveBalance, { ...transfer, deltaMinor }, context).cash_amount;
    expect(sent(12345, money('JPY', 0))).toBe(12345);
    expect(sent(-1, money('KRW', 0))).toBe(1);
    // TikTok has no decimals for the forint, we count two.
    expect(sent(12300, money('HUF', 2))).toBe(123);
    const cents = { ...transfer, deltaMinor: 12345 };
    refused(moveBalance, cents, 'amount_precision', 'deltaMinor', money('HUF', 2));
  });

  it('never as an amount TikTok would round: it keeps two decimals', () => {
    const dinar = money('KWD', 3);
    expect(bodyOf(moveBalance, { ...transfer, deltaMinor: 1230 }, dinar).cash_amount).toBe(1.23);
    for (const deltaMinor of [1235, -1, 1_000_001]) {
      refused(moveBalance, { ...transfer, deltaMinor }, 'amount_precision', 'deltaMinor', dinar);
    }
  });

  it('with the same body for the same requestId, and another number for another one', () => {
    const { body } = moveBalance.build(ctx, transfer);
    expect(moveBalance.build(ctx, { ...transfer }).body).toBe(body);
    const later = { ...ctx, now: '2027-02-01T00:00:00.000Z' };
    expect(moveBalance.build(later, transfer).body).toBe(body);
    const other = bodyOf(moveBalance, { ...transfer, requestId: `${transfer.requestId}d` });
    expect(other.request_id).not.toBe(JSON.parse(body as string).request_id);
    refused(moveBalance, { ...transfer, requestId: '' }, 'id_invalid', 'requestId');
  });

  it('between two ids that are digits', () => {
    refused(moveBalance, { ...transfer, accountId: 'act_1' }, 'id_invalid', 'accountId');
    refused(moveBalance, transfer, 'id_invalid', 'accountId', { ...ctx, accountId: '' });
  });

  it('from the Business Center, which is what accountOf answers', () => {
    // The credited account stands in the body too, so the caller has to compare it (Q41.908).
    for (const deltaMinor of [500, -500]) {
      const request = moveBalance.build(ctx, { ...transfer, deltaMinor });
      expect(request.body).toContain(ACCOUNT);
      expect(wire.accountOf(request)).toBe(BC);
    }
  });
});

describe('the answer to a transfer', () => {
  it('is a success when it names our two parties, as numbers or as text', () => {
    const done = { ok: true, value: { ok: true } };
    const text = success(moved);
    const numbers = text.replace(/("(?:advertiser_id|bc_id|account_id)":)"(\d+)"/g, '$1$2');
    expect(numbers).not.toBe(text);
    expect(read(moveBalance, transfer, text)).toEqual(done);
    expect(read(moveBalance, transfer, numbers)).toEqual(done);
    // Money that came from a portfolio names neither another account nor another Business Center.
    const portfolio = entry(null, party('7500000000000000001', 'PORTFOLIO'), '3');
    expect(answer({ transaction_infos: [...good, portfolio] })).toEqual(done);
  });

  it.each<[string, object]>([
    ['another account', { advertiser_id: OTHER }],
    ['no account', { advertiser_id: undefined }],
    ['the account as a number that lost its digits', { advertiser_id: 7e18 }],
    ['another Business Center', { bc_id: OTHER_BC }],
    ['no Business Center', { bc_id: null }],
    ['no transaction', { transaction_infos: [] }],
    ['no list of transactions', { transaction_infos: undefined }],
    ['null for the transactions', { transaction_infos: null }],
    ['a transaction that is null', { transaction_infos: [...good, null] }],
    ['a transaction without an id', { transaction_infos: [...good, entry(null, null, '')] }],
    ['another account paid', { transaction_infos: [entry(party(OTHER, 'ADVERTISER'), null)] }],
    ['another account charged', { transaction_infos: [entry(null, party(OTHER, 'ADVERTISER'))] }],
    [
      'another account behind good entries',
      { transaction_infos: [...good, entry(party(OTHER, 'ADVERTISER'), null)] },
    ],
    ['another Business Center paid', { transaction_infos: [entry(party(OTHER_BC, 'BC'), null)] }],
    [
      'our account as a Business Center',
      { transaction_infos: [entry(party(ACCOUNT, 'BC'), null)] },
    ],
    [
      'an account without an id',
      { transaction_infos: [entry(party(undefined, 'ADVERTISER'), null)] },
    ],
    ['a party of an unknown type', { transaction_infos: [entry(party(ACCOUNT, 'WALLET'), null)] }],
    ['a party that is text', { transaction_infos: [entry(ACCOUNT, null)] }],
  ])('is unknown with %s', (_name, data) => {
    expect(answer(data)).toMatchObject(doubtful);
  });

  it('that is lost, cut or a fault of TikTok is never "not applied"', () => {
    const whole = success(moved);
    for (const [status, body] of [
      [200, ''],
      [200, whole.slice(0, -1)],
      [502, '<html>'],
      [504, ''],
      [200, '{"code":20001,"message":"Partly","data":{}}'],
      [200, '{"code":50000,"message":"System error"}'],
      [200, '{"code":51305,"message":"Internal service timed out"}'],
      [200, '{"code":99999,"message":"New"}'],
    ] as const) {
      const response = { status, headers: {}, body: bytesOf(body) };
      const got = moveBalance.parse(ctx, transfer, response);
      expect(got, body).toMatchObject({ ok: false, error: { outcome: 'unknown' } });
    }
  });

  it('that calls it repeated or a conflict leaves open whether money moved', () => {
    for (const code of [40050, 40202]) {
      expect(read(moveBalance, transfer, `{"code":${code},"message":"Again"}`)).toMatchObject({
        ok: false,
        error: { class: 'conflict', code: `${code}`, outcome: 'unknown' },
      });
    }
  });
});

// ---------- the balance ----------

const row = (more: object = {}) => ({
  advertiser_id: ACCOUNT,
  advertiser_name: 'Fjord Dental [mk12345678]',
  advertiser_status: 'SHOW_ACCOUNT_STATUS_APPROVED',
  currency: 'USD',
  timezone: 'America/New_York',
  account_balance: 100.5,
  ...more,
});
const list = (rows: object[], total_page = 1, page = 1) =>
  success({ advertiser_account_list: rows, page_info: { page, page_size: 50, total_page } });
const balance = (more: object, context = ctx) =>
  read(readBalance, { accountId: ACCOUNT }, list([row(more)]), context);

describe('the balance', () => {
  it('is the total, not one of the smaller figures', () => {
    const parts = {
      valid_account_balance: 70,
      frozen_balance: 25.5,
      tax: 5,
      transferable_amount: 60,
    };
    expect(balance(parts)).toEqual({ ok: true, value: { balanceMinor: 10050 } });
  });

  it('is rounded up, and stays below zero when it is', () => {
    expect(balance({ account_balance: 0.001 })).toEqual({ ok: true, value: { balanceMinor: 1 } });
    expect(balance({ account_balance: -3.2 })).toEqual({ ok: true, value: { balanceMinor: -320 } });
  });

  it.each([undefined, null, '', 'much', {}])('is unknown and never 0 when it is %s', (value) => {
    expect(balance({ account_balance: value })).toMatchObject(doubtful);
  });

  it.each([
    [
      { payment_portfolio_id: 7500000000000001, payment_portfolio_type: 'SHARED' },
      'shared_portfolio',
    ],
    [
      { payment_portfolio_id: 7500000000000001, payment_portfolio_type: 'NON_SHARED' },
      'payment_portfolio',
    ],
    [{ payment_portfolio_id: '7500000000000001' }, 'payment_portfolio'],
    [{ payment_portfolio_id: 0, payment_portfolio_type: 'SHARED' }, 'shared_portfolio'],
    [{ payment_portfolio_type: 'NEW_TYPE' }, 'payment_portfolio'],
  ])('of a payment portfolio is none of the account: %j', (more, code) => {
    expect(balance(more)).toMatchObject({ ok: false, error: { class: 'billing', code } });
  });

  it.each([null, '', 0, '0', undefined])('takes the portfolio id %j for none', (id) => {
    const more = { payment_portfolio_id: id, payment_portfolio_type: null };
    expect(balance(more)).toEqual({ ok: true, value: { balanceMinor: 10050 } });
  });

  it('is that of exactly the account asked for', () => {
    const input = { accountId: ACCOUNT };
    const near = row({ advertiser_id: `${ACCOUNT}0`, advertiser_name: ACCOUNT });
    expect(read(readBalance, input, list([near]))).toMatchObject({
      ok: false,
      error: { class: 'notFound', code: 'account_not_listed', field: 'accountId' },
    });
    expect(read(readBalance, input, list([near, row()]))).toEqual({
      ok: true,
      value: { balanceMinor: 10050 },
    });
    // Neither is a guess: twice in the list, or a list that goes on.
    expect(read(readBalance, input, list([row(), row()]))).toMatchObject(doubtful);
    expect(read(readBalance, input, list([row()], 2))).toMatchObject(doubtful);
    expect(read(readBalance, input, list([near], 2))).toMatchObject(doubtful);
    refused(readBalance, { accountId: 'x' }, 'id_invalid', 'accountId');
  });

  it('in another currency than that of ctx is unknown', () => {
    expect(balance({ currency: 'JPY' })).toMatchObject(doubtful);
    expect(balance({ currency: 'JPY', account_balance: 500 }, money('JPY', 0))).toEqual({
      ok: true,
      value: { balanceMinor: 500 },
    });
  });
});

// ---------- opening an account and finding it again ----------

const account: CreateAccountInput = {
  name: 'Fjord Dental [mk12345678]',
  marker: 'mk12345678',
  currency: 'USD',
  timeZone: 'America/New_York',
  country: 'US',
  advertiser: {
    legalName: 'Fjord Dental LLC',
    websiteUrl: 'https://fjord-dental.example',
    trade: '29030301',
    street: 'STREET-1',
    city: 'CITY-1',
    region: 'REGION-1',
    postalCode: 'POSTAL-1',
    phone: '+15125550100',
  },
  identityId: 'TT_USER:7200000000000000001',
  billingId: '7500000000000000001',
};
const customer = (more: object) => ({
  ...account,
  advertiser: { ...account.advertiser, ...more },
});

describe('a new account', () => {
  it('has every field of the input that is not sent named in the note', () => {
    const sent = createAccount.build(ctx, account).body as string;
    const { advertiser, marker: _, ...rest } = account;
    const unsent = Object.entries({ ...rest, ...advertiser })
      .filter(([, value]) => !sent.includes(value as string))
      .map(([name]) => name);
    expect(unsent.sort()).toEqual(['city', 'identityId', 'postalCode', 'region', 'street']);
    const note = WIRE_NOTES['manager.createAccount']?.note ?? '';
    for (const name of unsent) expect(note).toMatch(new RegExp(`\\b${name}\\b`));
  });

  it('leaves out the telephone number and the portfolio when there is none', () => {
    for (const phone of [null, ' ']) {
      const body = bodyOf(createAccount, { ...customer({ phone }), billingId: null });
      expect(Object.keys(body).sort()).toEqual([
        'advertiser_info',
        'bc_id',
        'customer_info',
        'qualification_info',
      ]);
    }
  });

  it.each(['FR', 'BR', 'MX', 'CN', 'HK', 'us', 'USA', ''])('is refused for %s', (country) => {
    refused(createAccount, { ...account, country }, 'not_supported', 'country');
  });

  it('needs a time zone of the form Region/City', () => {
    for (const timeZone of [
      'Etc/GMT+5',
      'Etc/UTC',
      'UTC',
      'US/Eastern',
      'EST5EDT',
      '',
      'Europe/',
    ]) {
      refused(createAccount, { ...account, timeZone }, 'not_supported', 'timeZone');
    }
    for (const timeZone of ['America/Argentina/Buenos_Aires', 'America/Blanc-Sablon']) {
      expect(bodyOf(createAccount, { ...account, timeZone }).advertiser_info.timezone).toBe(
        timeZone,
      );
    }
  });

  it("needs TikTok's own number of the trade", () => {
    for (const trade of ['', 'dentist', '2903.1', ' 29']) {
      refused(createAccount, customer({ trade }), 'industry_needed', 'advertiser.trade');
    }
  });

  it('keeps to the lengths of the page and cuts nothing', () => {
    const named = (length: number) => ({ ...account, name: `[mk12345678]`.padStart(length, 'a ') });
    expect(bodyOf(createAccount, named(100)).advertiser_info.name).toHaveLength(100);
    refused(createAccount, named(101), 'too_long', 'name');
    const link = (length: number) => 'https://a.example/'.padEnd(length, 'a');
    for (const [field, make] of [
      ['legalName', (length: number) => 'a'.repeat(length)],
      ['websiteUrl', link],
    ] as const) {
      expect(() => createAccount.build(ctx, customer({ [field]: make(255) }))).not.toThrow();
      refused(createAccount, customer({ [field]: make(256) }), 'too_long', `advertiser.${field}`);
      refused(
        createAccount,
        customer({ [field]: '' }),
        'text_not_supported',
        `advertiser.${field}`,
      );
    }
    const websiteUrl = 'fjord-dental.example';
    refused(createAccount, customer({ websiteUrl }), 'not_supported', 'advertiser.websiteUrl');
  });

  it('must carry the marker, for nothing else finds it again', () => {
    refused(createAccount, { ...account, marker: '' }, 'marker_missing', 'marker');
    refused(createAccount, { ...account, name: 'Fjord Dental' }, 'marker_missing', 'name');
  });

  it('is refused with a portfolio, currency or Business Center of another form', () => {
    refused(createAccount, { ...account, billingId: '' }, 'id_invalid', 'billingId');
    refused(createAccount, { ...account, currency: 'usd' }, 'not_supported', 'currency');
    refused(createAccount, account, 'id_invalid', 'accountId', { ...ctx, accountId: 'bc' });
  });

  it('is doubtful without its id', () => {
    for (const advertiser_id of [undefined, null, '', '0', 0]) {
      expect(read(createAccount, account, success({ advertiser_id }))).toMatchObject(doubtful);
    }
  });
});

describe('finding accounts', () => {
  it('goes through all pages and keeps only names with the marker itself', () => {
    const input = { marker: 'mk1', cursor: null };
    const names = ['Gym [mk1]', 'Gym [mk12]', 'Gym [MK1]', 'Gym'];
    const rows = names.map((advertiser_name, i) =>
      row({ advertiser_id: `${i + 1}`, advertiser_name }),
    );
    const first = findAccounts.parse(ctx, input, {
      status: 200,
      headers: {},
      body: bytesOf(list(rows, 2)),
    });
    expect(first.ok && first.value.items.map(({ accountId }) => accountId)).toEqual(['1']);
    const cursor = first.ok ? first.value.nextCursor : null;
    const next = new URL(findAccounts.build(ctx, { ...input, cursor }).url).searchParams;
    expect([next.get('page'), next.get('filtering')]).toEqual(['2', '{"keyword":"mk1"}']);
    expect(read(findAccounts, { ...input, cursor }, list([], 2, 2))).toEqual({
      ok: true,
      value: { items: [], nextCursor: null },
    });
  });

  it('lists all only for null, never for a marker that is missing', () => {
    expect(findAccounts.build(ctx, { marker: null, cursor: null }).url).not.toContain('filtering');
    for (const marker of ['', ' ', undefined]) {
      refused(findAccounts, { marker, cursor: null }, 'marker_missing', 'marker');
    }
    refused(findAccounts, { marker: null, cursor: 'managed:2' }, 'cursor', 'cursor');
  });

  it('is asked of the Business Center in accountId, never of managerId', () => {
    const { url } = findAccounts.build(
      { ...ctx, managerId: OTHER_BC },
      { marker: null, cursor: null },
    );
    expect(new URL(url).searchParams.get('bc_id')).toBe(BC);
    const wrong = { ...ctx, accountId: 'bc', managerId: BC };
    refused(findAccounts, { marker: null, cursor: null }, 'id_invalid', 'accountId', wrong);
  });
});

describe('the notes of the manager', () => {
  it('tell what a caller must know before it moves money or makes an account', () => {
    const move = WIRE_NOTES['manager.moveBalance']?.note;
    expect(move).toContain(
      'An answer that is lost is never sent again: read the balance and the transaction list first.',
    );
    for (const part of [
      '30 minutes',
      'approved partners',
      'min_transferable_amount',
      'three hours',
    ]) {
      expect(move).toContain(part);
    }
    const create = WIRE_NOTES['manager.createAccount']?.note;
    for (const part of ['findAccounts', 'DIRECT', 'FAILED', 'MONTHLY_BUDGET', 'UNLIMITED']) {
      expect(create).toContain(part);
    }
    const names = [
      'valid_account_balance',
      'frozen_balance',
      'transferable_amount',
      'grant_balance',
    ];
    for (const part of names) expect(WIRE_NOTES['manager.readBalance']?.note).toContain(part);
  });
});
