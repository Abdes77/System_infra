// CSV and `multiReference` and numbered columns (step T03S24; design part 03, 4.9). A
// `multiReference` cell is the record ids joined by `;`: the export writes them in the order of the
// value, the import reads them back (trimmed, empty parts dropped, an empty cell clears the field)
// and the store checks every id like any value. A field with `autoNumber` is given by the store:
// the import ignores what the file says for it, on the dry run and on the real run.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseCsv } from '../../src/procedures/csv.ts';
import { testApp } from '../../src/testing.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

const LINKS = newId();
const SECRET_LINKS = newId();
const TICKET = newId();
/** Reads, creates and updates every deal; `SECRET_LINKS` is hidden. */
const ROLE = newId();
const allow = { allow: true };
const field = (id: string, key: string, order: number, body: Record<string, unknown>) =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: DEAL, name: { en: key }, order, ...body },
  }) as ConfigObject;
const extra: ConfigObject[] = [
  field(LINKS, 'x_links', 200, { type: 'multiReference', targetTypeId: COMPANY }),
  field(SECRET_LINKS, 'x_secret_links', 201, { type: 'multiReference', targetTypeId: COMPANY }),
  field(TICKET, 'x_ticket', 202, { type: 'text', autoNumber: { prefix: 'T-', digits: 4 } }),
  {
    id: ROLE,
    kind: 'role',
    key: 'x_csv_links',
    rev: 1,
    body: {
      name: { en: 'CSV links' },
      grants: {},
      rules: {
        [DEAL]: { read: allow, create: allow, update: allow, fields: { [SECRET_LINKS]: 'hidden' } },
      },
    },
  } as ConfigObject,
];

