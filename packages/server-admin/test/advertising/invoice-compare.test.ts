// The platforms' invoices, compared on a stand-in ledger (TADMS25b, Q41.1262, Q41.1260): what is stored
// and answered for each line, the task of an account and its end, the tax that staff accept, and what
// happens when two do it at once, a customer leaves, or the run breaks off. The cases that any ledger
// must pass are in stand-in-ledger.ts. The file works in a scratch database, because it writes places,
// lines and tasks of whole platforms and takes a right away from the server's role.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { putAdsTask, TASKS } from '@erp/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../db/test/dated/scratch.ts';
import { managedCase } from '../../../server/test/advertising/managed/attacks/cases.ts';
import {
  acceptTax,
  compareInvoices,
  type InvoiceAnswer,
  type InvoiceLine,
} from '../../src/advertising/invoices.ts';
import { deleteTenant } from '../../src/procedures/delete.ts';
import {
  deletionStoppedBy,
  deletionWaitingFor,
  isWaitingFor,
  pidOf,
} from '../export-delete/races-support.ts';
import {
  type Account,
  comparisonCases,
  FEB,
  lineOf,
  type Month,
  NOW,
  nextId,
  openAccount,
  STAFF,
  type StandInLedger,
  standInLedger,
  storedLine,
  tasksOf,
} from './stand-in-ledger.ts';

const JAN = '2027-01';
const MAR = '2027-03';
const APR = '2027-04';
/** `NOW` and this many minutes. */
const later = (minutes: number): string =>
  new Date(Date.parse(NOW) + minutes * 60_000).toISOString();

const scratch = scratchDatabases('erp_ads_invoices_');
let owner: ReturnType<ScratchDb['connect']>;
const sql = async (text: string, params: unknown[] = []): Promise<Record<string, unknown>[]> => [
  ...(await owner.unsafe(text, params as never[])),
];
let world: StandInLedger;

beforeAll(async () => {
  const db = await scratch.createMigrated();
  for (const [name, url] of Object.entries(db.env)) vi.stubEnv(name, url);
  owner = db.connect('migrator');
  await sql(
    `insert into platform.databases (id, region) values ('main', 'eu') on conflict do nothing`,
  );
}, SCRATCH_TIMEOUT_MS);
beforeEach(() => {
  world = standInLedger();
});
afterEach(() => {
  vi.restoreAllMocks();
});

comparisonCases('a stand-in ledger', sql, () => world);

/** An account whose months are counted and booked at 100.00 each unless `months` says otherwise. */
async function account(
  over: Parameters<typeof openAccount>[2] = {},
  months: Record<string, Month> = {},
): Promise<Account> {
  const made = await openAccount(sql, world, over);
  for (const month of [JAN, FEB, MAR, APR]) await tell(made, month, months[month]);
  return made;
}
const tell = ({ tenantId, accountId, platform }: Account, month: string, says: Month = {}) =>
  world.tell(
    { tenantId, accountId, platform, month },
    { counted: 10_000, booked: 10_000, ...says },
  );

const compare = (
  lines: readonly InvoiceLine[],
  { month = FEB, now = NOW, platform = 'google', source = world.source, setBy = STAFF }: Over = {},
) => compareInvoices(source, { platform, month, lines, setBy, now });
type Over = {
  month?: string;
  now?: string;
  platform?: Account['platform'];
  source?: StandInLedger['source'];
  setBy?: string;
};
/** One line of an account; its answer. */
const put = async (
  of: Pick<Account, 'externalId' | 'platform'>,
  line: Partial<InvoiceLine> = {},
  over: Over = {},
): Promise<InvoiceAnswer> => {
  const [answer] = await compare([lineOf(of, line)], { platform: of.platform, ...over });
  return answer as InvoiceAnswer;
};
const accept = (
  of: Account,
  over: { month?: string; version?: number; note?: string; now?: string; platform?: 'meta' } = {},
) =>
  acceptTax({
    platform: of.platform,
    month: FEB,
    externalId: of.externalId,
    version: 1,
    by: STAFF,
    note: 'VAT of Ireland',
    now: later(5),
    ...over,
  });
const rows = async (from: string): Promise<number> =>
  Number((await sql(`select count(*)::int as n from ${from}`))[0]?.n);
const task = (of: Account, month: string, state: 'open' | 'done', count: number) => ({
  tenant_id: of.tenantId,
  params: { month },
  state,
  count,
});
/** Staff end the open task by hand, as `tasks.done` will. */
const endByHand = (of: Account, at: string) =>
  sql(
    `update platform.ads_tasks set state = 'done', done_at = $2::timestamptz, done_by = $3::uuid
      where subject = $1 and state = 'open'`,
    [of.externalId, at, STAFF],
  );

