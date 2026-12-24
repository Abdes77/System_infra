// The scoped K3 harness (T12CS11, TPERFS02a): the schema view, the policies of both scopes, the
// ids, the result object, and the fill of the unit field's index, which must write exactly the
// entries `maintainIndex` writes, in both layouts.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { getTenantDb } from '../../../packages/db/src/index.ts';
import { connect } from '../../../packages/db/src/migrate.ts';
import { setRecordStorage } from '../../../packages/db/src/storage.ts';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '../../../packages/db/src/testing.ts';
import { buildAccessPolicy } from '../../../packages/permissions/src/index.ts';
import { createRecordStore } from '../../../packages/records/src/index.ts';
import { indexValueSql } from '../../../packages/records/src/store/index-entries.ts';
import { systemPolicy } from '../../../packages/records/src/system.ts';
import { scopedPass } from '../../kpi/k3.mjs';
import {
  PADDED_SIZES,
  padIds,
  prepareUnitField,
  quarterOf,
  resultOf,
  SCOPES,
  type ScopeName,
  type ScopeReading,
  scopeCondition,
  scopedPolicy,
  scopedSchema,
  TARGET_MS,
  type UnitTables,
  unitFieldOf,
  unitFillStatements,
  unitStatusSql,
  unitTables,
} from '../k3-scoped.ts';
import { type PerfState, schemaOf } from '../model.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const state = (): PerfState => ({
  bigTenantId: newId(),
  smallTenantIds: [],
  typeId: newId(),
  fields: {
    status: newId(),
    category: newId(),
    amount: newId(),
    price: newId(),
    day: newId(),
    moment: newId(),
    title: newId(),
    assignee: newId(),
  },
  statusOptions: ['status_1', 'status_2'],
  categoryOptions: ['category_1'],
  unusedCategory: 'category_archived',
  userIds: Array.from({ length: 50 }, () => newId()),
  bigRecords: 2_000_000,
  smallTenants: 0,
  perSmallTenant: 0,
  seededAt: new Date().toISOString(),
});

describe('the scoped schema', () => {
  it('presents assignee as orgUnit, flagged indexed, and changes nothing else', () => {
    const s = state();
    const base = schemaOf(s).types[0]?.fields ?? [];
    const scoped = scopedSchema(s).types[0]?.fields ?? [];
    expect(scoped).toHaveLength(base.length);
    for (const [i, field] of scoped.entries()) {
      const was = base[i];
      if (field.id === s.fields.assignee) {
        expect(field.type).toBe('orgUnit');
        expect(field.indexed).toBe(true);
        expect({ ...field, type: was?.type, indexed: was?.indexed }).toEqual(was);
      } else {
        expect(field).toEqual(was);
      }
    }
    expect(unitFieldOf(s).field).toEqual(scoped.find((f) => f.id === s.fields.assignee));
    // K3's own schema is untouched: the field stays a user field without the flag.
    expect(base.find((f) => f.id === s.fields.assignee)).toMatchObject({ type: 'user' });
    expect(base.find((f) => f.id === s.fields.assignee)?.indexed).toBeUndefined();
  });
});

/** A node of a read condition, as far as the tests below read it. */
interface Node {
  op: string;
  args?: Node[];
  left?: unknown;
  right?: { value?: string }[];
}

