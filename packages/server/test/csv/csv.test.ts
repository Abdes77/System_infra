// CSV import and export (step S095): the file format, the permissions of every role (the store
// enforces them: the procedures add none), the neutralised formula, the dry run and the audit.

import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { testRecordTable } from '@erp/records/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { IMPORT_MAX_ROWS, neutralise, parseCsv, restore } from '../../src/procedures/csv.ts';
import { testApp } from '../../src/testing.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  PROBABILITY,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { seedPlan } from '../request-path/support.ts';

interface Row {
  id: string;
  ownerId: string | null;
  version: number;
  values: Record<string, unknown>;
}
interface Report {
  dryRun: boolean;
  rows: number;
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
}
interface Failure {
  code: string;
  status: number;
  data?: { issues?: { path: string; code: string }[] };
}

let ws: Workspace;
let plain: Workspace;
const app = testApp();
const as = (m: Member, w: Workspace = ws) => app.as(m.session, w.host);

/** Turns the feature on for a tenant before its first call (the tenant state is cached). */
async function grant(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'records.csv',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"records.csv": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"records.csv": true}'::jsonb`,
      [tenantId],
    );
  });
}

beforeAll(async () => {
  ws = await crmWorkspace();
  await grant(ws.tenantId);
  plain = await crmWorkspace(await seedPlan(['core', 'builder']));
});

const create = async (m: Member, values: Record<string, unknown>): Promise<Row> => {
  const res = await answer<Row>(as(m).call('records.create', { typeId: DEAL, values }));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const exportCsv = async (m: Member, extra: Record<string, unknown> = {}) => {
  const res = await answer<{ csv: string; rows: number; truncated: boolean }>(
    as(m).call('records.exportCsv', { typeId: DEAL, ...extra }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return { ...res.data, table: parseCsv(res.data.csv) };
};
const importCsv = (m: Member, csv: string, mode: 'create' | 'upsert', dryRun: boolean) =>
  answer<Report & Failure>(as(m).call('records.importCsv', { typeId: DEAL, mode, dryRun, csv }));
const imported = async (m: Member, csv: string, mode: 'create' | 'upsert', dryRun = false) => {
  const res = await importCsv(m, csv, mode, dryRun);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};

/** Reads the tenant's tables as the migrator would: the count of deals and audit rows by action. */
async function counts(): Promise<{ deals: number; audit: Record<string, number> }> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const deals = await c.query(
      `select count(*)::int as n from ${testRecordTable()} where type_id = $1::uuid`,
      [DEAL],
    );
    const audit = await c.query(
      `select action, count(*)::int as n from tenant.audit_log
        where action like 'record.%' group by action`,
    );
    await c.query('rollback');
    return {
      deals: Number(deals[0]?.n),
      audit: Object.fromEntries(audit.map((r) => [String(r.action), Number(r.n)])),
    };
  });
}
async function auditedIds(action: string): Promise<string[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(
      `select object_id::text as id from tenant.audit_log where action = $1`,
      [action],
    );
    await c.query('rollback');
    return rows.map((r) => String(r.id));
  });
}

describe('the file format', () => {
  it('reads quoted cells, doubled quotes, line breaks inside quotes and a byte order mark', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\n"two\nlines",\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['two\nlines', ''],
    ]);
    expect(parseCsv('')).toEqual([]);
  });
  it('puts a quote in front of a formula start and takes it away again', () => {
    for (const text of ['=1+1', '+49 1', '-3', '@SUM(A1)', '\tx']) {
      expect(neutralise(text)).toBe(`'${text}`);
      expect(restore(neutralise(text))).toBe(text);
    }
    expect(neutralise('plain')).toBe('plain');
    expect(restore("'plain")).toBe("'plain");
  });
});