describe('what is answered', () => {
  it('a fee one unit above the invoice is refused as an answer, and the others are stored', async () => {
    const [good, bad, next] = [await account(), await account(), await account()];
    const answers = await compare([
      lineOf(good),
      lineOf(bad, { surchargeMinor: 10_001 }),
      lineOf(next, { invoicedMinor: 20_000 }),
    ]);
    expect(answers.map((one) => [one.externalId, one.answer, one.verdict?.ok])).toEqual([
      [good.externalId, 'stored', true],
      [bad.externalId, 'refused', undefined],
      [next.externalId, 'stored', false],
    ]);
    expect(await storedLine(sql, bad)).toBeUndefined();
    expect(await tasksOf(sql, bad)).toEqual([]);
    // A fee that is the whole invoice is a part of it.
    expect((await put(bad, { surchargeMinor: 10_000 })).answer).toBe('stored');
  });

  it.each<[string, Partial<InvoiceLine>]>([
    ['less than nothing', { invoicedMinor: -1 }],
    ['a part of a unit', { invoicedMinor: 100.5 }],
    ['no number', { invoicedMinor: Number.NaN }],
    ['more than two amounts may hold together', { invoicedMinor: 2 ** 52 }],
    ['a fee below 0', { surchargeMinor: -1 }],
    ['a fee left out', { surchargeMinor: undefined as never }],
    ['a tax below 0', { taxMinor: -1 }],
    ['a tax without end', { taxMinor: Number.POSITIVE_INFINITY }],
    ['a currency written small', { currency: 'eur' }],
    ['no currency', { currency: '' }],
  ])('a line with %s is refused, and the line that was there stays', async (_name, bad) => {
    const of = await account();
    await put(of);
    const before = await storedLine(sql, of);
    expect(await put(of, { ...bad, version: 1 })).toEqual({
      externalId: of.externalId,
      answer: 'refused',
      verdict: null,
    });
    expect(await storedLine(sql, of)).toEqual(before);
  });

  it('an id that nobody has is unknown and no more, whatever the line says', async () => {
    const lines = await rows('platform.ads_invoice_lines');
    for (const externalId of [nextId(), '', 'x', "1' or '1'='1", '1\0', '1'.repeat(200)]) {
      for (const over of [{}, { surchargeMinor: 10_001 }, { invoicedMinor: -1 }, { version: 3 }]) {
        expect(await put({ externalId, platform: 'google' }, over)).toEqual({
          externalId,
          answer: 'unknown',
          verdict: null,
        });
      }
    }
    expect(await rows('platform.ads_invoice_lines')).toBe(lines);
    expect(world.asked).toEqual([]);
  });

  it('put twice: the line is replaced, its version goes up, and an old version is a conflict', async () => {
    const of = await account();
    expect((await put(of, { invoicedMinor: 20_000, taxMinor: 5 })).verdict?.ok).toBe(false);
    expect((await put(of, { version: 1 }, { now: later(1) })).verdict?.ok).toBe(true);
    const second = await storedLine(sql, of);
    expect(second).toMatchObject({ version: 2, invoiced: 10_000, tax: 0, why: [], ok: true });
    expect(second?.compared_at).toEqual(new Date(later(1)));
    for (const version of [null, 1, 3, 0, 2.5]) {
      expect(await put(of, { version, invoicedMinor: 1 }), String(version)).toEqual({
        externalId: of.externalId,
        answer: 'conflict',
        verdict: null,
      });
    }
    // No line in that month yet, so there is no version of it either.
    expect((await put(of, { version: 2 }, { month: MAR })).answer).toBe('conflict');
    expect(await storedLine(sql, of)).toEqual(second);
    expect(await storedLine(sql, of, MAR)).toBeUndefined();
  });

  it('names who put the line in last, not who put it in first', async () => {
    const of = await account();
    await put(of);
    const second = newId();
    expect((await put(of, { version: 1 }, { setBy: second, now: later(1) })).answer).toBe('stored');
    expect(await storedLine(sql, of)).toMatchObject({ set_by: second, version: 2 });
  });

  it('500 lines are answered in their order, one that is wrong and one unknown among them', async () => {
    const first = await account();
    const all = [first];
    // A customer has one place in use, and any number that it gave back.
    for (let n = 1; n < 500; n += 1) {
      all.push(await account({ tenantId: first.tenantId, state: 'freed' }));
    }
    const lines = all.map((of) => lineOf(of));
    lines[7] = lineOf(all[7] as Account, { surchargeMinor: 10_001 });
    lines[250] = lineOf({ externalId: nextId() });
    lines[499] = lineOf(all[499] as Account, { invoicedMinor: 50_000 });
    const answers = await compare(lines);
    expect(answers.map((one) => one.externalId)).toEqual(lines.map((one) => one.externalId));
    const expected = lines.map((_, n) => (n === 7 ? 'refused' : n === 250 ? 'unknown' : 'stored'));
    expect(answers.map((one) => one.answer)).toEqual(expected);
    expect(answers.filter((one) => one.verdict?.ok === false)).toHaveLength(1);
    expect(await tasksOf(sql, all[499] as Account)).toEqual([task(first, FEB, 'open', 1)]);
  }, 60_000);

  it('501 lines, one account twice and a call without its parts throw before anything is read', async () => {
    const of = await account();
    const lines = await rows('platform.ads_invoice_lines');
    const many = Array.from({ length: 501 }, () => lineOf({ externalId: nextId() }));
    await expect(compare([...many.slice(1), lineOf(of)])).rejects.toThrow('at most 500 lines');
    await expect(compare([lineOf(of), lineOf(of)])).rejects.toThrow('an account stands twice');
    for (const over of [
      { month: '2027-13' },
      { month: '2027-2' },
      { platform: 'amazon' as never },
      { now: '2027-02-30T10:00:00.000Z' },
      { now: 'infinity' },
    ]) {
      await expect(put(of, {}, over), JSON.stringify(over)).rejects.toThrow();
    }
    await expect(
      compareInvoices(world.source, {
        platform: 'google',
        month: FEB,
        lines: [lineOf(of)],
        setBy: 'staff',
        now: NOW,
      }),
    ).rejects.toThrow('wants the staff user');
    expect(await compare([])).toEqual([]);
    expect(await rows('platform.ads_invoice_lines')).toBe(lines);
    expect(world.asked).toEqual([]);
  });
});

