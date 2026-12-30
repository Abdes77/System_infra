// The whole flow of the ledger (step T18LS20) in the order a company lives it: country packs, the
// settings, drafts, postings and their numbers, period locks, reversals, figures, the generic record
// screens, a restore of the workspace and one that is read-only. Everything a person does goes
// through real HTTP sessions; only the figures, the check of the balances and the restore have no
// tenant procedure and are called as functions. What each part does by itself is tested beside this
// file; here the parts meet.
//
// Every case makes its own legal entities, cases 5 and the last group their own workspaces, so the
// cases pass alone and in any order. Every day lies in a year that is over, because a lock never
// reaches into the future.
import type { ConfigObject } from '@erp/config';
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AdvanceOptions, RestoreRun } from '../../../server-admin/src/restore/engine.ts';
import {
  advanceRun,
  loadRestoreRun,
  requestRun,
} from '../../../server-admin/src/restore/engine.ts';
import {
  backdateTenant,
  restoreKit,
  restoreStaffOwner,
} from '../../../server-admin/test/restore/support.ts';
import { ledgerSums, type SumsQuery, verifyBalances } from '../../src/ledger/balances.ts';
import { requireLedgerTypes } from '../../src/ledger/context.ts';
import { createSystemEntry } from '../../src/ledger/post.ts';
import { reverseSystemEntry } from '../../src/ledger/reverse.ts';
import { updateEntity } from '../../src/money/entities.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { bytesOf, sha256Hex, useLocalStore } from '../files/support.ts';
import { inTenant } from '../money/numbering-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Member, objectOf, type Workspace } from '../procedures/support.ts';
import {
  issue,
  issuesOf,
  keyed,
  type LedgerWorld,
  ledgerWorld,
  openBooks,
  sql,
  systemChange,
} from './support.ts';

const KEYS = [
  ...['ledger.core', 'money.entities', 'money.packs', 'finance.periods'],
  ...['records.csv', 'records.search', 'records.history', 'files.attachments'],
];
const typeId = (key: string) => objectOf('record_type', key).id;
const fieldId = (type: string, key: string) => objectOf('field', key, typeId(type)).id;
const [ACCOUNT, ENTRY, LINE] = ['ledger_account', 'ledger_entry', 'ledger_line'].map(typeId) as [
  string,
  string,
  string,
];
const entryField = (key: string) => fieldId('ledger_entry', key);
const lineField = (key: string) => fieldId('ledger_line', key);
const accountField = (key: string) => fieldId('ledger_account', key);
const actor = { userId: null, staffId: null, requestId: 'test.ledger.flow' };

/** Reads every entry and account, and of the lines only those with the text `Own`. */
const OWN_LINES = {
  ...{ id: newId(), kind: 'role', key: 'x_own_lines', rev: 1 },
  body: {
    ...{ name: { en: 'Own lines' }, grants: {} },
    rules: {
      [ACCOUNT]: { read: { allow: true } },
      [ENTRY]: { read: { allow: true } },
      [LINE]: {
        read: {
          allow: true,
          when: {
            v: 1,
            root: { op: 'eq', left: { field: lineField('description') }, right: { value: 'Own' } },
          },
        },
      },
    },
  },
} as unknown as ConfigObject;

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Refusal {
  code?: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
}

