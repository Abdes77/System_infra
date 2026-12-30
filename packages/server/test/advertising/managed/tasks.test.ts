// The tasks of managed advertising (Q41.1260): the closed list against the table of the spec, what
// a task refuses to hold, who may end one, and what a tenant sees.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import en from '../../../src/advertising/managed/locales/en.json' with { type: 'json' };
import { REQUIRED_MEMBERS } from '../../../src/advertising/managed/members.ts';
import {
  type AdsTaskCode,
  ALARM_TASK,
  endAdsTask,
  mayEnd,
  putAdsTask,
  TASKS,
  type TaskAddress,
  type TaskParams,
  taskRule,
  taskText,
  tenantTasks,
} from '../../../src/advertising/managed/tasks.ts';
import { managedText } from '../../../src/advertising/managed/text.ts';
import { managedCase } from './attacks/cases.ts';
import { later, managedTenant, NOW, purgeManagedTenants } from './support.ts';

// The table of Q41.1260, written from the spec.
const STAFF_HAND = `trade_check trade_value manager_access our_mistake not_usable refused
  account_unclear deposit_unclear deposit_loss money_left attach_billing smart_plus link_tiktok
  page_check page_release account_twice account_unknown close_by_hand details_changed
  compare_invoices invoice_mismatch paid_without_money refund_failed dispute fee_missing
  deposit_outside`.split(/\s+/);
const STAFF_ITSELF = `nothing_to_open our_address open_by_hand account_gone portfolio deposit_small
  deposit_stuck center_empty`.split(/\s+/);
const TENANT = `advertiser_data page_choose page_access tiktok_link verification not_possible
  platform_not_possible`.split(/\s+/);
const ANSWERS = ['allow', 'refuse', 'again', 'give_up'] as const;

const EXTERNAL = '7111111111111111111';
const ALARM = 'alarm_wrong_account';
let t1: string;
let t2: string;
const tenants: string[] = [];
const tenant = async (): Promise<string> => {
  const { id } = await managedTenant();
  tenants.push(id);
  return id;
};
/** The external id of the tasks without a tenant, this file's own. */
const orphan = String(BigInt(`0x${newId().replaceAll('-', '').slice(-16)}`));

beforeAll(async () => {
  t1 = await tenant();
  t2 = await tenant();
});
const sql = (text: string, params: unknown[]) =>
  withConn('admin', 'platform', (c) => c.query<Record<string, unknown>>(text, params));
afterAll(async () => {
  await sql(
    `delete from platform.ads_tasks
      where tenant_id = any($1::uuid[]) or (tenant_id is null and subject = $2)`,
    [tenants, orphan],
  );
  await purgeManagedTenants();
});

const rowsOf = (tenantId: string, code: string) =>
  sql(
    `select "for", platform, params, subject, state, count, answer from platform.ads_tasks
      where tenant_id = $1::uuid and code = $2 order by opened_at, id`,
    [tenantId, code],
  );
/** What a task of this code is about, when it is about something. */
const subjectOf = (code: string): string =>
  ({ external_id: EXTERNAL, account_id: t1, none: '' })[taskRule(code)?.subject ?? 'none'];
const at = (code: string, over: Partial<TaskAddress> = {}): TaskAddress => ({
  tenantId: t1,
  platform: 'tiktok',
  code: code as AdsTaskCode,
  subject: subjectOf(code),
  now: NOW,
  ...over,
});
const put = (code: string, params: unknown = null, over: Partial<TaskAddress> = {}) =>
  putAdsTask({ ...at(code, over), params: params as TaskParams | null });
const refusalOf = (work: Promise<unknown>): Promise<Error | null> =>
  work.then(
    () => null,
    (e: Error) => e,
  );