describe('the figures', () => {
  it('fee and tax never reach a booking: the source is asked for a place and a month, and told nothing', async () => {
    const of = await account({}, { [FEB]: { fee: [500, 500] } });
    const before = world.bookings();
    const line = { invoicedMinor: 10_500, surchargeMinor: 500, taxMinor: 1_995 };
    expect((await put(of, line)).verdict).toMatchObject({
      mediaMinor: 10_000,
      ourCostMinor: 2_495,
    });
    expect(await accept(of)).toBe(true);
    await put(of, { ...line, version: 2, taxMinor: 9_000 });
    expect(world.bookings()).toBe(before);
    const { tenantId, accountId, platform, externalId } = of;
    const at = { tenantId, accountId, platform, month: FEB };
    expect(world.asked.slice(0, 4)).toEqual([
      { what: 'account', at: { tenantId, platform, externalId } },
      { what: 'counted', at },
      { what: 'ledger', at },
      { what: 'expected', at },
    ]);
    expect(world.asked).toHaveLength(8);
  });

  const broken: [string, Partial<StandInLedger['source']>, string[]][] = [
    ['ledger fails', { ledgerOf: () => Promise.reject(new Error('Bakery 12.50')) }, ['not_booked']],
    [
      'ledger is no amount',
      { ledgerOf: async () => ({ minor: 0.5, currency: 'EUR' }) },
      ['not_booked'],
    ],
    [
      'figures are beyond any amount',
      { countedOf: async () => ({ minor: 2 ** 60, currency: 'EUR', complete: true }) },
      ['not_counted'],
    ],
    [
      'figures do not say whether they are complete',
      { countedOf: async () => ({ minor: 10_000, currency: 'EUR' }) as never },
      ['not_counted'],
    ],
    [
      'fee is turned round',
      { expectedOf: async () => ({ lowMinor: 5, highMinor: 1 }) },
      ['surcharge_unsure'],
    ],
    [
      'account cannot be found',
      { accountOf: () => Promise.reject(new TypeError('x')) },
      ['not_counted', 'surcharge_unsure', 'not_booked'],
    ],
    [
      'account is not one of ours',
      { accountOf: async () => 'account 7' },
      ['not_counted', 'surcharge_unsure', 'not_booked'],
    ],
  ];
  it.each(broken)(
    'a source whose %s leaves the line wrong, never right',
    async (_name, over, why) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const [of, other] = [await account(), await account()];
      const source = { ...world.source, ...over };
      const answers = await compare([lineOf(of), lineOf(other)], { source });
      for (const answer of answers) {
        expect(answer).toMatchObject({ answer: 'stored', verdict: { ok: false, why } });
      }
      expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'open', 1)]);
      // Without the account nothing else is asked: no figure is read for a place nobody named.
      if ('accountOf' in over) expect(world.asked).toEqual([]);
      // Ids and codes: nothing of what was read or said.
      expect(warn).toHaveBeenCalledTimes(2);
      for (const [message, detail] of warn.mock.calls) {
        expect(message).toBe('ads.invoice_figure_unread');
        expect(Object.keys(detail as object).sort()).toEqual([
          'error',
          'platform',
          'tenantId',
          'what',
        ]);
        expect(JSON.stringify(detail)).not.toMatch(/Bakery|12\.50/);
      }
    },
  );

  it('a customer that leaves while its figures are read: the line is nobody’s, and never right', async () => {
    const of = await account();
    const source = {
      ...world.source,
      countedOf: async (at: Parameters<StandInLedger['source']['countedOf']>[0]) => {
        await sql('update platform.ads_slots set tenant_id = null where external_id = $1', [
          of.externalId,
        ]);
        return world.source.countedOf(at);
      },
    };
    expect((await put(of, {}, { source })).verdict?.ok).toBe(false);
    expect(await storedLine(sql, of)).toMatchObject({
      tenant_id: null,
      account_id: null,
      counted: null,
      ledger: null,
      why: ['not_counted', 'surcharge_unsure', 'not_booked'],
    });
    expect(await tasksOf(sql, of)).toEqual([{ ...task(of, FEB, 'open', 1), tenant_id: null }]);
  });
});

