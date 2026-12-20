// CSV and the field type `orgUnit` (step T12CS03): a cell is the unit's id, as for a `user`
// field. The export writes the stored id, the import reads it back trimmed, and the store checks
// it like every save: an id that names no unit of the tenant is the row error `unknown_org_unit`,
// an archived unit `archived_org_unit`.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { saveOrgUnit } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseCsv } from '../../src/procedures/csv.ts';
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

const UNIT_FIELD = newId();
const extra: ConfigObject[] = [
  {
    id: UNIT_FIELD,
    kind: 'field',
    key: 'x_unit',
    rev: 1,
    body: { typeId: DEAL, name: { en: 'Unit' }, order: 200, type: 'orgUnit' },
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
let live: string;
let archived: string;
const call = <T>(m: Member, path: string, input: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
const csvOf = (rows: string[][]) => `${rows.map((r) => r.join(',')).join('\r\n')}\r\n`;
const imported = async (csv: string, mode: 'create' | 'upsert'): Promise<Report> => {
  const res = await call<Report>(admin, 'records.importCsv', {
    typeId: DEAL,
    mode,
    dryRun: false,
    csv,
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const get = async (id: string): Promise<Row> => {
  const res = await call<Row>(admin, 'records.get', { typeId: DEAL, id });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};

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
  const actor = { userId: null, staffId: null, requestId: 'csv-org-unit-seed' };
  live = (await saveOrgUnit(ws.db, actor, { parentId: null, kind: 'branch', name: { en: 'Live' } }))
    .id;
  archived = (
    await saveOrgUnit(ws.db, actor, {
      parentId: null,
      kind: 'branch',
      name: { en: 'Old' },
      archived: true,
    })
  ).id;
}, 120_000);

describe('CSV of an orgUnit column', () => {
  it('exports the id and reads it back', async () => {
    const res = await call<Row>(admin, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'With unit', [STAGE]: 'lead', [UNIT_FIELD]: live },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const out = await call<{ csv: string }>(admin, 'records.exportCsv', { typeId: DEAL });
    expect(out.status, JSON.stringify(out.data)).toBe(200);
    const table = parseCsv(out.data.csv);
    const header = table[0] ?? [];
    const row = table.find((r) => r[0] === res.data.id) ?? [];
    expect(row[header.indexOf('x_unit')]).toBe(live);

    const fresh = newId();
    const copy = [...row];
    copy[0] = fresh;
    copy[header.indexOf('x_unit')] = ` ${live.toUpperCase()} `;
    const report = await imported(csvOf([header, copy]), 'create');
    expect(report).toMatchObject({ rows: 1, created: 1, failed: 0 });
    expect((await get(fresh)).values[UNIT_FIELD]).toBe(live);
  });

  it('refuses a unit that is unknown or archived, by its code', async () => {
    const header = ['id', 'name', 'stage', 'x_unit'];
    const report = await imported(
      csvOf([
        header,
        [newId(), 'Unknown unit', 'lead', newId()],
        [newId(), 'Archived unit', 'lead', archived],
      ]),
      'create',
    );
    expect(report).toMatchObject({ rows: 2, created: 0, failed: 2 });
    // Rows are counted as lines of the file, the header being line 1.
    expect(report.errors.map((e) => [e.row, e.field, e.message])).toEqual([
      [2, 'x_unit', 'unknown_org_unit'],
      [3, 'x_unit', 'archived_org_unit'],
    ]);
  });
});