describe('the list', () => {
  it('is the table of the spec: who, and what ends it', () => {
    const by = (whom: string, hand: boolean) =>
      Object.entries(TASKS)
        .filter(([, rule]) => rule.for === whom && rule.hand === hand)
        .map(([code]) => code);
    expect(by('staff', true)).toEqual(STAFF_HAND);
    expect(by('staff', false)).toEqual(STAFF_ITSELF);
    expect(by('tenant', false)).toEqual(TENANT);
    expect(by('tenant', true)).toEqual([]);
  });

  it('gives a subject to the tasks of which a tenant can have several', () => {
    const withSubject = Object.entries(TASKS).filter(([, rule]) => rule.subject !== null);
    expect(Object.fromEntries(withSubject.map(([code, rule]) => [code, rule.subject]))).toEqual({
      money_left: 'external_id',
      close_by_hand: 'external_id',
      account_unknown: 'external_id',
      account_gone: 'external_id',
      account_twice: 'external_id',
      deposit_outside: 'external_id',
      invoice_mismatch: 'external_id',
      smart_plus: 'account_id',
    });
  });

  it('takes alarm_<code> as a pattern: for staff, ended by hand, without a subject', () => {
    for (const code of [ALARM, 'alarm_x', `alarm_${'x'.repeat(58)}`]) {
      expect(taskRule(code)).toBe(ALARM_TASK);
    }
    expect(ALARM_TASK).toMatchObject({ for: 'staff', hand: true, subject: null });
    for (const code of [
      ...['alarm_', 'alarm', 'alarm_Bakery', 'alarm_1', 'alarm_x_', 'alarm_x__y'],
      ...['alarm_paid_7654321', 'alarm_wrong_account\n', `alarm_${'x'.repeat(59)}`],
    ]) {
      expect(taskRule(code), code).toBeNull();
    }
    expect(taskRule('constructor')).toBeNull();
  });
});

describe('who ends a task', () => {
  it('M8-8: staff end only what is theirs to end, with the answers it takes', () => {
    managedCase('M8-8');
    for (const code of ['deposit_small', 'center_empty', 'account_gone']) {
      expect(mayEnd(code, 'again'), code).toBe(false);
    }
    expect(mayEnd('trade_check', 'again')).toBe(false);
    expect(mayEnd('page_check', 'again')).toBe(false);
    expect(mayEnd('manager_access', 'give_up')).toBe(false);
    expect(mayEnd('page_access', 'allow')).toBe(false);
    for (const answer of ['allow', 'refuse'] as const) {
      expect(mayEnd('trade_check', answer)).toBe(true);
    }
    for (const answer of ['again', 'give_up'] as const) {
      expect(mayEnd('account_unclear', answer)).toBe(true);
    }
  });

  it('takes from the list exactly these answers', () => {
    const takes = (code: string) => [null, ...ANSWERS].filter((answer) => mayEnd(code, answer));
    const special: Record<string, unknown> = {
      trade_check: ['allow', 'refuse'],
      page_check: ['allow', 'refuse'],
      manager_access: ['again'],
      trade_value: ['again', 'give_up'],
      our_mistake: ['again', 'give_up'],
      not_usable: ['again', 'give_up'],
      refused: ['again', 'give_up'],
      account_unclear: ['again', 'give_up'],
      attach_billing: [null, 'again', 'give_up'],
      // Only the procedure that books what was found ends these.
      deposit_unclear: [],
      deposit_loss: [],
    };
    for (const code of STAFF_HAND) expect(takes(code), code).toEqual(special[code] ?? [null]);
    for (const code of [...STAFF_ITSELF, ...TENANT]) expect(takes(code), code).toEqual([]);
    expect(takes(ALARM)).toEqual([null]);
    expect(takes('no_such_code')).toEqual([]);
    expect(TASKS.deposit_unclear.endedBy).toBe('deposits.settle');
    expect(TASKS.deposit_loss.endedBy).toBe('deposits.writeOff');
  });

  it('ends one by the answer of staff, and one by itself', async () => {
    await put('trade_check');
    await expect(endAdsTask({ ...at('trade_check'), how: 'again' })).rejects.toThrow(TypeError);
    expect(await rowsOf(t1, 'trade_check')).toMatchObject([{ state: 'open' }]);
    expect(await endAdsTask({ ...at('trade_check'), how: 'refuse' })).toBe(true);
    expect(await endAdsTask({ ...at('trade_check'), how: 'refuse' })).toBe(false);
    expect(await rowsOf(t1, 'trade_check')).toMatchObject([{ state: 'done', answer: 'refuse' }]);

    await put('deposit_small');
    await expect(endAdsTask({ ...at('deposit_small'), how: 'again' })).rejects.toThrow(TypeError);
    expect(await endAdsTask({ ...at('deposit_small', { tenantId: t2 }), how: null })).toBe(false);
    expect(await endAdsTask({ ...at('deposit_small'), how: null })).toBe(true);
    expect(await rowsOf(t1, 'deposit_small')).toMatchObject([{ state: 'done', answer: null }]);
  });
});