describe('the task of an account', () => {
  const WRONG = { invoicedMinor: 20_000 };
  /** The line is stored and the call fails, because the server's role may not ask for a task meanwhile. */
  async function killedBeforeTheTask(call: () => Promise<unknown>): Promise<void> {
    const RIGHT = `execute on function platform_api.ads_task_put(text, uuid, text, text, jsonb, text, timestamptz)`;
    await sql(`revoke ${RIGHT} from erp_client, erp_admin`);
    try {
      await expect(call()).rejects.toThrow();
    } finally {
      await sql(`grant ${RIGHT} to erp_client, erp_admin`);
    }
  }

  it('is asked for again each time the line is wrong, and ends when it fits', async () => {
    const of = await account();
    await put(of, WRONG);
    await put(of, { ...WRONG, version: 1 }, { now: later(1) });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'open', 2)]);
    await put(of, { version: 2 }, { now: later(2) });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'done', 2)]);
    // Wrong once more: a new one.
    await put(of, { ...WRONG, version: 3 }, { now: later(3) });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'done', 2), task(of, FEB, 'open', 1)]);
  });

  it('is one for all months, does not end because another month fits, and names one that is wrong', async () => {
    const [of, other] = [await account(), await account()];
    await put(of, WRONG);
    await put(other, WRONG);
    // March fits: nothing is said again, and no second mail goes out.
    await put(of, {}, { month: MAR, now: later(1) });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'open', 1)]);
    // April is wrong too, and is mended first: the same task goes back to February.
    await put(of, WRONG, { month: APR, now: later(2) });
    expect(await tasksOf(sql, of)).toEqual([task(of, APR, 'open', 2)]);
    await put(of, { version: 1 }, { month: APR, now: later(3) });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'open', 3)]);
    await put(of, { version: 1 }, { now: later(4) });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'done', 3)]);
    // The other account's is its own.
    expect(await tasksOf(sql, other)).toEqual([task(other, FEB, 'open', 1)]);
  });

  it('that staff ended by hand is not opened again by a month that fits, only by one that does not', async () => {
    const of = await account();
    await put(of, WRONG);
    await endByHand(of, later(1));
    await put(of, {}, { month: MAR, now: later(2) });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'done', 1)]);
    await put(of, WRONG, { month: APR, now: later(3) });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'done', 1), task(of, APR, 'open', 1)]);
  });

  it('leaves the customer when its account does: the line put again is nobody’s, and so is the task', async () => {
    const of = await account();
    await put(of, WRONG);
    await sql('update platform.ads_slots set tenant_id = null where external_id = $1', [
      of.externalId,
    ]);
    await put(of, { version: 1 }, { now: later(1) });
    expect(await tasksOf(sql, of)).toEqual([
      task(of, FEB, 'done', 1),
      { ...task(of, FEB, 'open', 1), tenant_id: null },
    ]);
  });

  it('for a month without a line stays until that month has one that fits', async () => {
    const of = await account();
    // As a later job asks for it: the account spent in January, and nobody put a line in.
    await putAdsTask({
      tenantId: of.tenantId,
      platform: 'google',
      code: 'invoice_mismatch',
      subject: of.externalId,
      params: { month: JAN },
      now: NOW,
    });
    await put(of);
    expect(await tasksOf(sql, of)).toEqual([task(of, JAN, 'open', 1)]);
    await put(of, {}, { month: JAN });
    expect(await tasksOf(sql, of)).toEqual([task(of, JAN, 'done', 1)]);
  });

  it('for a month without a line keeps that month while another month is wrong, and does not end when that one fits', async () => {
    const of = await account();
    await putAdsTask({
      tenantId: of.tenantId,
      platform: 'google',
      code: 'invoice_mismatch',
      subject: of.externalId,
      params: { month: JAN },
      now: NOW,
    });
    await put(of, WRONG, { now: later(1) });
    expect(await tasksOf(sql, of)).toEqual([task(of, JAN, 'open', 2)]);
    // February fits: January still has no line, so nothing ends.
    await put(of, { version: 1 }, { now: later(2) });
    expect(await tasksOf(sql, of)).toEqual([task(of, JAN, 'open', 2)]);
    // February is wrong again and January gets a line that fits: the same task goes on with February.
    await put(of, { ...WRONG, version: 2 }, { now: later(3) });
    await put(of, {}, { month: JAN, now: later(4) });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'open', 4)]);
  });

  it('the same number at another platform is another account: lines, task and accepted tax are its own', async () => {
    const google = await account();
    const meta = await account({ platform: 'meta', externalId: google.externalId });
    // Meta's tax is accepted, and its March is wrong.
    await put(meta, { taxMinor: 1_900 });
    expect(await accept(meta)).toBe(true);
    await put(meta, WRONG, { month: MAR, now: later(6) });
    const metas = [task(meta, FEB, 'done', 1), task(meta, MAR, 'open', 1)];
    expect(await tasksOf(sql, meta)).toEqual(metas);
    // Google's line is measured against no rate, and has and ends a task of its own.
    expect((await put(google, { taxMinor: 1_900 }, { month: APR })).verdict?.why).toEqual([
      'tax_unusual',
    ]);
    expect(await tasksOf(sql, google)).toEqual([task(google, APR, 'open', 1)]);
    await put(google, { version: 1 }, { month: APR, now: later(1) });
    expect(await tasksOf(sql, google)).toEqual([task(google, APR, 'done', 1)]);
    expect(await tasksOf(sql, meta)).toEqual(metas);
  });

  it('is one that the list has, for staff, and holds the month and nothing else', async () => {
    expect(TASKS.invoice_mismatch).toMatchObject({ for: 'staff', subject: 'external_id' });
    const of = await account();
    await put(of, { ...WRONG, taxMinor: 777 });
    const [row] = await sql('select * from platform.ads_tasks where subject = $1', [of.externalId]);
    expect(row).toMatchObject({ for: 'staff', platform: 'google', params: { month: FEB } });
    // Without the two random ids: digits of theirs could look like an amount.
    const told = { ...row, id: null, tenant_id: null };
    expect(JSON.stringify(told)).not.toMatch(/20000|777/);
  });

  it.each([
    ['the same line again', (of: Account) => put(of, { ...WRONG, version: 1 })],
    ['the line with an old version', (of: Account) => put(of, WRONG)],
    ['another month, which fits', (of: Account) => put(of, {}, { month: MAR })],
  ])('killed between line and task: put right by %s', async (_name, again) => {
    const of = await account();
    await killedBeforeTheTask(() => put(of, WRONG));
    expect(await storedLine(sql, of)).toMatchObject({ ok: false, version: 1 });
    expect(await tasksOf(sql, of)).toEqual([]);
    await again(of);
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'open', 1)]);
  });

  it('that staff ended for a customer tells nobody of the account once it is nobody’s', async () => {
    const of = await account();
    await put(of, WRONG);
    await endByHand(of, later(1));
    await sql('update platform.ads_slots set tenant_id = null where external_id = $1', [
      of.externalId,
    ]);
    // Put again at the same instant of the decision clock, and the run breaks off before the task.
    await killedBeforeTheTask(() => put(of, { ...WRONG, version: 1 }));
    expect(await storedLine(sql, of)).toMatchObject({ tenant_id: null, ok: false, version: 2 });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'done', 1)]);
    await put(of, WRONG, { now: later(2) });
    expect(await tasksOf(sql, of)).toEqual([
      task(of, FEB, 'done', 1),
      { ...task(of, FEB, 'open', 1), tenant_id: null },
    ]);
  });

  it('a line that cannot be written fails the call, after the others were stored and have their task', async () => {
    const [bad, good] = [await account(), await account()];
    await sql(`create function platform.refuse_line() returns trigger language plpgsql as
      $$ begin raise exception 'this line is refused'; end $$`);
    await sql(`create trigger refuse_line before insert on platform.ads_invoice_lines for each row
      when (new.external_id = '${bad.externalId}') execute function platform.refuse_line()`);
    try {
      await expect(compare([lineOf(bad, WRONG), lineOf(good, WRONG)])).rejects.toThrow(
        'this line is refused',
      );
    } finally {
      await sql('drop trigger refuse_line on platform.ads_invoice_lines');
      await sql('drop function platform.refuse_line()');
    }
    expect(await storedLine(sql, bad)).toBeUndefined();
    expect(await tasksOf(sql, bad)).toEqual([]);
    expect(await storedLine(sql, good)).toMatchObject({ ok: false, version: 1 });
    expect(await tasksOf(sql, good)).toEqual([task(good, FEB, 'open', 1)]);
  });

  it('one task that fails keeps no other back, and the call fails', async () => {
    const [bad, good] = [await account(), await account()];
    // The open task is for the customer, so asking for it for staff is refused.
    await sql(
      `insert into platform.ads_tasks (id, tenant_id, platform, "for", code, subject, opened_at, last_at)
       values (gen_random_uuid(), $1::uuid, 'google', 'tenant', 'invoice_mismatch', $2, $3, $3)`,
      [bad.tenantId, bad.externalId, NOW],
    );
    await expect(compare([lineOf(bad, WRONG), lineOf(good, WRONG)])).rejects.toThrow();
    expect(await tasksOf(sql, good)).toEqual([task(good, FEB, 'open', 1)]);
  });
});