describe('records.exportCsv', () => {
  it('writes the visible fields by short key, money as amount and currency', async () => {
    const row = await create(ws.members.admin, {
      [NAME]: 'Export me',
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 1050, currency: 'EUR' },
      [PROBABILITY]: -2,
    });
    const out = await exportCsv(ws.members.admin);
    const header = out.table[0] ?? [];
    expect(header.slice(0, 7)).toEqual([
      'id',
      'name',
      'company',
      'contact',
      'amount',
      'amount_currency',
      'stage',
    ]);
    const cells = out.table.find((r) => r[0] === row.id) ?? [];
    expect(cells[header.indexOf('name')]).toBe('Export me');
    expect(cells[header.indexOf('amount')]).toBe('1050');
    expect(cells[header.indexOf('amount_currency')]).toBe('EUR');
    // A number is not text: a negative one gets no quote.
    expect(cells[header.indexOf('probability')]).toBe('-2');
    expect(out.csv.endsWith('\r\n')).toBe(true);
    expect(out.truncated).toBe(false);
  });

  it('filters, sorts and pages through the store', async () => {
    for (let i = 0; i < 3; i += 1) {
      await create(ws.members.admin, { [NAME]: `Paged ${i}`, [STAGE]: 'won' });
    }
    const filter = {
      v: 1,
      root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } },
    };
    const out = await exportCsv(ws.members.admin, {
      filter,
      sort: [{ field: NAME, dir: 'desc' }],
    });
    const names = out.table.slice(1).map((r) => r[1]);
    expect(names.length).toBeGreaterThanOrEqual(3);
    expect(
      out.table.slice(1).every((r) => r[(out.table[0] ?? []).indexOf('stage')] === 'won'),
    ).toBe(true);
    expect(names).toEqual([...names].sort().reverse());
  });

  it('gives no hidden column and no hidden value to a role that may not see the amount', async () => {
    await create(ws.members.admin, {
      [NAME]: 'Priced',
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 987654, currency: 'EUR' },
    });
    const out = await exportCsv(ws.members.limited);
    const header = out.table[0] ?? [];
    expect(header).not.toContain('amount');
    expect(header).not.toContain('amount_currency');
    expect(header).toContain('name');
    expect(out.csv).not.toContain('987654');
    // The viewer's role hides the amount too, and that role may read nothing else more.
    const viewer = await exportCsv(ws.members.viewer);
    expect(viewer.table[0]).not.toContain('amount');
    expect(viewer.table[0]).not.toContain('amount_currency');
    expect(viewer.table[0]).toContain('name');
    expect(viewer.csv).not.toContain('987654');
  });

  it('neutralises a value that looks like a formula', async () => {
    await create(ws.members.admin, {
      [NAME]: '=HYPERLINK("http://x.test","click")',
      [STAGE]: 'lead',
    });
    const out = await exportCsv(ws.members.admin);
    const names = out.table.slice(1).map((r) => r[1]);
    expect(names).toContain('\'=HYPERLINK("http://x.test","click")');
    expect(names).not.toContain('=HYPERLINK("http://x.test","click")');
    for (const name of names) expect(name).not.toMatch(/^[=+\-@]/);
  });

  it('CSV: cells that look like formulas behind a blank are harmless and import as they were', async () => {
    const given = ['B \uff1d1+1', ...['\u200b=1+1', '\uff0b1', "\u200b'=1+1", "'\u200b=1+1"]];
    for (const name of given) await create(ws.members.admin, { [NAME]: name, [STAGE]: 'lead' });
    const { table } = await exportCsv(ws.members.admin);
    const names = table.slice(1).map((r) => r[1] as string);
    for (const name of names)
      expect(name).not.toMatch(/^[\s\u200b]*[=+\-@\uff1d\uff0b\uff0d\uff20]/);
    for (const name of given) expect(names.map(restore)).toContain(name);
    expect(names).toContain("\u200b'=1+1");
    expect(names).toContain("\u200b''=1+1");
  });

  it('is not found for an unknown type, and off without the feature', async () => {
    const unknown = await answer<Failure>(
      as(ws.members.admin).call('records.exportCsv', { typeId: newId() }),
    );
    expect(unknown.status).toBe(404);
    const off = await answer<Failure>(
      as(plain.members.admin, plain).call('records.exportCsv', { typeId: DEAL }),
    );
    expect(off.status).toBe(404);
    const offImport = await answer<Failure>(
      as(plain.members.admin, plain).call('records.importCsv', {
        typeId: DEAL,
        mode: 'create',
        dryRun: true,
        csv: 'name\r\n',
      }),
    );
    expect(offImport.status).toBe(404);
  });
});