describe('putting a task', () => {
  it('counts up when it is put twice; new params replace the old ones, null keeps them', async () => {
    const [first, second] = [newId(), newId()];
    await put('attach_billing', { accountId: first });
    await put('attach_billing', { accountId: second }, { now: later(1) });
    await put('attach_billing', null, { now: later(2) });
    expect(await rowsOf(t1, 'attach_billing')).toEqual([
      {
        for: 'staff',
        platform: 'tiktok',
        params: { accountId: second },
        subject: '',
        state: 'open',
        count: 3,
        answer: null,
      },
    ]);
  });

  it('writes each form of a param, and one task for each subject', async () => {
    await put('advertiser_data', { missing: ['trade', 'city'] }, { platform: null });
    expect(await rowsOf(t1, 'advertiser_data')).toMatchObject([
      { for: 'tenant', platform: null, params: { missing: ['city', 'trade'] } },
    ]);
    await put('open_by_hand', { waiting: 4950 });
    expect(await rowsOf(t1, 'open_by_hand')).toMatchObject([{ params: { waiting: 4950 } }]);
    await put('close_by_hand', { why: 'unread' });
    await put('close_by_hand', { why: 'spending' }, { subject: '42', now: later(1) });
    expect(await rowsOf(t1, 'close_by_hand')).toMatchObject([
      { subject: EXTERNAL, params: { why: 'unread' } },
      { subject: '42', params: { why: 'spending' } },
    ]);
    const ids = { accountId: newId(), changeId: newId(), chargeId: newId(), depositId: newId() };
    await put(ALARM, ids);
    expect(await rowsOf(t1, ALARM)).toMatchObject([{ params: ids }]);
  });

  it('M5-21: each account whose invoice does not fit is a task of its own, with its month', async () => {
    managedCase('M5-21');
    const id = await tenant();
    const [first, second] = ['7111111111111111111', '7333333333333333333'] as const;
    const mismatch = (subject: string, month: string, minutes: number) =>
      put('invoice_mismatch', { month }, { tenantId: id, subject, now: later(minutes) });
    await mismatch(first, '2027-02', 0);
    await mismatch(second, '2027-02', 1);
    // The first one is compared again and its line fits now.
    const done = { ...at('invoice_mismatch', { tenantId: id, subject: first }), how: null };
    expect(await endAdsTask(done)).toBe(true);
    expect(await endAdsTask(done)).toBe(false);
    expect(await rowsOf(id, 'invoice_mismatch')).toMatchObject([
      { subject: first, state: 'done', count: 1, params: { month: '2027-02' } },
      { subject: second, state: 'open', count: 1, params: { month: '2027-02' } },
    ]);
  });

  it('puts and ends a task without a tenant', async () => {
    const task = at('account_unknown', { tenantId: null, subject: orphan });
    await putAdsTask({ ...task, params: null });
    expect(await endAdsTask({ ...task, tenantId: t1, how: null })).toBe(false);
    expect(await endAdsTask({ ...task, how: null })).toBe(true);
  });
});