/** A workspace with the calls of its people: the admin, one of the role `finance`, one of `OWN_LINES`. */
async function company() {
  const ws: Workspace = await crmWorkspace('standard', [OWN_LINES]);
  await overrideFeatures(ws.tenantId, Object.fromEntries(KEYS.map((key) => [key, true])));
  await setUserRoles(ws.db, actor, ws.mover.userId, [objectOf('role', 'finance').id]);
  await setUserRoles(ws.db, actor, ws.members.limited.userId, [OWN_LINES.id]);
  let app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  const { admin } = ws.members;
  const finance = ws.mover;

  const call = (who: Member, path: string, input?: unknown) =>
    app.as(who.session, ws.host).call(path, input) as Promise<{ status: number; data: Refusal }>;
  const ok = async <T>(who: Member, path: string, input?: unknown): Promise<T> => {
    const { status, data } = await call(who, path, input);
    expect(status, `${path} ${JSON.stringify(data)}`).toBe(200);
    return data as T;
  };
  /** The code and the issues of a refusal. */
  const refusal = async (who: Member, path: string, input: unknown) => {
    const { data } = await call(who, path, input);
    return { code: data?.code, issues: data?.data?.issues };
  };
  const create = (type: string, values: Record<string, unknown>, who = finance) =>
    ok<Row>(who, 'records.create', {
      typeId: typeId(type),
      values: Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldId(type, k), v])),
    });
  const get = async (type: string, id: string, who = finance) =>
    (await ok<Row | null>(who, 'records.get', { typeId: type, id })) as Row;

  /** A new legal entity with the pack of its country applied, as the admin does it. */
  async function books(country: 'SE' | 'US' = 'SE', startMonth = 1) {
    const currency = country === 'SE' ? 'SEK' : 'USD';
    const { id: entity, version } = await ok<{ id: string; version: number }>(
      admin,
      'money.entities.create',
      {
        ...{ code: `F${newId().slice(-6).toUpperCase()}`, name: `Flow ${country}`, country },
        ...{ baseCurrency: currency, fiscalYearStartMonth: startMonth },
      },
    );
    await ok(admin, 'money.packs.apply', { legalEntityId: entity });
    const { accounts } = await ok<{ accounts: Record<string, string | null> }>(
      finance,
      'ledger.settings.get',
      { legalEntityId: entity },
    );
    const [bank, sales] = [String(accounts.bank), String(accounts.sales_goods)];
    /** `amount` from the bank to the sales, both lines with `more`. */
    const lines = (amount: number, more: Record<string, unknown> = {}, unit = currency) => [
      { account: bank, debit: { amount, currency: unit }, ...more },
      { account: sales, credit: { amount, currency: unit }, ...more },
    ];
    /** A draft of the finance role, line by line as the screen will save it. */
    async function draft(
      entry_date: string,
      own: Record<string, unknown>[] = lines(12_500),
      header: Record<string, unknown> = {},
    ): Promise<string> {
      const { id } = await create('ledger_entry', {
        ...{ legal_entity: entity, entry_date, description: 'A sale', ...header },
      });
      for (const [i, line] of own.entries()) {
        await create('ledger_line', { entry: id, position: i + 1, ...line });
      }
      return id;
    }
    /** A draft that is checked and posted; its id and its number. */
    async function enter(day: string, own = lines(12_500)) {
      const id = await draft(day, own);
      expect(await ok(finance, 'ledger.entries.check', { id })).toMatchObject({ issues: [] });
      const row = await ok<Row>(finance, 'ledger.entries.post', postInput(id));
      return { id, number: row.values[entryField('number')] };
    }
    return { entity, version, currency, bank, sales, lines, draft, enter };
  }
  const postInput = (id: string) => ({ id, expectedVersion: 1, commandId: newId() });
  const reverseInput = (id: string, date?: string) => ({
    ...{ id, commandId: newId() },
    ...(date === undefined ? {} : { date }),
  });
  /** What the check of a draft and its posting refuse: the same, and the entry stays a draft. */
  async function bothRefuse(id: string): Promise<unknown> {
    const { issues } = await ok<{ issues: unknown }>(finance, 'ledger.entries.check', { id });
    expect(await refusal(finance, 'ledger.entries.post', postInput(id))).toEqual({
      ...{ code: 'VALIDATION', issues },
    });
    expect((await get(ENTRY, id)).values[entryField('status')]).toBe('draft');
    return issues;
  }
  /** `ledgerSums` as a request of `who` would ask it. */
  async function sums(who: Member, q: SumsQuery) {
    const found = await recipientAccess(ws.db, ws.tenantId, who.userId, actor.requestId, null, {
      roles: createRoleCache({ ttlMs: 0 }),
    });
    if (!found) throw new Error(`${who.role} is no member`);
    const { schema, policy, store } = found.access;
    const answer = await ledgerSums(
      {
        ...{ db: ws.db, schema, policy, store, actor: { ...actor, userId: who.userId } },
        ...{ tenant: { id: ws.tenantId, name: 'Flow' }, limits: {} },
      },
      q,
    );
    return {
      engine: answer.engine,
      rows: Object.fromEntries(
        answer.rows.map(({ accountId, debit, credit }) => [accountId, [debit, credit]]),
      ),
    };
  }
  /** The next calls meet a process that has kept nothing of the workspace. */
  const restart = () => {
    app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  };
  return {
    ...{ ws, admin, finance, reader: ws.members.limited, call, ok, refusal, create, get },
    ...{ books, bothRefuse, postInput, reverseInput, sums, restart },
    /** Uploads a text file through the object store, as the product does. */
    async upload(name: string, text: string): Promise<string> {
      const bytes = bytesOf(text);
      const { fileId, upload } = await ok<{
        fileId: string;
        upload: { url: string; method: string; headers: Record<string, string> };
      }>(finance, 'files.uploadStart', {
        ...{ name, size: bytes.byteLength, contentType: 'text/plain', sha256: sha256Hex(bytes) },
      });
      const { method, headers } = upload;
      const url = new URL(upload.url, `https://${ws.host}`);
      const put = await app.fetch(new Request(url, { method, headers, body: bytes as BodyInit }));
      expect(put.status).toBe(200);
      await ok(finance, 'files.uploadComplete', { fileId });
      return fileId;
    },
  };
}
type Company = Awaited<ReturnType<typeof company>>;