describe('a tax that staff accept', () => {
  const VAT = { taxMinor: 1_900 };

  it('is the measure of the next lines: from the last accepted line, never from one that was right', async () => {
    const of = await account();
    expect((await put(of, VAT)).verdict?.why).toEqual(['tax_unusual']);
    expect(await accept(of)).toBe(true);
    expect(await storedLine(sql, of)).toMatchObject({
      accepted_by: STAFF,
      accepted_at: new Date(later(5)),
      accepted_note: 'VAT of Ireland',
      why: [],
      ok: true,
      version: 2,
    });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'done', 1)]);
    // 20 % lies within 1 % of the invoice and is right; 21 % is measured against 19 % all the same.
    expect((await put(of, { taxMinor: 2_000 }, { month: MAR })).verdict?.ok).toBe(true);
    expect((await put(of, { taxMinor: 2_100 }, { month: APR })).verdict?.why).toEqual([
      'tax_unusual',
    ]);
    // Another rate accepted later counts from then on.
    expect(await accept(of, { month: APR, now: later(6) })).toBe(true);
    expect((await put(of, { taxMinor: 2_200 }, { month: JAN })).verdict?.ok).toBe(true);
    // Of this account only.
    expect((await put(await account(), VAT)).verdict?.why).toEqual(['tax_unusual']);
  });

  it('is the rate of the line accepted last by the clock, whatever its month, to the nearest basis point', async () => {
    const of = await account();
    await put(of, { taxMinor: 3_000 }, { month: APR });
    expect(await accept(of, { month: APR })).toBe(true);
    await put(of, { taxMinor: 1_000 });
    expect(await accept(of, { now: later(6) })).toBe(true);
    // 10 % from then on, although April with its 30 % is the later month.
    expect((await put(of, { taxMinor: 1_050 }, { month: MAR })).verdict?.ok).toBe(true);
    expect((await put(of, { taxMinor: 3_000 }, { month: JAN })).verdict?.why).toEqual([
      'tax_unusual',
    ]);
    // 2 of 3 are 6667 basis points and not 6666: one point more than that of a million still fits.
    const million = { counted: 1_000_000, booked: 1_000_000 };
    const small = await account({}, { [FEB]: { counted: 3, booked: 3 }, [MAR]: million });
    await put(small, { invoicedMinor: 3, taxMinor: 2 });
    expect(await accept(small)).toBe(true);
    const march = { invoicedMinor: 1_000_000, taxMinor: 676_700 };
    expect((await put(small, march, { month: MAR })).verdict?.ok).toBe(true);
    const more = { ...march, taxMinor: 676_701, version: 1 };
    expect((await put(small, more, { month: MAR })).verdict?.why).toEqual(['tax_unusual']);
  });

  it('a line that was right without tax lets no tax pass', async () => {
    const of = await account();
    await put(of);
    expect((await put(of, { taxMinor: 100 }, { month: MAR })).verdict?.why).toEqual([
      'tax_unusual',
    ]);
  });

  it('is asked again when the line is put again', async () => {
    const of = await account();
    await put(of, VAT);
    await accept(of);
    expect((await put(of, { ...VAT, version: 2 }, { now: later(6) })).verdict?.why).toEqual([
      'tax_unusual',
    ]);
    expect(await storedLine(sql, of)).toMatchObject({
      accepted_by: null,
      accepted_at: null,
      accepted_note: null,
      version: 3,
    });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'done', 1), task(of, FEB, 'open', 1)]);
  });

  it('takes nothing else away: another difference stays, and so does the task', async () => {
    const of = await account();
    await put(of, { ...VAT, invoicedMinor: 12_000 });
    expect(await accept(of)).toBe(true);
    expect(await storedLine(sql, of)).toMatchObject({ why: ['more'], ok: false });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'open', 1)]);
  });

  it('ends no task while another month of the account is wrong: the task goes on with that month', async () => {
    const of = await account();
    await put(of, { invoicedMinor: 20_000 }, { month: MAR });
    await put(of, VAT);
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'open', 2)]);
    expect(await accept(of)).toBe(true);
    expect(await storedLine(sql, of)).toMatchObject({ why: [], ok: true });
    expect(await tasksOf(sql, of)).toEqual([task(of, MAR, 'open', 3)]);
  });

  it('is refused for another version, another place, and a line that has no rate', async () => {
    const of = await account();
    await put(of, VAT);
    const before = await storedLine(sql, of);
    for (const over of [
      { version: 2 },
      { version: 0 },
      { version: 1.5 },
      { version: 1e300 },
      { month: MAR },
      { platform: 'meta' as const },
    ]) {
      expect(await accept(of, over), JSON.stringify(over)).toBe(false);
    }
    expect(await storedLine(sql, of)).toEqual(before);
    const [free, more] = [await account(), await account()];
    await put(free, { invoicedMinor: 0, taxMinor: 0 });
    await put(more, { invoicedMinor: 100, taxMinor: 101 });
    for (const without of [free, more]) {
      expect(await accept(without)).toBe(false);
      expect(await storedLine(sql, without)).toMatchObject({ accepted_by: null, version: 1 });
    }
  });

  it('wants a note of 1 to 500 characters, which stands in its column and nowhere else', async () => {
    const of = await account();
    await put(of, VAT);
    for (const note of ['', '  ', 'x'.repeat(501), 'secret\0note']) {
      const error = await accept(of, { note }).catch((e: Error) => e);
      expect(error).toBeInstanceOf(RangeError);
      expect(String(error)).not.toMatch(/xxx|secret/);
    }
    const note = '\u{1F9FE}'.repeat(500);
    const log = vi.spyOn(console, 'warn');
    expect(await accept(of, { note })).toBe(true);
    expect((await storedLine(sql, of))?.accepted_note).toBe(note);
    expect(log).not.toHaveBeenCalled();
    for (const table of ['platform.staff_audit', 'platform.ads_tasks', 'tenant.audit_log']) {
      expect(await rows(`${table} x where x::text like '%\u{1F9FE}%'`), table).toBe(0);
    }
  });

  it('of two who accept at once one does', async () => {
    const of = await account();
    await put(of, VAT);
    const both = await Promise.all([accept(of), accept(of, { note: 'the other' })]);
    expect(both.sort()).toEqual([false, true]);
    expect((await storedLine(sql, of))?.version).toBe(2);
  });
});