describe('what a task refuses to hold', () => {
  it('M7-1: a name, an address, an amount, a message, a token, a code of nobody', async () => {
    managedCase('M7-1');
    const id = await tenant();
    const attempts: [string, unknown][] = [
      ['advertiser_data', { missing: ['Hafenweg 1, Hamburg'] }],
      ['advertiser_data', { name: 'Bakery GmbH' }],
      ['deposit_unclear', { amountMinor: 7654321 }],
      ['advertiser_data', { error: 'Your account was disabled' }],
      ['advertiser_data', { token: 'EAABsbCS1234' }],
      ['bakery_gmbh', null],
    ];
    for (const [code, params] of attempts) {
      await expect(put(code, params, { tenantId: id })).rejects.toThrow(TypeError);
    }
    expect(await sql('select 1 from platform.ads_tasks where tenant_id = $1::uuid', [id])).toEqual(
      [],
    );
  });

  // Each value under a name that the code allows, or a name that it does not.
  const uuid = newId();
  it.each<[string, string, unknown]>([
    ['text for an id', 'refused', { accountId: 'Bakery GmbH' }],
    ['an id of the platform for ours', 'refused', { accountId: EXTERNAL }],
    ['more than an id', 'refused', { accountId: `${uuid}\nBakery` }],
    ['an id in capitals', 'refused', { accountId: uuid.toUpperCase() }],
    ['no value', 'refused', { accountId: null }],
    ['an undefined value', 'refused', { accountId: undefined }],
    ['an object', 'refused', { accountId: { name: 'Bakery GmbH' } }],
    ["another tenant's id", 'refused', { tenantId: uuid }],
    ['a name for a name', 'refused', { 'Bakery GmbH': uuid }],
    ['a name every object has', 'refused', { toString: uuid }],
    ['a good param beside a bad one', 'refused', { accountId: uuid, note: 'Bakery' }],
    ['a number the code does not have', 'refused', { waiting: 5 }],
    ['part of a number', 'open_by_hand', { waiting: 12.34 }],
    ['a number below 0', 'open_by_hand', { waiting: -1 }],
    ['a number that is none', 'open_by_hand', { waiting: Number.NaN }],
    ['a number as text', 'open_by_hand', { waiting: '100 EUR' }],
    ['a code that is not of its list', 'close_by_hand', { why: 'disabled' }],
    ['a code of another task', 'money_left', { why: 'spending' }],
    ['a member that is none', 'advertiser_data', { missing: ['city', 'Hamburg'] }],
    ['a member twice', 'advertiser_data', { missing: ['city', 'city'] }],
    ['no member', 'advertiser_data', { missing: [] }],
    ['a member outside a list', 'advertiser_data', { missing: 'city' }],
    ['a month that is none', 'invoice_mismatch', { month: '2027-13' }],
    ['a day for a month', 'invoice_mismatch', { month: '2027-02-01' }],
    ['more than a month', 'invoice_mismatch', { month: '2027-02\nBakery' }],
    ['a name before a month', 'invoice_mismatch', { month: 'Bakery 2027-02' }],
    ['a month as a number', 'invoice_mismatch', { month: 202702 }],
    ['the amount of the invoice', 'invoice_mismatch', { month: '2027-02', invoicedMinor: 7654321 }],
    ['a month for another task', 'compare_invoices', { month: '2027-02' }],
    ['text for the params', 'refused', 'Your account was disabled'],
    ['a list for the params', 'refused', [uuid]],
  ])('%s', async (_what, code, params) => {
    const error = await refusalOf(put(code, params, { tenantId: t2 }));
    expect(error).toBeInstanceOf(TypeError);
    // The error may be logged, so it repeats nothing it was given.
    expect(error?.message).not.toMatch(/Bakery|Hamburg|disabled|EUR|12\.34|7111|[0-9a-f]{8}-/i);
    expect(await rowsOf(t2, code)).toEqual([]);
  });

  it.each<[string, string, Partial<TaskAddress>]>([
    ['a name as subject', 'money_left', { subject: 'Bakery GmbH' }],
    ['no subject where one is needed', 'money_left', { subject: '' }],
    ['an invoice of no account', 'invoice_mismatch', { subject: '' }],
    ['our id for the id of the platform', 'money_left', { subject: uuid }],
    ['the id of the platform for ours', 'smart_plus', { subject: EXTERNAL }],
    ['a subject where there is none', 'refused', { subject: EXTERNAL }],
    ['a platform that is none', 'refused', { platform: 'Bakery' as never }],
    ['a name for the tenant', 'refused', { tenantId: 'Bakery GmbH' }],
    ['a task for a tenant without one', 'page_access', { tenantId: null }],
  ])('%s', async (_what, code, over) => {
    const error = await refusalOf(put(code, null, { tenantId: t2, ...over }));
    expect(error).toBeInstanceOf(TypeError);
    expect(error?.message).not.toMatch(/Bakery|7111|[0-9a-f]{8}-/i);
    expect(await rowsOf(t2, code)).toEqual([]);
  });

  // Its number is a figure of money (Q41.1244): of all customers together, so it names none.
  it('center_empty holds its number for the platform alone, never beside a customer', async () => {
    const only = { ...at('center_empty', { tenantId: null, platform: 'linkedin' }) };
    const read = () =>
      sql(
        `select tenant_id, params from platform.ads_tasks
          where code = 'center_empty' and platform = 'linkedin' and state = 'open'`,
        [],
      );
    for (const [over, params] of [
      [{ tenantId: t2 }, { needUnits: 5000 }],
      [{ tenantId: t2 }, null],
      [{}, { needUnits: 5000, accountId: uuid }],
      [{}, { depositId: uuid }],
      [{}, { needUnits: '100 EUR' }],
      [{}, { needUnits: 12.34 }],
    ] as [Partial<TaskAddress>, TaskParams | null][]) {
      await expect(putAdsTask({ ...only, ...over, params })).rejects.toThrow(TypeError);
    }
    expect(await read()).toEqual([]);
    try {
      await putAdsTask({ ...only, params: { needUnits: 5000 } });
      expect(await read()).toEqual([{ tenant_id: null, params: { needUnits: 5000 } }]);
      expect(await endAdsTask({ ...only, how: null })).toBe(true);
    } finally {
      await sql(
        `delete from platform.ads_tasks where code = 'center_empty' and platform = 'linkedin'`,
        [],
      );
    }
  });

  it('refuses a time that is none', async () => {
    await expect(put('refused', null, { tenantId: t2, now: 'soon' })).rejects.toThrow(RangeError);
    expect(await rowsOf(t2, 'refused')).toEqual([]);
  });
});