let c: Company;
beforeAll(async () => {
  c = await company();
}, 180_000);
afterAll(() => {
  vi.unstubAllEnvs();
});

describe('one workspace with a Swedish and a US company', () => {
  it('flow 1: packs, settings and a role; drafts are checked, posted and numbered by company and fiscal year', async () => {
    const { admin, finance, ok } = c;
    const [se, us] = [await c.books('SE'), await c.books('US', 7)];
    interface Settings {
      chart: string;
      accounts: Record<string, string | null>;
      version: number;
    }
    const settings = (b: typeof se) =>
      ok<Settings>(finance, 'ledger.settings.get', { legalEntityId: b.entity });
    const before = { se: await settings(se), us: await settings(us) };
    expect(before.se.chart).not.toBe(before.us.chart);
    // The admin points a role at another account of the company's own chart.
    const cash = before.se.accounts.cash === se.bank ? null : se.bank;
    await ok(admin, 'ledger.settings.set', {
      ...{ legalEntityId: se.entity, expectedVersion: before.se.version },
      patch: { accounts: { cash } },
    });
    expect((await settings(se)).accounts).toEqual({ ...before.se.accounts, cash });
    expect(await settings(us)).toEqual(before.us);

    const first = await se.enter('2024-03-15');
    const numbers: unknown[] = [first.number];
    for (const day of ['2024-12-31', '2025-01-01', '2024-06-30']) {
      numbers.push((await se.enter(day)).number);
    }
    expect(numbers).toEqual([
      ...['JE-2024-000001', 'JE-2024-000002', 'JE-2025-000001', 'JE-2024-000003'],
    ]);
    // The year of the US company starts in July and is named by the year it ends in.
    const ofUs: unknown[] = [];
    for (const day of ['2024-06-30', '2024-07-01', '2025-06-30', '2025-07-01']) {
      ofUs.push((await us.enter(day)).number);
    }
    expect(ofUs).toEqual([
      ...['JE-2024-000001', 'JE-2025-000001', 'JE-2025-000002', 'JE-2026-000001'],
    ]);
    // A reversal is an entry of its own day.
    const undo = async (id: string, date?: string) =>
      (await ok<{ number: string }>(finance, 'ledger.entries.reverse', c.reverseInput(id, date)))
        .number;
    expect(await undo(first.id, '2025-02-01')).toBe('JE-2025-000002');
    expect(await undo((await us.enter('2025-07-02')).id)).toBe('JE-2026-000003');

    // One workspace, two charts: an account of the other company is refused by check and posting.
    const mixed = await se.draft('2024-03-15', [
      { account: se.bank, debit: { amount: 100, currency: 'SEK' } },
      { account: us.sales, credit: { amount: 100, currency: 'SEK' } },
    ]);
    expect(await c.bothRefuse(mixed)).toEqual(issue('lines.1.account', 'account_other_pack'));
    expect(await verifyBalances(c.ws.db)).toEqual([]);
  }, 120_000);

  it('a company that keeps no books yet: the check of its entry and the posting say why, at the same place', async () => {
    const { admin, finance, ok, refusal } = c;
    const { lines } = await c.books();
    const reasons: [string | null, string][] = [
      [null, 'entity_country_missing'],
      ['FR', 'no_country_pack'],
      ['SE', 'pack_not_applied'],
    ];
    for (const [country, code] of reasons) {
      const { id: legal_entity } = await ok<{ id: string }>(admin, 'money.entities.create', {
        ...{ code: `N${newId().slice(-6).toUpperCase()}`, name: 'No books', baseCurrency: 'SEK' },
        ...(country === null ? {} : { country }),
      });
      const { id } = await c.create('ledger_entry', {
        ...{ legal_entity, entry_date: '2024-03-15', description: 'Too early' },
      });
      for (const line of lines(100)) await c.create('ledger_line', { entry: id, ...line });
      expect(await c.bothRefuse(id)).toEqual(issue('legal_entity', code));
    }
    // A pack applied by a release that had no chart yet, or before the ledger was in the workspace.
    const old = await c.books();
    const { id: booked } = await old.enter('2024-03-15');
    await inTenant(
      c.ws,
      `update tenant.country_pack_entities set parts = parts - 'chart'
        where legal_entity_id = $1::uuid`,
      [old.entity],
    );
    expect(await c.bothRefuse(await old.draft('2024-03-15'))).toEqual(
      issue('legal_entity', 'pack_not_applied'),
    );
    // The reversal of an entry posted before that says the same.
    expect(await refusal(finance, 'ledger.entries.reverse', c.reverseInput(booked))).toEqual({
      ...{ code: 'VALIDATION', issues: issue('legal_entity', 'pack_not_applied') },
    });
    expect((await c.get(ENTRY, booked)).values[entryField('status')]).toBe('posted');
  });

  it('flow 2: a locked month and a closed year refuse postings and reversals until they are reopened', async () => {
    const { admin, finance, ok, refusal } = c;
    const [se, other] = [await c.books(), await c.books()];
    const day = '2024-03-15';
    const posted = [await se.enter(day), await se.enter(day), await se.enter('2024-04-10')];
    const [march, second, april] = posted.map(({ id }) => id) as [string, string, string];
    const waiting = await se.draft(day);
    const lock = (area: string, through: string) =>
      ok<{ version: number }>(admin, 'finance.periods.lock', {
        ...{ legalEntityId: se.entity, area, through },
      });
    const closed = (path: string) => ({ code: 'VALIDATION', issues: issue(path, 'period_locked') });
    const posting = (id: string) => refusal(finance, 'ledger.entries.post', c.postInput(id));
    const reversing = (id: string, date?: string) =>
      refusal(finance, 'ledger.entries.reverse', c.reverseInput(id, date));

    // Only the admin closes a month.
    expect(
      await refusal(finance, 'finance.periods.lock', {
        ...{ legalEntityId: se.entity, area: 'ledger', through: '2024-03-31' },
      }),
    ).toMatchObject({ code: 'FORBIDDEN' });
    const month = await lock('ledger', '2024-03-31');
    expect(await posting(waiting)).toEqual(closed('entry_date'));
    // The day of the original, when none is chosen, and one that is chosen.
    expect(await reversing(march)).toEqual(closed('date'));
    expect(await reversing(april, '2024-03-31')).toEqual(closed('date'));
    // The next month is open, for a new entry and for the reversal of one of the closed month; and
    // so is every month of the other company.
    await se.enter('2024-04-01');
    await ok(finance, 'ledger.entries.reverse', c.reverseInput(march, '2024-04-01'));
    await other.enter(day);

    const year = await lock('all', '2024-12-31');
    const autumn = await se.draft('2024-10-01');
    expect(await posting(autumn)).toEqual(closed('entry_date'));
    expect(await reversing(april)).toEqual(closed('date'));
    expect((await se.enter('2025-01-01')).number).toBe('JE-2025-000001');

    // The year is reopened to the end of the summer, the month of the ledger is still closed.
    await ok(admin, 'finance.periods.reopen', {
      ...{ legalEntityId: se.entity, area: 'all', through: '2024-08-31' },
      ...{ expectedVersion: year.version, reason: 'A late invoice' },
    });
    await ok(finance, 'ledger.entries.post', c.postInput(autumn));
    expect(await posting(waiting)).toEqual(closed('entry_date'));
    for (const [area, version] of [
      ['all', year.version + 1],
      ['ledger', month.version],
    ] as const) {
      await ok(admin, 'finance.periods.reopen', {
        ...{ legalEntityId: se.entity, area, through: '2024-01-31' },
        ...{ expectedVersion: version, reason: 'The month again' },
      });
    }
    const row = await ok<Row>(finance, 'ledger.entries.post', c.postInput(waiting));
    await ok(finance, 'ledger.entries.reverse', c.reverseInput(second));
    // What was refused took no number: six were posted in 2024 before this one.
    expect(row.values[entryField('number')]).toBe('JE-2024-000007');
    expect(await verifyBalances(c.ws.db, se.entity)).toEqual([]);
  }, 120_000);

  it('flow 3: the figures are the sums of the entries, for the admin and for a role that reads some lines', async () => {
    const { admin, finance, reader, ok, sums } = c;
    const [se, us] = [await c.books(), await c.books('US')];
    await se.enter('2024-02-29', se.lines(100));
    await se.enter('2024-03-01', se.lines(2_000, { description: 'Own' }));
    const { id } = await se.enter('2024-03-31', se.lines(30_000));
    const wrong = await se.enter('2024-04-01', se.lines(400_000, { description: 'Own' }));
    await ok(finance, 'ledger.entries.reverse', c.reverseInput(wrong.id, '2024-04-02'));
    await se.draft('2024-03-20', se.lines(7_777_777, { description: 'Own' }));
    await us.enter('2024-03-15', us.lines(9_999_999, { description: 'Own' }));

    /** The posted lines `who` lists, added up here. */
    const listed = async (who: Member, from: string, to: string) => {
      const { rows } = await ok<{ rows: Row[] }>(who, 'records.list', {
        ...{ typeId: LINE, limit: 200 },
        filter: {
          v: 1,
          root: {
            op: 'and',
            args: [
              { op: 'eq', left: { field: lineField('legal_entity') }, right: { value: se.entity } },
              { op: 'eq', left: { field: lineField('posted') }, right: { value: true } },
              { op: 'gte', left: { field: lineField('entry_date') }, right: { value: from } },
              { op: 'lte', left: { field: lineField('entry_date') }, right: { value: to } },
            ],
          },
        },
      });
      const out: Record<string, [number, number]> = {};
      for (const { values } of rows) {
        const account = String(values[lineField('account')]);
        out[account] ??= [0, 0];
        for (const [i, side] of ['debit', 'credit'].entries()) {
          const value = values[lineField(side)] as { amount: number } | undefined;
          (out[account] as number[])[i] = (out[account]?.[i] ?? 0) + (value?.amount ?? 0);
        }
      }
      return out;
    };
    const at = (from: string | null, to: string) => ({ legalEntityId: se.entity, from, to });
    const both = (debit: number, credit: number) => ({
      ...{ [se.bank]: [debit, credit], [se.sales]: [credit, debit] },
    });
    const ranges: [string, string, object, object][] = [
      ['2024-03-01', '2024-03-31', both(32_000, 0), both(2_000, 0)],
      // The reversal has a text of its own on no line: its lines keep the text of the original's.
      ['2024-02-15', '2024-04-02', both(432_100, 400_000), both(402_000, 400_000)],
      ['2024-02-01', '2024-02-29', both(100, 0), {}],
    ];
    for (const [from, to, full, own] of ranges) {
      expect(await sums(admin, at(from, to))).toEqual({ engine: 'balances', rows: full });
      expect(await listed(admin, from, to)).toEqual(full);
      expect(await sums(reader, at(from, to))).toEqual({ engine: 'records', rows: own });
      expect(await listed(reader, from, to)).toEqual(own);
    }
    expect(await sums(admin, at(null, '2024-12-31'))).toEqual({
      ...{ engine: 'balances', rows: both(432_100, 400_000) },
    });
    // The sums of an entry before its posting and after it are the ones of its lines.
    expect(await ok(finance, 'ledger.entries.check', { id })).toMatchObject({
      ...{ debit: 30_000, credit: 30_000, difference: 0, currency: 'SEK' },
    });
    expect(await verifyBalances(c.ws.db, se.entity)).toEqual([]);
  }, 120_000);

  it('flow 4: the ledger types behave as any type: list, filter, totals, history, a file, an export, search', async () => {
    const { admin, finance, ok, refusal } = c;
    const se = await c.books();
    const word = `kvitto${newId().slice(-8)}`;
    const id = await se.draft('2024-05-02', se.lines(4_200), { description: `Rent ${word}` });

    // A file on the draft; the posted entry keeps it and takes no other.
    useLocalStore();
    try {
      const fileId = await c.upload('receipt.txt', 'the receipt');
      await inTenant(c.ws, `update tenant.file_objects set status = 'clean' where id = $1::uuid`, [
        fileId,
      ]);
      const withFile = await ok<Row>(finance, 'records.update', {
        ...{ typeId: ENTRY, id, expectedVersion: 1 },
        values: { [entryField('attachments')]: [fileId] },
      });
      expect(withFile.version).toBe(2);
      await ok(finance, 'ledger.entries.post', { ...c.postInput(id), expectedVersion: 2 });
      const held = { typeId: ENTRY, recordId: id, fieldId: entryField('attachments') };
      expect(await ok(admin, 'files.info', held)).toMatchObject({
        files: [{ id: fileId, name: 'receipt.txt', status: 'clean' }],
      });
      expect(await ok(admin, 'files.download', { ...held, fileId })).toMatchObject({
        url: expect.any(String),
      });
      const change = { typeId: ENTRY, id, expectedVersion: 3, values: { [held.fieldId]: [] } };
      // The roles of the template change drafts alone.
      for (const who of [admin, finance]) {
        expect((await refusal(who, 'records.update', change)).code, who.role).toBe('FORBIDDEN');
      }
      expect((await c.get(ENTRY, id)).values[held.fieldId]).toEqual([fileId]);
    } finally {
      vi.unstubAllEnvs();
    }

    // List, filter and totals.
    const is = (field: string, value: unknown) => ({
      ...{ op: 'eq', left: { field }, right: { value } },
    });
    const ofEntity = is(entryField('legal_entity'), se.entity);
    const inApril = await se.enter('2024-04-02', se.lines(800));
    const { rows } = await ok<{ rows: Row[] }>(finance, 'records.list', {
      ...{ typeId: ENTRY, filter: { v: 1, root: ofEntity } },
      sort: [{ field: entryField('entry_date'), dir: 'asc' }],
    });
    expect(rows.map((row) => row.id)).toEqual([inApril.id, id]);
    const total = await ok<{ groups: { key: unknown; values: unknown[] }[] }>(
      finance,
      'records.totals',
      {
        ...{ typeId: ENTRY, groupBy: { field: entryField('status') }, fresh: true },
        filter: { v: 1, root: ofEntity },
        measures: [{ fn: 'count' }, { fn: 'sum', field: entryField('total') }],
      },
    );
    expect(total.groups).toEqual([
      { key: 'posted', values: [2, [{ amount: 5_000, currency: 'SEK' }]] },
    ]);

    // The history holds the draft, the file and what the posting wrote.
    interface Change {
      version: number;
      changes: Record<string, unknown>;
    }
    const { entries } = await ok<{ entries: Change[] }>(finance, 'records.history', {
      ...{ typeId: ENTRY, id },
    });
    expect(entries.map((e) => e.version)).toEqual([3, 2, 1]);
    expect(Object.keys(entries[0]?.changes ?? {})).toEqual(
      expect.arrayContaining(['status', 'number', 'total', 'posted_at'].map(entryField)),
    );

    // The accounts as a file, with the dots of the report lines, and back.
    const { csv, truncated } = await ok<{ csv: string; truncated: boolean }>(
      finance,
      'records.exportCsv',
      {
        typeId: ACCOUNT,
        filter: {
          v: 1,
          root: {
            op: 'and',
            args: [is(accountField('pack'), 'se'), is(accountField('number'), '1930')],
          },
        },
      },
    );
    expect(truncated).toBe(false);
    const [header, line, ...rest] = csv.trim().split(/\r?\n/);
    expect(rest).toEqual([]);
    const cells = Object.fromEntries(
      (header ?? '').split(',').map((key, i) => [key, line?.split(',')[i]]),
    );
    const bank = await c.get(ACCOUNT, se.bank);
    expect(cells).toMatchObject({ id: se.bank, number: '1930', kind: 'asset', pack: 'se' });
    expect(cells.report_line).toBe(bank.values[accountField('report_line')]);
    expect(cells.report_line).toContain('.');
    const again = `id,number,report_line\n${se.bank},1930,${cells.report_line}\n`;
    expect(
      await ok(admin, 'records.importCsv', {
        ...{ typeId: ACCOUNT, mode: 'upsert', dryRun: true, csv: again },
      }),
    ).toMatchObject({ rows: 1, failed: 0, errors: [] });

    // Search finds the entry by a word of a person and by the number the posting gave it, and an
    // account the pack brought; a role without the ledger finds none of it.
    const found = async (who: Member, query: string, type: string) =>
      (await ok<{ rows: Row[] }>(who, 'records.search', { query, typeIds: [type] })).rows.map(
        (row) => row.id,
      );
    expect(await found(finance, word, ENTRY)).toEqual([id]);
    const number = String((await c.get(ENTRY, id)).values[entryField('number')]);
    expect(await found(finance, number, ENTRY)).toContain(id);
    expect(await found(finance, '1930', ACCOUNT)).toContain(se.bank);
    expect(await found(c.ws.members.sales, word, ENTRY)).toEqual([]);

    // What is posted is closed to every generic write.
    const posted = await c.get(ENTRY, id);
    const removal = { typeId: ENTRY, id, expectedVersion: posted.version };
    for (const who of [admin, finance]) {
      expect((await refusal(who, 'records.remove', removal)).code, who.role).toBe('FORBIDDEN');
    }
    expect(await c.get(ENTRY, id)).toEqual(posted);
  }, 120_000);
});