/** Resolves when some session of the scratch database waits for `holder`. */
const waitedFor = (holder: number) =>
  expect
    .poll(async () =>
      rows(`pg_locks l where not l.granted and ${holder} = any(pg_blocking_pids(l.pid))`),
    )
    .toBeGreaterThan(0);

describe('at the same time', () => {
  it('of two staff who put one line at once one is told, for a first line and for a later one', async () => {
    const of = await account();
    for (const version of [null, 1, 2]) {
      const both = await Promise.all([
        put(of, { version, invoicedMinor: 20_000 }),
        put(of, { version, invoicedMinor: 30_000 }),
      ]);
      expect(both.map((one) => one.answer).sort(), String(version)).toEqual(['conflict', 'stored']);
      const stored = both[0]?.answer === 'stored' ? 20_000 : 30_000;
      expect(await storedLine(sql, of)).toMatchObject({
        invoiced: stored,
        version: (version ?? 0) + 1,
      });
      expect((await tasksOf(sql, of)).map((one) => one.state)).toEqual(['open']);
    }
  });

  it.each([
    ['stores it', false],
    ['stores it and asks for the task', true],
  ])(
    'a line that gets wrong while the task ends has its alarm all the same: another %s',
    async (_name, asked) => {
      const of = await account();
      await put(of, { invoicedMinor: 20_000 });
      await put(of, {}, { month: MAR });
      await withConn('migrator', 'platform', async (holder) => {
        const pid = await pidOf(holder.query);
        await holder.query('begin');
        await holder.query('select 1 from platform.ads_tasks where subject = $1 for update', [
          of.externalId,
        ]);
        // February fits now, so the task is about to end; meanwhile March is stored as wrong by another.
        const mended = put(of, { version: 1 }, { now: later(1) });
        await waitedFor(pid);
        await sql(
          `update platform.ads_invoice_lines set ok = false, why = '{more}', compared_at = $2
          where external_id = $1 and month = '${MAR}'`,
          [of.externalId, later(1)],
        );
        // The other's asking came before this end, so the task that ends has heard of March: that it
        // ended by itself must not count as somebody having been told.
        if (asked) {
          await holder.query(
            `update platform.ads_tasks
              set count = count + 1, last_at = $2::text::timestamptz, params = '{"month": "${MAR}"}'
            where subject = $1`,
            [of.externalId, later(1)],
          );
        }
        await holder.query('commit');
        expect((await mended).verdict?.ok).toBe(true);
      });
      const ended = asked ? task(of, MAR, 'done', 2) : task(of, FEB, 'done', 1);
      expect(await tasksOf(sql, of)).toEqual([ended, task(of, MAR, 'open', 1)]);
    },
  );

  /** Nothing of the customer is left, and the account's line, if any, names nobody. */
  async function expectGone(of: Account): Promise<void> {
    for (const table of [
      'tenants where id',
      'ads_invoice_lines where tenant_id',
      'ads_tasks where tenant_id',
    ]) {
      expect(await rows(`platform.${table} = '${of.tenantId}'`), table).toBe(0);
    }
  }
  /** Holds the line of February while `fn` runs, and lets it go after it. */
  const holdingLine = (of: Account, fn: (holder: number) => Promise<void>) =>
    withConn('migrator', 'platform', async (blocker) => {
      const holder = await pidOf(blocker.query);
      await blocker.query('begin');
      await blocker.query(
        'select 1 from platform.ads_invoice_lines where external_id = $1 for update',
        [of.externalId],
      );
      await fn(holder);
      await blocker.query('commit');
    });
  const deletionOf = (of: Account) =>
    deleteTenant(of.tenantId).then(
      () => 'deleted',
      (e: Error) => e.message,
    );

  it('the comparison first, then the deletion of the customer: both end, and nothing is left', async () => {
    const of = await account();
    await put(of);
    let compared: Promise<InvoiceAnswer> | undefined;
    let deletion: Promise<string> | undefined;
    await holdingLine(of, async (holder) => {
      // It has the customer's row by now, and waits for the line.
      compared = put(of, { version: 1, invoicedMinor: 20_000 });
      await waitedFor(holder);
      deletion = deletionOf(of);
      await expect.poll(() => deletionWaitingFor(of.tenantId, holder)).toBeGreaterThan(0);
    });
    expect((await compared)?.answer).toBe('stored');
    expect(await deletion).toBe('deleted');
    await expectGone(of);
  });

  it('the deletion first: the comparison waits for it, and the line of another month is nobody’s', async () => {
    const of = await account();
    await put(of);
    let deletion: Promise<string> | undefined;
    let compared: Promise<InvoiceAnswer> | undefined;
    await holdingLine(of, async (holder) => {
      deletion = deletionOf(of);
      const deleter = await deletionStoppedBy(of.tenantId, holder);
      compared = put(of, {}, { month: MAR });
      await waitedFor(deleter);
      expect(await isWaitingFor(deleter, holder)).toBe(true);
    });
    expect(await deletion).toBe('deleted');
    expect(await compared).toMatchObject({ answer: 'stored', verdict: { ok: false } });
    expect(await storedLine(sql, of, MAR)).toMatchObject({ tenant_id: null, counted: null });
    await expectGone(of);
    expect(await tasksOf(sql, of)).toEqual([{ ...task(of, MAR, 'open', 1), tenant_id: null }]);
  });
});