it('a tenant sees its own open tasks, and none of the staff or of another tenant', async () => {
  const [a, b] = [await tenant(), await tenant()];
  await put('advertiser_data', { missing: ['website_url'] }, { tenantId: a, platform: null });
  await put('page_access', null, { tenantId: a, platform: 'meta', now: later(1) });
  await put('verification', null, { tenantId: a, platform: 'google', now: later(2) });
  await put('trade_check', null, { tenantId: a });
  await put('page_choose', null, { tenantId: b, platform: 'linkedin' });
  await endAdsTask({ ...at('verification', { tenantId: a, platform: 'google' }), how: null });
  expect(await tenantTasks(a)).toEqual([
    { code: 'advertiser_data', platform: null, params: { missing: ['website_url'] } },
    { code: 'page_access', platform: 'meta', params: {} },
  ]);
  expect(await tenantTasks(b)).toEqual([{ code: 'page_choose', platform: 'linkedin', params: {} }]);
});

describe('the texts', () => {
  const codes = [...Object.keys(TASKS), ALARM] as AdsTaskCode[];

  it('every code has a text, and every text a code', () => {
    expect(Object.keys(en.task)).toEqual([...Object.keys(TASKS), 'alarm']);
    for (const code of codes) {
      expect(taskText(code).length, code).toBeGreaterThan(80);
      expect(taskText(code), code).not.toMatch(/[{}]|undefined/);
    }
    expect(taskText(ALARM)).toContain('"wrong_account"');
    expect(() => taskText('no_such_code' as AdsTaskCode)).toThrow(TypeError);
  });

  it('name exactly the answers the task takes, and say when it ends by itself', () => {
    for (const code of codes) {
      const rule = taskRule(code);
      const named = ANSWERS.filter((answer) => taskText(code).includes(`"${answer}"`));
      expect(named, code).toEqual(rule?.answers.filter((answer) => answer !== null));
      if (rule?.for === 'staff') {
        expect(/task ends\s+by itself/.test(taskText(code)), code).toBe(!rule.hand);
      }
    }
  });

  it('managedText throws for a key without a text and for a value that is missing', () => {
    expect(() => managedText('task')).toThrow('no text for "task"');
    expect(() => managedText('task.constructor')).toThrow('no text');
    expect(() => managedText('task.alarm')).toThrow('needs the value "alarm"');
  });

  it('ask the tenant only for what the spec wants to know', () => {
    expect([...REQUIRED_MEMBERS]).toEqual(
      'legal_name country street city region postal_code website_url time_zone trade'.split(' '),
    );
  });
});