describe('a restore of the workspace', () => {
  const kit = restoreKit('ledger-flow');
  afterAll(async () => {
    await kit.cleanUp();
    expect(await kit.leftovers()).toEqual([]);
  }, 120_000);

  it('flow 5: a restore keeps the books when nothing was posted since, and is refused when something was', async () => {
    const own = await company();
    const { finance, ok, ws } = own;
    const { tenantId } = ws;
    await backdateTenant(tenantId);
    const se = await own.books();
    await se.enter('2024-03-15');
    const staff = await restoreStaffOwner();
    const takenAt = new Date(Date.now() - 180_000);
    const at = new Date(takenAt.getTime() + 30_000).toISOString();
    await kit.capture(takenAt);

    let ahead = 0;
    const toEnd = async (runId: string): Promise<RestoreRun> => {
      for (let i = 0; i < 20; i++) {
        ahead += 61_000;
        const offset = ahead;
        const options: AdvanceOptions = {
          ...{ leaseOwner: newId(), source: kit.source, objectStore: null, budgetMs: 20_000 },
          now: () => new Date(Date.now() + offset),
        };
        if ((await advanceRun(runId, options)).done) break;
      }
      return (await loadRestoreRun(runId)) as RestoreRun;
    };
    const ask = async (input: Parameters<typeof requestRun>[0]) =>
      toEnd((await requestRun(input, staff.actor(), { source: kit.source })).runId);
    const preview = () => ask({ tenantId, at, reason: 'flow 5' });
    /** The rows of the journal and of its balances, whole. */
    const journal = () =>
      Promise.all(
        ['rt_ledger_entry', 'rt_ledger_line', 'ledger_balances'].map((table) =>
          inTenant(ws, `select to_jsonb(t) as row from tenant.${table} t order by t::text`),
        ),
      );

    // Only an account was renamed since: the restore takes that back and leaves the journal alone.
    const before = await journal();
    const bank = await own.get(ACCOUNT, se.bank);
    const name = accountField('name');
    await ok(finance, 'records.update', {
      ...{ typeId: ACCOUNT, id: se.bank, expectedVersion: bank.version },
      values: { [name]: 'Renamed' },
    });
    const dry = await preview();
    expect([dry.state, dry.errorCode]).toEqual(['done', null]);
    const confirmSubdomain = String(ws.host.split('.')[0]);
    const run = await ask({
      ...{ previewRunId: dry.id, confirmSubdomain, confirmAccessChanges: true },
    });
    expect([run.state, run.errorCode]).toEqual(['done', null]);
    // Everyone is signed out by a restore.
    own.restart();
    finance.session = await signInAs(finance.email, ws.host);
    expect((await own.get(ACCOUNT, se.bank)).values[name]).toBe(bank.values[name]);
    expect(await journal()).toEqual(before);
    expect(await verifyBalances(ws.db)).toEqual([]);

    // The books go on, with the next number. From now on no restore may go behind that posting.
    const later = await se.enter('2024-03-16');
    expect(later.number).toBe('JE-2024-000002');
    const since = await journal();
    const refused = await preview();
    expect([refused.state, refused.errorCode]).toEqual([
      ...['failed', 'changed_since:rt_ledger_entry'],
    ]);
    expect(refused.report.refusals).toEqual([
      ...['changed_since:rt_ledger_entry', 'changed_since:rt_ledger_line'],
    ]);
    expect(await journal()).toEqual(since);
    expect(await verifyBalances(ws.db)).toEqual([]);
  }, 300_000);
});