describe('the scoped policies', () => {
  const read = (ids: string[], s: PerfState, scope: ScopeName) => {
    const rule = scopedPolicy(s, s.userIds[0] as string, ids, scope).types[s.typeId]?.read;
    if (!rule?.allow || !rule.when) throw new Error('no read condition');
    return rule.when.root as unknown as Node;
  };

  it('has the two scopes of QPERF.2 and their role variables', () => {
    expect(SCOPES.map((s) => [s.scope, s.variable])).toEqual([
      ['orgUnits', 'user.orgUnits'],
      ['orgUnitsBelow', 'user.orgUnitsBelow'],
    ]);
  });

  it('takes about a quarter of the distinct ids', () => {
    expect(quarterOf(state().userIds)).toHaveLength(13);
    expect(quarterOf(['a', 'a'])).toEqual(['a']);
  });

  it.each(SCOPES.map((s) => s.scope))(
    '%s reads one `in` over the unit field with the ids',
    (scope) => {
      const s = state();
      const ids = quarterOf(s.userIds);
      const node = read(ids, s, scope);
      expect(node.op).toBe('in');
      expect(node.left).toEqual({ field: s.fields.assignee });
      expect(node.right?.map((v) => v.value).sort()).toEqual([...ids].sort());
    },
  );

  it('fills each scope from its own attribute only', () => {
    // A user who has only the other attribute gets an `in` without entries: it allows nothing.
    const s = state();
    const ids = quarterOf(s.userIds);
    for (const [scope, attribute] of [
      ['orgUnits', 'orgUnitsBelow'],
      ['orgUnitsBelow', 'orgUnits'],
    ] as const) {
      const role = {
        id: newId(),
        grants: {},
        rules: { [s.typeId]: { read: { allow: true, when: scopeCondition(s, scope) } } },
      };
      const policy = buildAccessPolicy([role as never], { id: newId(), [attribute]: ids });
      const other = JSON.stringify(policy.types[s.typeId]?.read?.when?.root);
      for (const id of ids) expect(other).not.toContain(id);
      const own = JSON.stringify(read(ids, s, scope));
      for (const id of ids) expect(own).toContain(id);
    }
  });

  it.each(SCOPES.map((s) => s.scope))(
    '%s chunks above 200 ids into `or` nodes of `in`',
    (scope) => {
      const s = state();
      for (const size of PADDED_SIZES) {
        const ids = padIds(quarterOf(s.userIds), size);
        expect(new Set(ids).size).toBe(size);
        const node = read(ids, s, scope);
        expect(node.op).toBe('or');
        const parts = node.args as { op: string; left: unknown; right: unknown[] }[];
        expect(parts).toHaveLength(Math.ceil(size / 200));
        for (const p of parts) {
          expect(p.op).toBe('in');
          expect(p.left).toEqual({ field: s.fields.assignee });
          expect(p.right.length).toBeLessThanOrEqual(200);
        }
        expect(parts.reduce((n, p) => n + p.right.length, 0)).toBe(size);
      }
    },
  );
});

describe('the result line', () => {
  const size = (unitIds: number, listP95Ms: number, policyBuildMs = 0.2) => ({
    unitIds,
    visible: 520_611,
    listP95Ms,
    policyBuildMs,
    plan: { lookup: 0, walk1: 0, walk2: 210, scan: 0 },
  });
  const scopes = (below: number[]): ScopeReading[] => [
    { scope: 'orgUnits', sizes: [size(13, 40), size(201, 50), size(2000, 90), size(10000, 120)] },
    {
      scope: 'orgUnitsBelow',
      sizes: [size(13, below[0] ?? 0), size(201, 60), size(2000, 100), size(10000, below[1] ?? 0)],
    },
  ];

  it('keeps the members of T12CS11 (of orgUnitsBelow) and adds the target, scopes and pass', () => {
    const r = resultOf({ bigRecords: 2_000_000 }, scopes([41.2, 250]), true);
    expect(r).toMatchObject({
      records: 2_000_000,
      pageSize: 50,
      visible: 520_611,
      unitIds: 13,
      listP95Ms: 41.2,
      plan: { lookup: 0, walk1: 0, walk2: 210, scan: 0 },
      unitFieldIndexReady: true,
      targetMs: 300,
      worstListP95Ms: 250,
      pass: true,
    });
    expect((r.sizes as unknown[]).length).toBe(4);
    expect((r.scopes as ScopeReading[]).map((s) => s.scope)).toEqual(['orgUnits', 'orgUnitsBelow']);
    expect(TARGET_MS).toBe(300);
  });

  it('fails by one size, by the policy build tipping a size over, or a field not ready', () => {
    expect(resultOf({ bigRecords: 1 }, scopes([41.2, 300.1]), true).pass).toBe(false);
    const tipped = scopes([41.2, 299.5]);
    expect(resultOf({ bigRecords: 1 }, tipped, true).pass).toBe(true);
    (tipped[1]?.sizes[3] as { policyBuildMs: number }).policyBuildMs = 0.6;
    expect(resultOf({ bigRecords: 1 }, tipped, true).pass).toBe(false);
    expect(resultOf({ bigRecords: 1 }, scopes([41.2, 100]), false).pass).toBe(false);
    expect(scopedPass(resultOf({ bigRecords: 1 }, scopes([41.2, 100]), true))).toBe(true);
  });
});