describe('attacks', () => {
  it('M1-15: a line for an account that belongs to nobody any more is stored, and no customer hears of it', async () => {
    managedCase('M1-15');
    // Closed by force: the account's place stays used, without its customer, who has a new one.
    const old = await account();
    await sql(
      `update platform.ads_slots set tenant_id = null, closed_at = $2 where external_id = $1`,
      [old.externalId, NOW],
    );
    const t1 = await account({ tenantId: old.tenantId });
    const t2 = await account();
    const before = world.bookings();
    const unknown = nextId();
    const answers = await compare([
      lineOf(old, { invoicedMinor: 12_000 }),
      lineOf({ externalId: unknown }, { invoicedMinor: 500 }),
    ]);
    expect(answers.map((one) => one.answer)).toEqual(['stored', 'unknown']);
    expect(await storedLine(sql, old)).toMatchObject({
      tenant_id: null,
      account_id: null,
      invoiced: 12_000,
      counted: null,
      ledger: null,
      ok: false,
    });
    expect(await storedLine(sql, { platform: 'google', externalId: unknown })).toBeUndefined();
    // Staff are told, about the account and about nobody.
    expect(await tasksOf(sql, old)).toEqual([{ ...task(old, FEB, 'open', 1), tenant_id: null }]);
    for (const { tenantId } of [t1, t2]) {
      expect(await rows(`platform.ads_tasks where tenant_id = '${tenantId}'`)).toBe(0);
      expect(await rows(`platform.ads_invoice_lines where tenant_id = '${tenantId}'`)).toBe(0);
    }
    expect(world.bookings()).toBe(before);
    expect(world.asked).toEqual([]);
  });

  it('M1-19: an account of another customer is compared with its own figures, one of another platform is unknown', async () => {
    managedCase('M1-19');
    const a = await account();
    const b = await account({}, { [FEB]: { counted: 50_000, booked: 50_000 } });
    const elsewhere = await account({ tenantId: a.tenantId, platform: 'meta' });
    const answers = await compare([lineOf(a), lineOf(b), lineOf(elsewhere)]);
    expect(answers[0]).toMatchObject({ answer: 'stored', verdict: { ok: true } });
    expect(answers[1]).toMatchObject({ answer: 'stored', verdict: { why: ['less'] } });
    expect(answers[2]).toEqual({
      externalId: elsewhere.externalId,
      answer: 'unknown',
      verdict: null,
    });
    expect(await storedLine(sql, b)).toMatchObject({
      tenant_id: b.tenantId,
      account_id: b.accountId,
      counted: 50_000,
      ledger: 50_000,
    });
    expect(await tasksOf(sql, b)).toEqual([task(b, FEB, 'open', 1)]);
    expect(await rows(`platform.ads_tasks where tenant_id = '${a.tenantId}'`)).toBe(0);
    for (const platform of ['google', 'meta'] as const) {
      expect(await storedLine(sql, { ...elsewhere, platform })).toBeUndefined();
    }
  });

  it('M5-22: 10^15 is stored to the unit and wrong; an amount that no number holds is refused', async () => {
    managedCase('M5-22');
    const of = await account();
    const before = world.bookings();
    const huge = 10 ** 15;
    expect((await put(of, { invoicedMinor: huge, taxMinor: huge })).verdict).toMatchObject({
      ok: false,
      why: ['more', 'tax_unusual'],
      unexplainedMinor: huge - 10_000,
    });
    const [exact] = await sql(
      `select invoiced_minor::text as invoiced, tax_minor::text as tax,
              unexplained_minor::text as unexplained
         from platform.ads_invoice_lines where external_id = $1`,
      [of.externalId],
    );
    expect(exact).toEqual({
      invoiced: '1000000000000000',
      tax: '1000000000000000',
      unexplained: '999999999990000',
    });
    expect(await tasksOf(sql, of)).toEqual([task(of, FEB, 'open', 1)]);
    expect((await put(of, { invoicedMinor: 2 ** 53, version: 1 })).answer).toBe('refused');
    expect(await storedLine(sql, of)).toMatchObject({ invoiced: huge, version: 1 });
    expect(world.bookings()).toBe(before);
  });
});