describe('a workspace that did not pay', () => {
  const overdue = (tenantId: string, days: number | null) =>
    withConn('migrator', 'platform', (conn) =>
      conn.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, now() - make_interval(days => $2::int), now())
         on conflict (tenant_id) do update
           set past_due_since = excluded.past_due_since, updated_at = now()`,
        [tenantId, days],
      ),
    );

  it('flow 6: in the restricted stage it reads its books and posts nothing; paid, it goes on', async () => {
    const { admin, finance, ok, refusal, sums, ws } = c;
    const se = await c.books();
    const { id: posted } = await se.enter('2024-03-15');
    const draft = await se.draft('2024-03-16');
    const q = { legalEntityId: se.entity, from: '2024-01-01', to: '2024-12-31' };
    const figures = await sums(finance, q);
    await overdue(ws.tenantId, 15);
    c.restart();
    try {
      expect((await c.get(ENTRY, posted)).values[entryField('status')]).toBe('posted');
      expect(await ok(finance, 'ledger.entries.check', { id: draft })).toMatchObject({
        issues: [],
      });
      await ok(finance, 'ledger.settings.get', { legalEntityId: se.entity });
      await ok(finance, 'finance.periods.list', { legalEntityId: se.entity });
      await ok(finance, 'records.exportCsv', { typeId: ENTRY });
      expect(await sums(finance, q)).toEqual(figures);
      const changes: [Member, string, unknown][] = [
        [finance, 'ledger.entries.post', c.postInput(draft)],
        [finance, 'ledger.entries.reverse', c.reverseInput(posted)],
        [
          finance,
          'records.create',
          { typeId: ENTRY, values: { [entryField('legal_entity')]: se.entity } },
        ],
        [admin, 'ledger.settings.set', { legalEntityId: se.entity, patch: { autoPost: false } }],
        [
          admin,
          'finance.periods.lock',
          { legalEntityId: se.entity, area: 'ledger', through: '2024-03-31' },
        ],
      ];
      for (const [who, path, input] of changes) {
        expect(await refusal(who, path, input), path).toMatchObject({ code: 'TENANT_READ_ONLY' });
      }
    } finally {
      await overdue(ws.tenantId, null);
      c.restart();
    }
    expect((await c.get(ENTRY, draft)).version).toBe(1);
    expect((await c.get(ENTRY, posted)).version).toBe(2);
    const row = await ok<Row>(finance, 'ledger.entries.post', c.postInput(draft));
    expect(row.values[entryField('number')]).toBe('JE-2024-000002');
  }, 120_000);
});

describe('an entry is in the base currency of its company, whichever way it is posted', () => {
  const tenants: TestTenant[] = [];
  let w: LedgerWorld;
  beforeAll(async () => {
    w = await ledgerWorld(tenants);
  }, 120_000);
  afterAll(async () => {
    for (const { tenantId } of tenants.splice(0)) await purgeTenant(tenantId);
  }, 120_000);

  it('by a person: another currency, and a base currency changed since the draft, are refused by check and posting', async () => {
    const { admin, finance, ok, refusal } = c;
    const se = await c.books();
    const mismatch = [
      ...issue('lines.0.debit', 'currency_mismatch'),
      ...issue('lines.1.credit', 'currency_mismatch'),
    ];
    expect(await c.bothRefuse(await se.draft('2024-03-15', se.lines(100, {}, 'USD')))).toEqual(
      mismatch,
    );
    // Before the first posting the base currency may change; the amounts of the draft do not.
    const waiting = await se.draft('2024-03-15');
    const { version } = await ok<{ version: number }>(admin, 'money.entities.update', {
      ...{ id: se.entity, expectedVersion: se.version, patch: { baseCurrency: 'EUR' } },
    });
    expect(await c.bothRefuse(waiting)).toEqual(mismatch);
    const { id } = await se.enter('2024-03-15', se.lines(100, {}, 'EUR'));
    // After it the currency stands, so the reversal is in it too.
    const change = { id: se.entity, expectedVersion: version, patch: { baseCurrency: 'SEK' } };
    expect(await refusal(admin, 'money.entities.update', change)).toEqual({
      ...{ code: 'VALIDATION', issues: issue('baseCurrency', 'locked') },
    });
    const undone = await ok<{ id: string }>(finance, 'ledger.entries.reverse', c.reverseInput(id));
    for (const entry of [id, undone.id]) {
      expect((await c.get(ENTRY, entry)).values).toMatchObject({
        ...{ [entryField('currency')]: 'EUR' },
        [entryField('total')]: { amount: 100, currency: 'EUR' },
      });
    }
  }, 120_000);

  it('by the system: posted and reversed in the base currency, refused when it changes on the way', async () => {
    const us = await openBooks(w, { country: 'US', currency: 'USD' });
    const { type, f } = requireLedgerTypes(w.ctx.schema).entry;
    const side = (number: string, debit: number, credit: number) => ({
      ...{ accountId: us.account(number), debit, credit },
    });
    const input = (id: string) => ({
      ...{ legalEntityId: us.entity, date: '2024-03-15', kind: 'payment', description: 'Paid' },
      source: { key: 'payment', id, ref: 'PAY-1' },
      lines: [side('1010', 700, 0), side('1100', 0, 700)],
    });
    const setCurrency = async (baseCurrency: string) => {
      const [row] = await sql<{ version: number }>(
        w,
        'select version from tenant.legal_entities where id = $1::uuid',
        [us.entity],
      );
      await updateEntity(w.ctx, {
        ...{ id: us.entity, expectedVersion: row?.version ?? 0, patch: { baseCurrency } },
      });
    };
    // The currency changes after the entity was read and before the entry holds it.
    let changed = false;
    const refusal = issuesOf(
      systemChange(w, (own) => {
        const tx = new Proxy(own.tx, {
          get: (target, key) => {
            const value: unknown = Reflect.get(target, key, target);
            if (key !== 'query') {
              return typeof value === 'function' ? value.bind(target) : value;
            }
            return async (text: string, params?: unknown[]) => {
              if (!changed && /^\s*insert into \S*\brt_ledger_entry\b/.test(text)) {
                changed = true;
                await setCurrency('EUR');
              }
              return target.query(text, params);
            };
          },
        });
        return createSystemEntry({ ...own, tx }, input(newId()));
      }),
    );
    expect(await refusal).toEqual([
      ...issue('lines.0.debit', 'currency_mismatch'),
      ...issue('lines.1.credit', 'currency_mismatch'),
    ]);
    expect(changed).toBe(true);
    await setCurrency('USD');

    const source = newId();
    const made = await systemChange(w, (own) => createSystemEntry(own, input(source)));
    const undone = await systemChange(w, (own) =>
      reverseSystemEntry(own, made.id, {
        ...{ kind: 'payment_void', date: '2024-03-16' },
        source: { key: 'payment', id: source, ref: 'PAY-1' },
      }),
    );
    for (const { id } of [made, undone]) {
      const row = await w.ctx.store.get(type.id, id);
      expect(row && keyed({ type, f } as never, row)).toMatchObject({
        ...{ currency: 'USD', total: { amount: 700, currency: 'USD' } },
      });
    }
    const [{ units } = { units: '' }] = await sql<{ units: string }>(
      w,
      `select string_agg(distinct concat_ws('/', debit_currency, credit_currency,
                balance_currency), ' ') as units
         from tenant.rt_ledger_line where legal_entity_id = $1::uuid`,
      [us.entity],
    );
    expect(units).toBe('USD/USD');
    expect(await verifyBalances(w.db)).toEqual([]);
  }, 120_000);
});