describe('the preparation statements', () => {
  const s = state();
  const { type, field } = unitFieldOf(s);
  const tables: UnitTables = {
    layout: 'split',
    records: 'tenant.records_v2',
    index: 'tenant.record_index_v2',
  };

  it('set the tenant, lock, check the layout, then fill and make the state row ready', () => {
    const steps = unitFillStatements(s, tables);
    expect(
      steps.map((x) => x.text.replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ')),
    ).toEqual([
      "select set_config('app.tenant_id', $1,",
      "select pg_advisory_xact_lock_shared(hashtextextended('erp.records:' ||",
      'select coalesce( (select',
      'insert into tenant.record_index_fields',
      'delete from tenant.record_index_v2',
      'insert into tenant.record_index_v2',
      'update tenant.record_index_fields set',
    ]);
    expect(steps.filter((x) => x.checksLayout)).toHaveLength(1);
    expect(steps[2]?.checksLayout).toBe(true);
    expect(steps[0]?.params).toEqual([s.bigTenantId]);
    for (const x of steps.slice(3)) expect(x.params).toEqual([s.bigTenantId, type.id, field.id]);
    const fill = steps[5]?.text ?? '';
    expect(fill).toContain('from tenant.records_v2 r');
    expect(fill).toContain('r.deleted_at is null');
    // The value is the store's own expression, in the column of the field (v_id).
    expect(fill).toContain(`${indexValueSql(type, field)} is not null`);
    expect(indexValueSql(type, field)).toMatch(/::uuid$/);
    expect(fill).toMatch(/null::numeric, null::date, null::timestamptz, null::text, \(/);
    expect(steps[3]?.text).toContain('ready = false');
    expect(steps[6]?.text).toContain('ready = true, ready_at = now()');
  });

  it('read the state row, the entries and the records that need one', () => {
    const q = unitStatusSql(s, {
      ...tables,
      layout: 'legacy',
      records: 'tenant.records',
      index: 'tenant.record_index',
    });
    expect(q.params).toEqual([s.bigTenantId, type.id, field.id]);
    expect(q.text).toContain('from tenant.record_index_fields s');
    expect(q.text).toContain('from tenant.record_index i');
    expect(q.text).toContain('from tenant.records r');
  });

  it('refuse a table name that is not a record table', () => {
    expect(() => unitFillStatements(s, { ...tables, index: 'tenant.x; drop table y' })).toThrow(
      /not a record table/,
    );
  });
});

// ---------- the fill against `maintainIndex`, in both layouts ----------

type Layout = 'legacy' | 'split';
const LAYOUTS: readonly Layout[] = ['legacy', 'split'];
const INDEX_TABLE: Record<Layout, string> = {
  legacy: 'tenant.record_index',
  split: 'tenant.record_index_v2',
};

interface Entry {
  record_id: string;
  field_id: string;
  v_num: string | null;
  v_date: string | null;
  v_time: string | null;
  v_text: string | null;
  v_id: string | null;
}
interface Pinned {
  layout: Layout;
  perf: PerfState;
  /** The unit field's entries as the store's write path left them. */
  written: Entry[];
  /** Every other field's entries as the store's write path left them. */
  others: Entry[];
}

/** One transaction as the table owner with the tenant set; committed. */
const asOwner = <T>(tenantId: string, text: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (e) {
      await c.query('rollback');
      throw e;
    }
  });

const entriesOf = (p: Pinned, unit: boolean) =>
  asOwner<Entry>(
    p.perf.bigTenantId,
    `select record_id::text, field_id::text, v_num::text, v_date::text, v_time::text, v_text, v_id::text
       from ${INDEX_TABLE[p.layout]}
      where tenant_id = $1::uuid and type_id = $2::uuid
        and (field_id = $3::uuid) = $4
      order by record_id, field_id`,
    [p.perf.bigTenantId, p.perf.typeId, p.perf.fields.assignee, unit],
  );
const stateRow = (p: Pinned) =>
  asOwner<{ ready: boolean; ready_at: string | null }>(
    p.perf.bigTenantId,
    `select ready, ready_at::text from tenant.record_index_fields
      where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid`,
    [p.perf.bigTenantId, p.perf.typeId, p.perf.fields.assignee],
  );

const pinned = {} as Record<Layout, Pinned>;
const migrator = connect(process.env.MIGRATOR_TENANT_DATABASE_URL as string);

vi.stubEnv('RECORD_INDEX', '');

beforeAll(async () => {
  for (const layout of LAYOUTS) {
    const tenant = await createTestTenant();
    await setRecordStorage(tenant.tenantId, layout);
    const units = [newId(), newId()];
    for (const id of units) {
      await asOwner(
        tenant.tenantId,
        `insert into tenant.org_units (tenant_id, id, parent_id, kind, name)
         values ($1::uuid, $2::uuid, null, 'branch', '{"en":"Unit"}'::jsonb)`,
        [tenant.tenantId, id],
      );
    }
    const perf = { ...state(), bigTenantId: tenant.tenantId, userIds: units };
    const f = perf.fields;
    const store = createRecordStore({
      db: getTenantDb(tenant.tenantId),
      schema: scopedSchema(perf),
      policy: systemPolicy(),
      actor: { userId: newId(), staffId: null, requestId: 'test.k3-scoped' },
    });
    const values = (n: number, unit: string | null) =>
      ({
        [f.status]: perf.statusOptions[n % 2],
        [f.category]: 'category_1',
        [f.amount]: 100 * n,
        [f.price]: { amount: 1000 + n, currency: 'EUR' },
        [f.day]: `2024-0${1 + (n % 9)}-1${n % 9}`,
        [f.moment]: '2024-05-04T10:20:30.000Z',
        [f.title]: `Record ${n}`,
        [f.assignee]: unit,
      }) as never;
    for (const [n, unit] of [units[0], units[1], units[0], null, units[1]].entries()) {
      await store.create(perf.typeId, { values: values(n, unit ?? null) });
    }
    const gone = await store.create(perf.typeId, { values: values(9, units[0] as string) });
    await store.remove(perf.typeId, gone.id, { expectedVersion: 1 });
    pinned[layout] = { layout, perf, written: [], others: [] };
  }
}, 60_000);
afterAll(async () => {
  await migrator.end({ timeout: 5 });
  for (const layout of LAYOUTS)
    if (pinned[layout]) await purgeTenant(pinned[layout].perf.bigTenantId);
});

describe.each(LAYOUTS)('the harness fill of the unit field, %s layout', (layout) => {
  const p = () => pinned[layout];
  let tables: UnitTables;

  it('names the tables of the tenant’s layout', async () => {
    tables = await unitTables(p().perf.bigTenantId, p().perf);
    expect(tables).toEqual({
      layout,
      records: layout === 'split' ? 'tenant.records_v2' : 'tenant.records',
      index: INDEX_TABLE[layout],
    });
  });

  it('starts from what the store wrote: four entries, a state row not ready', async () => {
    p().written = await entriesOf(p(), true);
    p().others = await entriesOf(p(), false);
    // Five live records, one without a unit; the removed one has none.
    expect(p().written).toHaveLength(4);
    expect(p().written.every((e) => e.v_id !== null && e.v_num === null)).toBe(true);
    expect(await stateRow(p())).toEqual([{ ready: false, ready_at: null }]);
  });

  it('writes the same rows maintainIndex wrote, and a ready state row', async () => {
    await asOwner(
      p().perf.bigTenantId,
      `delete from ${INDEX_TABLE[layout]} where tenant_id = $1::uuid and field_id = $2::uuid`,
      [p().perf.bigTenantId, p().perf.fields.assignee],
    );
    expect(await entriesOf(p(), true)).toEqual([]);
    const prep = await prepareUnitField(migrator, p().perf, tables);
    expect(prep).toMatchObject({ filled: true, ready: true, entries: 4, needed: 4 });
    expect(await entriesOf(p(), true)).toEqual(p().written);
    expect(await entriesOf(p(), false)).toEqual(p().others);
    const [row] = await stateRow(p());
    expect(row?.ready).toBe(true);
    expect(row?.ready_at).not.toBeNull();
  });

  it('does nothing when the field is ready', async () => {
    const [before] = await stateRow(p());
    const prep = await prepareUnitField(migrator, p().perf, tables);
    expect(prep).toMatchObject({ filled: false, ready: true, entries: 4, needed: 4 });
    expect(await stateRow(p())).toEqual([before]);
  });

  it('completes a fill stopped half way', async () => {
    // Half way: the state row not ready, two entries missing, one entry of a record that is gone.
    await asOwner(
      p().perf.bigTenantId,
      `update tenant.record_index_fields set ready = false, ready_at = null
        where tenant_id = $1::uuid and field_id = $2::uuid`,
      [p().perf.bigTenantId, p().perf.fields.assignee],
    );
    const [a, b] = p().written;
    await asOwner(
      p().perf.bigTenantId,
      `delete from ${INDEX_TABLE[layout]}
        where tenant_id = $1::uuid and field_id = $2::uuid and record_id = any($3::uuid[])`,
      [p().perf.bigTenantId, p().perf.fields.assignee, [a?.record_id, b?.record_id]],
    );
    await asOwner(
      p().perf.bigTenantId,
      `insert into ${INDEX_TABLE[layout]} (tenant_id, type_id, record_id, field_id, v_id)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $3::uuid)`,
      [p().perf.bigTenantId, p().perf.typeId, newId(), p().perf.fields.assignee],
    );
    const prep = await prepareUnitField(migrator, p().perf, tables);
    expect(prep).toMatchObject({ filled: true, ready: true });
    expect(await entriesOf(p(), true)).toEqual(p().written);
  });

  it('fills again a ready field whose entries are missing (a resplit copies the old index)', async () => {
    await asOwner(
      p().perf.bigTenantId,
      `delete from ${INDEX_TABLE[layout]} where tenant_id = $1::uuid and field_id = $2::uuid`,
      [p().perf.bigTenantId, p().perf.fields.assignee],
    );
    expect((await stateRow(p()))[0]?.ready).toBe(true);
    const prep = await prepareUnitField(migrator, p().perf, tables);
    expect(prep).toMatchObject({ filled: true, ready: true, entries: 4 });
    expect(await entriesOf(p(), true)).toEqual(p().written);
  });

  it('refuses when the layout is no longer the one the tables were named for', async () => {
    await asOwner(
      p().perf.bigTenantId,
      `update tenant.record_index_fields set ready = false where tenant_id = $1::uuid and field_id = $2::uuid`,
      [p().perf.bigTenantId, p().perf.fields.assignee],
    );
    const other = layout === 'split' ? 'legacy' : 'split';
    await expect(
      prepareUnitField(migrator, p().perf, { ...tables, layout: other }),
    ).rejects.toThrow(/layout changed/);
    // Nothing of the refused fill stays: the state row is as it was, the entries too.
    expect((await stateRow(p()))[0]?.ready).toBe(false);
    expect(await entriesOf(p(), true)).toEqual(p().written);
    expect((await prepareUnitField(migrator, p().perf, tables)).ready).toBe(true);
  });
});
