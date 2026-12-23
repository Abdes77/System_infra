// `field_not_ready` through the procedures (step T07DS04; docs/design/part-07.md 2.22, 4.7;
// records.md §2.4): a filter, sort, grouping or measure on a stored computed field that is being
// recalculated is answered `VALIDATION` with `{ issues: [{ path, code: 'field_not_ready' }] }` by
// `records.list`, `records.totals` and `records.exportCsv`, without a change to `mapped`; a field
// computed on read is `unknown_field` there; once the field is ready with the hash of its current
// formula, the same calls answer. The deal of the CRM template gets a `save` field and a `read`
// field; the state rows are written as the system (no job writes them yet).
import type { ConfigObject } from '@erp/config';
import { loadAccess } from '@erp/config/server';
import { withConn } from '@erp/db/testing';
import { formulaHash, plansOf } from '@erp/records/formula/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  PROBABILITY,
  STAGE,
  type Workspace,
} from './support.ts';

const DOUBLE = '0190f300-0000-7000-8000-000000074001';
const YEARLY = '0190f300-0000-7000-8000-000000074002';

const computedField = (id: string, key: string, formula: string, order: number) =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: DEAL, type: 'number', name: { en: key }, order, computed: { formula } },
  }) as ConfigObject;

interface Failure {
  code: string;
  status: number;
  data?: { issues?: { path: string; code: string }[] };
}

const app = testApp();
let ws: Workspace;
const call = <T>(m: Member, path: string, input: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));

/** Turns `records.csv` on for the tenant before its first call (the tenant state is cached). */
async function grantCsv(tenantId: string): Promise<void> {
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

/** Writes the state row of a computed field as the system. */
const setState = (fieldId: string, hash: string, state: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    await c.query(
      `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
       values (current_setting('app.tenant_id')::uuid, $1::uuid, $2::uuid, $3, $4)
       on conflict (tenant_id, field_id) do update
         set formula_hash = excluded.formula_hash, state = excluded.state`,
      [fieldId, DEAL, hash, state],
    );
    await c.query('commit');
  });

/** The hash of the published formula of `fieldId`, from the tenant's own schema. */
async function publishedHash(fieldId: string): Promise<string> {
  const access = await loadAccess({
    tenantId: ws.tenantId,
    user: { id: ws.members.admin.userId },
    features: [],
  });
  return formulaHash(plansOf(access.schema), fieldId) as string;
}

const above = (field: string) => ({
  v: 1,
  root: { op: 'gt', left: { field }, right: { value: 0 } },
});

/** The calls that name `field` in each of the four places, with the path each must answer. */
const PLACES = (field: string): [string, string, Record<string, unknown>][] => [
  ['filter', 'records.list', { typeId: DEAL, filter: above(field) }],
  ['sort', 'records.list', { typeId: DEAL, sort: [{ field, dir: 'asc' }] }],
  ['groupBy', 'records.totals', { typeId: DEAL, measures: [{ fn: 'count' }], groupBy: { field } }],
  ['measures', 'records.totals', { typeId: DEAL, measures: [{ fn: 'sum', field }] }],
  ['filter', 'records.totals', { typeId: DEAL, measures: [{ fn: 'count' }], filter: above(field) }],
  ['filter', 'records.exportCsv', { typeId: DEAL, filter: above(field) }],
  ['sort', 'records.exportCsv', { typeId: DEAL, sort: [{ field, dir: 'desc' }] }],
];

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    computedField(DOUBLE, 'x_double', 'probability * 2', 900),
    computedField(YEARLY, 'x_yearly', 'probability + YEAR(TODAY())', 910),
  ]);
  await grantCsv(ws.tenantId);
  const created = await call<{ id: string }>(ws.members.admin, 'records.create', {
    typeId: DEAL,
    values: { [NAME]: 'Not ready', [STAGE]: 'lead', [PROBABILITY]: 40 },
  });
  expect(created.status, JSON.stringify(created.data)).toBe(200);
});

describe('a stored computed field being recalculated, through the procedures', () => {
  it.each(PLACES(DOUBLE))(
    '%s of %s answers VALIDATION field_not_ready',
    async (path, proc, input) => {
      await setState(DOUBLE, await publishedHash(DOUBLE), 'filling');
      const res = await call<Failure>(ws.members.admin, proc, input);
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(res.data.code).toBe('VALIDATION');
      expect(res.data.data).toEqual({ issues: [{ path, code: 'field_not_ready' }] });
    },
  );

  it.each(PLACES(YEARLY))(
    '%s of %s answers a read field as unknown_field',
    async (path, proc, input) => {
      const res = await call<Failure>(ws.members.admin, proc, input);
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(res.data.code).toBe('VALIDATION');
      expect(res.data.data?.issues?.map((i) => [i.path, i.code])).toEqual([
        [path, 'unknown_field'],
      ]);
    },
  );

  it('shows the computed value in records.get while the field is filling', async () => {
    await setState(DOUBLE, await publishedHash(DOUBLE), 'filling');
    const page = await call<{ rows: { id: string }[] }>(ws.members.admin, 'records.list', {
      typeId: DEAL,
      filter: { v: 1, root: { op: 'eq', left: { field: PROBABILITY }, right: { value: 40 } } },
    });
    expect(page.status).toBe(200);
    const id = page.data.rows[0]?.id as string;
    const row = await call<{ values: Record<string, unknown> }>(ws.members.admin, 'records.get', {
      typeId: DEAL,
      id,
    });
    expect(row.status).toBe(200);
    expect(row.data.values[DOUBLE]).toBe(80);
  });
  // Last: a positive answer is cached for the published version (a later `filling` of the same
  // hash comes only with a new version, design 2.22).
  it('answers the same calls once the field is ready with the hash of its formula', async () => {
    await setState(DOUBLE, await publishedHash(DOUBLE), 'ready');
    for (const [, proc, input] of PLACES(DOUBLE)) {
      const res = await call<unknown>(ws.members.admin, proc, input);
      expect(res.status, `${proc} ${JSON.stringify(res.data)}`).toBe(200);
    }
  });
});
