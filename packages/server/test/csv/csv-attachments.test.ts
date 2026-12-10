// CSV and `attachment` columns (step T03S17; design part 03, D14). The export writes an attachment
// column as the names of the record's files joined by `;`, read for the ids in the value the store
// returned (so a hidden field never reaches the file), and neutralised like any text. The import
// takes the column in the header and ignores its cells: a name is not a file, and files are added
// only by a save that claims them.

import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { testRecordTable } from '@erp/records/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { csvLine, parseCsv } from '../../src/procedures/csv.ts';
import { testApp } from '../../src/testing.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

const FILES = newId();
const SECRET = newId();
/** Reads, creates and updates every deal; `SECRET` is hidden. */
const ROLE = newId();
const allow = { allow: true };
const extra: ConfigObject[] = [
  ...[
    [FILES, 'x_files', 200],
    [SECRET, 'x_secret', 201],
  ].map(
    ([id, key, order]) =>
      ({
        id,
        kind: 'field',
        key,
        rev: 1,
        body: { typeId: DEAL, type: 'attachment', name: { en: key }, order },
      }) as ConfigObject,
  ),
  {
    id: ROLE,
    kind: 'role',
    key: 'x_csv_files',
    rev: 1,
    body: {
      name: { en: 'CSV files' },
      grants: {},
      rules: {
        [DEAL]: {
          read: allow,
          create: allow,
          update: allow,
          fields: { [SECRET]: 'hidden' },
        },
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

const inTenant = <T>(sql: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

/** A completed, clean attachment of `m` named `name`, attached to nothing. */
async function fileOf(m: Member, name: string): Promise<string> {
  const id = newId();
  await inTenant(
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
     values (current_setting('app.tenant_id')::uuid, $1::uuid, 'attachment', $2, 'text/plain', 5,
             'clean', $3::uuid)`,
    [id, name, m.userId],
  );
  return id;
}

async function deal(m: Member, name: string, values: Record<string, unknown>): Promise<Row> {
  const res = await call<Row>(m, 'records.create', {
    typeId: DEAL,
    values: { [NAME]: name, [STAGE]: 'lead', ...values },
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

async function exported(m: Member): Promise<{ csv: string; table: string[][] }> {
  const res = await call<{ csv: string }>(m, 'records.exportCsv', { typeId: DEAL });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return { csv: res.data.csv, table: parseCsv(res.data.csv) };
}
/** The cell of `column` in the row of record `id`. */
const cellOf = (table: string[][], id: string, column: string): string | undefined => {
  const header = table[0] ?? [];
  const row = table.find((r) => r[0] === id);
  return row?.[header.indexOf(column)];
};

let held: Row;
let empty: Row;
let ids: { quote: string; photo: string; formula: string; secret: string };

beforeAll(async () => {
  ws = await crmWorkspace('standard', extra);
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'records.csv',
    ]);
    await c.query(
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
    { userId: null, staffId: null, requestId: 'csv-attachments-seed' },
    limited.userId,
    [ROLE],
  );
  ids = {
    quote: await fileOf(admin, 'quote.pdf'),
    photo: await fileOf(admin, 'site photo.png'),
    formula: await fileOf(admin, '=cmd.txt'),
    secret: await fileOf(admin, 'secret plan.pdf'),
  };
  held = await deal(admin, 'With files', {
    [FILES]: [ids.photo, ids.quote],
    [SECRET]: [ids.secret],
  });
  empty = await deal(admin, 'No files', {});
}, 120_000);

describe('the export of attachment columns', () => {
  it('writes the names of the files in the order of the value, joined by ;', async () => {
    const { table } = await exported(admin);
    expect(table[0]).toContain('x_files');
    expect(table[0]).toContain('x_secret');
    expect(cellOf(table, held.id, 'x_files')).toBe('site photo.png;quote.pdf');
    expect(cellOf(table, held.id, 'x_secret')).toBe('secret plan.pdf');
    expect(cellOf(table, empty.id, 'x_files')).toBe('');
  });

  it('puts a quote in front of a name that starts like a formula', async () => {
    const row = await deal(admin, 'Formula file', { [FILES]: [ids.formula] });
    const { table } = await exported(admin);
    expect(cellOf(table, row.id, 'x_files')).toBe("'=cmd.txt");
  });

  it('never reaches the files of a field hidden from the caller', async () => {
    const { csv, table } = await exported(limited);
    expect(table[0]).toContain('x_files');
    expect(table[0]).not.toContain('x_secret');
    expect(csv).not.toContain('secret plan.pdf');
    expect(cellOf(table, held.id, 'x_files')).toBe('site photo.png;quote.pdf');
  });

  it('names only files the record holds in that field', async () => {
    // A value that names a file the record never claimed (written around the store) shows nothing.
    const stray = await fileOf(admin, 'stray.txt');
    const row = await deal(admin, 'Stray', {});
    await inTenant(`update ${testRecordTable()} set data = data || $2::jsonb where id = $1::uuid`, [
      row.id,
      JSON.stringify({ [FILES]: [stray] }),
    ]);
    const { csv, table } = await exported(admin);
    expect(cellOf(table, row.id, 'x_files')).toBe('');
    expect(csv).not.toContain('stray.txt');
  });
});

describe('the import of attachment columns', () => {
  it('takes the column in the header and ignores its cells', async () => {
    // The file as exported, sent back: the files stay as they are.
    const { csv } = await exported(admin);
    const upsert = await call<Report>(admin, 'records.importCsv', {
      typeId: DEAL,
      mode: 'upsert',
      dryRun: false,
      csv,
    });
    expect(upsert.status, JSON.stringify(upsert.data)).toBe(200);
    expect(upsert.data.errors).toEqual([]);
    expect(upsert.data.failed).toBe(0);
    const after = await call<Row>(admin, 'records.get', { typeId: DEAL, id: held.id });
    expect(after.data.values[FILES]).toEqual([ids.photo, ids.quote]);
    expect(after.data.values[SECRET]).toEqual([ids.secret]);

    // A new row whose attachment cell names a file id of the caller: nothing is claimed.
    const free = await fileOf(admin, 'free.txt');
    const text = `${[
      csvLine(['id', 'name', 'stage', 'x_files']),
      csvLine(['', 'Imported', 'lead', free]),
    ].join('\r\n')}\r\n`;
    for (const dryRun of [true, false]) {
      const res = await call<Report>(admin, 'records.importCsv', {
        typeId: DEAL,
        mode: 'create',
        dryRun,
        csv: text,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toMatchObject({ rows: 1, created: 1, failed: 0, errors: [] });
    }
    const [file] = await inTenant<{ record_id: string | null }>(
      'select record_id::text as record_id from tenant.file_objects where id = $1::uuid',
      [free],
    );
    expect(file?.record_id).toBeNull();
    const [made] = await inTenant<{ files: unknown }>(
      `select data -> $1 as files from ${testRecordTable()}
        where type_id = $2::uuid and data ->> $3 = 'Imported'`,
      [FILES, DEAL, NAME],
    );
    expect(made).toBeDefined();
    expect(made?.files ?? null).toBeNull();
  });
});