describe('records.importCsv', () => {
  it('refuses the viewer, whole file, dry run or not', async () => {
    const before = await counts();
    for (const dryRun of [true, false]) {
      for (const mode of ['create', 'upsert'] as const) {
        const res = await importCsv(ws.members.viewer, 'name,stage\r\nNope,lead\r\n', mode, dryRun);
        expect(res.status).toBe(403);
        expect(res.data.code).toBe('FORBIDDEN');
      }
    }
    expect((await counts()).deals).toBe(before.deals);
  });

  it('creates rows in the order of the file, each with an audit entry', async () => {
    const ids = [newId(), newId(), newId()];
    const csv = [
      'id,name,stage,amount,amount_currency,probability,expected_close,description',
      `${ids[0]},Imported A,lead,2500,EUR,10,2031-05-04,"a, ""b""`,
      'line two"',
      `${ids[1]},Imported B,won,,,0.5,,`,
      `${ids[2]},=cmd|' /C calc'!A0,qualified,-100,USD,,,`,
    ].join('\r\n');
    const before = await counts();
    const report = await imported(ws.members.sales, csv, 'create');
    expect(report).toMatchObject({ dryRun: false, rows: 3, created: 3, updated: 0, failed: 0 });
    expect(report.errors).toEqual([]);
    const after = await counts();
    expect(after.deals).toBe(before.deals + 3);
    expect(after.audit['record.create']).toBe((before.audit['record.create'] ?? 0) + 3);
    const audited = await auditedIds('record.create');
    for (const id of ids) expect(audited).toContain(id);

    const got = await answer<Row>(
      as(ws.members.sales).call('records.get', { typeId: DEAL, id: ids[0] }),
    );
    expect(got.data.ownerId).toBe(ws.members.sales.userId);
    expect(got.data.values).toMatchObject({
      [NAME]: 'Imported A',
      [AMOUNT]: { amount: 2500, currency: 'EUR' },
      [PROBABILITY]: 10,
    });
    const neg = await answer<Row>(
      as(ws.members.sales).call('records.get', { typeId: DEAL, id: ids[2] }),
    );
    expect(neg.data.values[AMOUNT]).toEqual({ amount: -100, currency: 'USD' });
    expect(neg.data.values[NAME]).toBe("=cmd|' /C calc'!A0");
  });

  it('a dry run validates, reports and writes nothing', async () => {
    const before = await counts();
    const good = newId();
    const csv = [
      'id,name,stage,probability,amount,amount_currency',
      `${good},Dry good,lead,5,100,EUR`,
      `${newId()},,lead,5,,`,
      `${newId()},Dry bad stage,nowhere,,,`,
      `${newId()},Dry bad money,lead,,12.5,EUR`,
      `${newId()},Dry bad number,lead,x,,`,
    ].join('\r\n');
    const report = await imported(ws.members.admin, csv, 'create', true);
    expect(report).toMatchObject({ dryRun: true, rows: 5, created: 1, failed: 4 });
    expect(report.errors).toEqual(
      expect.arrayContaining([
        { row: 3, field: 'name', message: 'required' },
        { row: 4, field: 'stage', message: 'unknown_option' },
        { row: 5, field: 'amount', message: 'invalid_format' },
        { row: 6, field: 'probability', message: 'invalid_type' },
      ]),
    );
    const after = await counts();
    expect(after).toEqual(before);
    const gone = await answer<Row | null>(
      as(ws.members.admin).call('records.get', { typeId: DEAL, id: good }),
    );
    expect(gone.data).toBeNull();
  });

  it('a real run writes the good rows and reports the bad ones', async () => {
    const good = newId();
    const csv = ['name,stage', 'Mixed good,lead', 'Mixed bad,nowhere'].join('\r\n');
    const report = await imported(
      ws.members.admin,
      csv.replace('Mixed good', `Mixed good ${good}`),
      'create',
    );
    expect(report).toMatchObject({ rows: 2, created: 1, failed: 1 });
    expect(report.errors).toEqual([{ row: 3, field: 'stage', message: 'unknown_option' }]);
  });

  it('upserts: updates a record the user may update and creates the rest', async () => {
    const mine = await create(ws.members.sales, { [NAME]: 'Sales own', [STAGE]: 'lead' });
    const fresh = newId();
    const csv = `id,name,stage\r\n${mine.id},Sales own changed,won\r\n${fresh},Sales fresh,lead\r\n`;
    const report = await imported(ws.members.sales, csv, 'upsert');
    expect(report).toMatchObject({ rows: 2, created: 1, updated: 1, failed: 0 });
    const got = await answer<Row>(
      as(ws.members.sales).call('records.get', { typeId: DEAL, id: mine.id }),
    );
    expect(got.data.values[NAME]).toBe('Sales own changed');
    expect(got.data.version).toBe(2);
    expect(await auditedIds('record.update')).toContain(mine.id);
  });

  it("sales cannot update other owners' rows by import", async () => {
    const theirs = await create(ws.members.admin, { [NAME]: 'Admin owns', [STAGE]: 'lead' });
    const before = await counts();
    const csv = `id,name\r\n${theirs.id},Taken over\r\n`;
    const report = await imported(ws.members.sales, csv, 'upsert');
    expect(report).toMatchObject({ rows: 1, created: 0, updated: 0, failed: 1 });
    expect(report.errors).toEqual([{ row: 2, field: null, message: 'forbidden' }]);
    const got = await answer<Row>(
      as(ws.members.admin).call('records.get', { typeId: DEAL, id: theirs.id }),
    );
    expect(got.data.values[NAME]).toBe('Admin owns');
    expect(got.data.version).toBe(1);
    expect((await counts()).audit['record.update'] ?? 0).toBe(before.audit['record.update'] ?? 0);
    // Not a way around it either: the same id as a new record is taken.
    const again = await imported(
      ws.members.sales,
      `id,name,stage\r\n${theirs.id},Again,lead\r\n`,
      'create',
    );
    expect(again.failed).toBe(1);
  });

  it('the admin updates by id; an empty cell clears a value', async () => {
    const row = await create(ws.members.sales, {
      [NAME]: 'To clear',
      [STAGE]: 'lead',
      [PROBABILITY]: 40,
    });
    const report = await imported(
      ws.members.admin,
      `id,name,probability\r\n${row.id},,\r\n${row.id},To clear 2,\r\n`,
      'upsert',
    );
    // The first row misses the required name; the second clears the probability.
    expect(report).toMatchObject({ updated: 1, failed: 1 });
    expect(report.errors[0]).toMatchObject({ row: 2, field: 'name', message: 'required' });
    const got = await answer<Row>(
      as(ws.members.admin).call('records.get', { typeId: DEAL, id: row.id }),
    );
    expect(got.data.values[PROBABILITY]).toBeUndefined();
  });

  it('a column of a hidden field is as unknown as any other, and nothing is written', async () => {
    const before = await counts();
    const res = await imported(
      ws.members.limited,
      'name,stage,amount\r\nHidden try,lead,5\r\n',
      'create',
    );
    expect(res).toMatchObject({ created: 0, failed: 1 });
    expect(res.errors).toEqual([{ row: 1, field: 'amount', message: 'unknown_column' }]);
    expect(await counts()).toEqual(before);
    const dup = await imported(ws.members.admin, 'name,name\r\nx,y\r\n', 'create', true);
    expect(dup.errors).toEqual([{ row: 1, field: 'name', message: 'duplicate_column' }]);
  });

  it('an export read back by an upsert changes nothing but versions', async () => {
    await create(ws.members.admin, {
      [NAME]: '+49 round trip',
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 5, currency: 'EUR' },
    });
    const out = await exportCsv(ws.members.admin);
    const report = await imported(ws.members.admin, out.csv, 'upsert');
    expect(report).toMatchObject({ rows: out.rows, created: 0, updated: out.rows, failed: 0 });
    const again = await exportCsv(ws.members.admin);
    expect(again.table.map((r) => r.slice(0, 7))).toEqual(out.table.map((r) => r.slice(0, 7)));
    expect(again.table.some((r) => r[1] === "'+49 round trip")).toBe(true);
  });

  it('refuses a file of more than 5,000 rows or 5 MB, and reports at most 100 errors', async () => {
    const many = `name\r\n${'x\r\n'.repeat(IMPORT_MAX_ROWS + 1)}`;
    const rows = await importCsv(ws.members.admin, many, 'create', true);
    expect(rows.status).toBe(422);
    expect(rows.data.data?.issues).toEqual([{ path: 'csv', code: 'too_many_rows' }]);
    const big = `name\r\n${'x'.repeat(5 * 1024 * 1024 + 1)}\r\n`;
    const bytes = await importCsv(ws.members.admin, big, 'create', true);
    expect(bytes.status).toBe(422);
    expect(bytes.data.data?.issues).toEqual([{ path: 'csv', code: 'too_large' }]);
    const bad = `name,stage\r\n${'a,nowhere\r\n'.repeat(150)}`;
    const report = await imported(ws.members.admin, bad, 'create', true);
    expect(report.failed).toBe(150);
    expect(report.errors).toHaveLength(100);
  });

  it('a body between 2 MB and 5 MB reaches the handler', async () => {
    const csv = `name,stage\r\n${'y'.repeat(3 * 1024 * 1024)},lead\r\n`;
    const report = await importCsv(ws.members.admin, csv, 'create', true);
    expect(report.status).toBe(200);
    // The name is longer than 500 characters: the store's rule, reported as a row error.
    expect(report.data).toMatchObject({ rows: 1, failed: 1 });
    expect(report.data.errors[0]).toMatchObject({ row: 2, field: 'name', message: 'too_long' });
  });
});