interface Row {
  id: string;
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

const app = testApp();
let ws: Workspace;
let admin: Member;
let limited: Member;
const call = <T>(m: Member, path: string, input: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;

const company = async (name: string): Promise<string> => {
  const res = await call<Row>(admin, 'records.create', {
    typeId: COMPANY,
    values: { [COMPANY_NAME]: name },
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.id;
};
const deal = async (name: string, values: Record<string, unknown> = {}): Promise<Row> => {
  const res = await call<Row>(admin, 'records.create', {
    typeId: DEAL,
    values: { [NAME]: name, [STAGE]: 'lead', ...values },
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const get = async (id: string): Promise<Row> => {
  const res = await call<Row>(admin, 'records.get', { typeId: DEAL, id });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const exported = async (m: Member): Promise<{ csv: string; table: string[][] }> => {
  const res = await call<{ csv: string }>(m, 'records.exportCsv', { typeId: DEAL });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return { csv: res.data.csv, table: parseCsv(res.data.csv) };
};
/** The cell of `column` in the row of record `id`. */
const cellOf = (table: string[][], id: string, column: string): string | undefined => {
  const header = table[0] ?? [];
  return table.find((r) => r[0] === id)?.[header.indexOf(column)];
};
const imported = async (
  m: Member,
  csv: string,
  mode: 'create' | 'upsert',
  dryRun = false,
): Promise<Report> => {
  const res = await call<Report>(m, 'records.importCsv', { typeId: DEAL, mode, dryRun, csv });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};

let a: string;
let b: string;
let c: string;

beforeAll(async () => {
  ws = await crmWorkspace('standard', extra);
  await withConn('migrator', 'platform', async (conn) => {
    await conn.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'records.csv',
    ]);
    await conn.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"records.csv": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"records.csv": true}'::jsonb`,
      [ws.tenantId],
    );
  });
  admin = ws.members.admin;
  limited = ws.mover;
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'csv-multi-reference-seed' },
    limited.userId,
    [ROLE],
  );
  a = await company('Alpha');
  b = await company('Beta');
  c = await company('Gamma');
}, 120_000);

describe('the export of a multiReference column', () => {
  it('writes the ids in the order of the value, joined by ;, and nothing for an empty field', async () => {
    const held = await deal('Linked', { [LINKS]: [c, a, b] });
    const none = await deal('Not linked');
    const { table } = await exported(admin);
    expect(table[0]).toContain('x_links');
    expect(cellOf(table, held.id, 'x_links')).toBe(`${c};${a};${b}`);
    expect(cellOf(table, none.id, 'x_links')).toBe('');
  });

  it('has no column and no id of a field hidden from the caller', async () => {
    const secretA = await company('Secret A');
    const secretB = await company('Secret B');
    const held = await deal('Secret links', { [LINKS]: [a], [SECRET_LINKS]: [secretA, secretB] });
    const admins = await exported(admin);
    expect(cellOf(admins.table, held.id, 'x_secret_links')).toBe(`${secretA};${secretB}`);
    const { csv, table } = await exported(limited);
    expect(table[0]).toContain('x_links');
    expect(table[0]).not.toContain('x_secret_links');
    expect(cellOf(table, held.id, 'x_links')).toBe(a);
    // The ids of the hidden field are in no other cell either.
    expect(csv).not.toContain(secretA);
    expect(csv).not.toContain(secretB);
  });
});

describe('the import of a multiReference column', () => {
  it('reads back what the export wrote: the same ids in the same order', async () => {
    const held = await deal('Round trip', { [LINKS]: [b, c, a] });
    const out = await exported(admin);
    // Upsert: the record is updated with the ids it already has.
    const report = await imported(admin, out.csv, 'upsert');
    expect(report).toMatchObject({ rows: out.table.length - 1, created: 0, failed: 0 });
    expect((await get(held.id)).values[LINKS]).toEqual([b, c, a]);
    // Create: the same cells under a new id make a second record with the same ids.
    const header = out.table[0] ?? [];
    const row = [...(out.table.find((r) => r[0] === held.id) ?? [])];
    const fresh = newId();
    row[0] = fresh;
    const csv = `${header.join(',')}\r\n${row.join(',')}\r\n`;
    const made = await imported(admin, csv, 'create');
    expect(made).toMatchObject({ rows: 1, created: 1, failed: 0 });
    expect((await get(fresh)).values[LINKS]).toEqual([b, c, a]);
  });

  it('trims the ids, drops empty parts and keeps the order', async () => {
    const id = newId();
    const report = await imported(
      admin,
      `id,name,stage,x_links\r\n${id},Spaced,lead,"  ${c} ; ;${a};  "\r\n`,
      'create',
    );
    expect(report).toMatchObject({ created: 1, failed: 0 });
    expect((await get(id)).values[LINKS]).toEqual([c, a]);
  });

  it("reports the store's code for an id that is not valid, on the dry run and the real run", async () => {
    const before = await exported(admin);
    const many = Array.from({ length: 101 }, () => newId()).join(';');
    const csv = [
      'name,stage,x_links',
      `Bad id,lead,${a};not-an-id`,
      `Too many,lead,${many}`,
      `Good,lead,${b}`,
    ].join('\r\n');
    const expected = [
      { row: 2, field: 'x_links', message: 'invalid_format' },
      { row: 3, field: 'x_links', message: 'too_long' },
    ];
    const dry = await imported(admin, csv, 'create', true);
    expect(dry).toMatchObject({ rows: 3, created: 1, failed: 2 });
    expect(dry.errors).toEqual(expected);
    const real = await imported(admin, csv, 'create');
    expect(real).toMatchObject({ rows: 3, created: 1, failed: 2 });
    expect(real.errors).toEqual(expected);
    // Only the good row was written.
    const after = await exported(admin);
    expect(after.table.length).toBe(before.table.length + 1);
  });

  it('an empty cell clears the field', async () => {
    const held = await deal('To clear', { [LINKS]: [a, b] });
    const report = await imported(admin, `id,name,x_links\r\n${held.id},To clear,\r\n`, 'upsert');
    expect(report).toMatchObject({ updated: 1, failed: 0 });
    const got = await get(held.id);
    expect(got.values[LINKS] ?? null).toBeNull();
    expect(got.version).toBe(2);
  });

  it('a column of a hidden multiReference is unknown', async () => {
    const report = await imported(
      limited,
      `name,stage,x_secret_links\r\nTry,lead,${a}\r\n`,
      'create',
    );
    expect(report).toMatchObject({ created: 0, failed: 1 });
    expect(report.errors).toEqual([{ row: 1, field: 'x_secret_links', message: 'unknown_column' }]);
  });
});

describe('the import of a numbered column', () => {
  it('ignores the number in the file, on the dry run and on the real run', async () => {
    const id = newId();
    const csv = `id,name,stage,x_ticket\r\n${id},Numbered,lead,HAND-9\r\n`;
    const dry = await imported(admin, csv, 'create', true);
    expect(dry).toMatchObject({ rows: 1, created: 1, failed: 0, errors: [] });
    const real = await imported(admin, csv, 'create');
    expect(real).toMatchObject({ rows: 1, created: 1, failed: 0, errors: [] });
    const given = (await get(id)).values[TICKET];
    expect(given).toMatch(/^T-\d{4}$/);
    expect(given).not.toBe('HAND-9');
  });

  it('keeps the number of an existing record when the file says another', async () => {
    const held = await deal('Keeps number');
    const number = (await get(held.id)).values[TICKET];
    expect(number).toMatch(/^T-\d{4}$/);
    const report = await imported(
      admin,
      `id,name,x_ticket\r\n${held.id},Keeps number 2,T-0999\r\n`,
      'upsert',
    );
    expect(report).toMatchObject({ updated: 1, failed: 0 });
    const got = await get(held.id);
    expect(got.values[NAME]).toBe('Keeps number 2');
    expect(got.values[TICKET]).toBe(number);
  });

  it('an export read back by an upsert leaves every number as it was', async () => {
    const held = await deal('Round numbered');
    const number = (await get(held.id)).values[TICKET];
    const out = await exported(admin);
    expect(cellOf(out.table, held.id, 'x_ticket')).toBe(number);
    const report = await imported(admin, out.csv, 'upsert');
    expect(report.failed).toBe(0);
    expect((await get(held.id)).values[TICKET]).toBe(number);
  });
});
