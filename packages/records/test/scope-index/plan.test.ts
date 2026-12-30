// The plan of a scoped read (step TPERFS02b): which read conditions give candidates (rule 2),
// how their ids reach SQL (rule 4: one `uuid[]` parameter, never text, every index subquery bound
// to tenant, type and field), that reads without such a scope send the statements of before
// (rule 3), and that a scoped lookup finds its entries through the `v_id` index of the index
// table, reading as many entries whatever the records out of scope (QPERF.2). On both storage
// settings, in the tenant's own record layout.
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AccessRule,
  createRecordStore,
  type ExprNode,
  type ListQuery,
  type RecordTypeDef,
  type SchemaView,
} from '../../src/index.ts';
import { indexValueSql } from '../../src/store/index-entries.ts';
import { indexPlanCounts, resetIndexPlanCounts, scopeStepOf } from '../../src/store/index-plan.ts';
import { recordTablesOf } from '../../src/testing.ts';
import { recording, type Sent } from '../guard/support.ts';
import {
  asMigrator,
  expr,
  fieldId,
  inIds,
  padded,
  readPolicy,
  STORAGES,
  scopeSchema,
  setReady,
  typeIn,
} from './fixture.ts';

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

vi.stubEnv('RECORD_INDEX', '');

/** A node of `explain (format json)`. */
type PlanNode = Record<string, unknown> & { Plans?: PlanNode[] };

afterEach(() => {
  resetIndexPlanCounts();
});

describe('which read conditions give candidates', () => {
  const schema = scopeSchema();
  const type = typeIn(schema, 'json');
  const UNIT = fieldId(type, 'unit');
  const HOME = fieldId(type, 'home');
  const USER = fieldId(type, 'user');
  const CHOICE = fieldId(type, 'choice');
  const REFERENCE = fieldId(type, 'reference');
  const [a, b, c] = [newId(), newId(), newId()];
  const rule = (root: ExprNode, extra: Partial<AccessRule> = {}): AccessRule => ({
    allow: true,
    when: expr(root),
    ...extra,
  });
  const ids = (r: AccessRule) => scopeStepOf(type, r)?.ids ?? null;

  it('in, eq and the chunks of one field, as the root or a top-level and part', () => {
    expect(ids(rule(inIds(UNIT, [a, b])))).toEqual([a, b]);
    expect(ids(rule({ op: 'eq', left: { field: UNIT }, right: { value: c } }))).toEqual([c]);
    expect(ids(rule({ op: 'eq', left: { value: c }, right: { field: UNIT } }))).toEqual([c]);
    const many = padded([a], 450);
    expect(ids(rule(inIds(UNIT, many)))).toEqual(many);
    const anded = rule({
      op: 'and',
      args: [{ op: 'eq', left: { field: CHOICE }, right: { value: 'todo' } }, inIds(UNIT, [b])],
    });
    expect(scopeStepOf(type, anded)).toEqual({
      field: type.fields.find((f) => f.id === UNIT),
      column: 'v_id',
      ids: [b],
    });
    // A UUID in capitals is the same id to the `uuid` cast of the condition and of the index.
    const upper = a.toUpperCase();
    expect(ids(rule(inIds(UNIT, [upper])))).toEqual([upper]);
  });

  it('nothing for any other condition, a via branch, no when, or RECORD_INDEX=off', () => {
    const cases: [string, AccessRule | undefined][] = [
      ['no rule', undefined],
      ['not allowed', { allow: false, when: expr(inIds(UNIT, [a])) }],
      ['no when', { allow: true }],
      ['via', rule(inIds(UNIT, [a]), { via: [{ field: REFERENCE }] })],
      ['not', rule({ op: 'not', arg: inIds(UNIT, [a]) })],
      ['ne', rule({ op: 'ne', left: { field: UNIT }, right: { value: a } })],
      ['field on the right', rule({ op: 'in', left: { field: UNIT }, right: [{ field: HOME }] })],
      ['variable', rule({ op: 'eq', left: { field: UNIT }, right: { var: 'user.id' } })],
      ['not flagged', rule(inIds(HOME, [a]))],
      ['a user field', rule(inIds(USER, [a]))],
      ['not a uuid', rule({ op: 'in', left: { field: UNIT }, right: [{ value: 'x' }] })],
      [
        'or with another condition',
        rule({
          op: 'or',
          args: [inIds(UNIT, [a]), { op: 'eq', left: { field: CHOICE }, right: { value: 'todo' } }],
        }),
      ],
      ['or of two fields', rule({ op: 'or', args: [inIds(UNIT, [a]), inIds(HOME, [b])] })],
      ['empty or', rule({ op: 'or', args: [] })],
      ['nested under or', rule({ op: 'or', args: [{ op: 'and', args: [inIds(UNIT, [a])] }] })],
      ['and under not', rule({ op: 'not', arg: { op: 'and', args: [inIds(UNIT, [a])] } })],
    ];
    for (const [name, r] of cases) expect(scopeStepOf(type, r), name).toBeNull();
    vi.stubEnv('RECORD_INDEX', 'off');
    try {
      expect(scopeStepOf(type, rule(inIds(UNIT, [a])))).toBeNull();
    } finally {
      vi.stubEnv('RECORD_INDEX', '');
    }
  });
});

describe.each(STORAGES)('statements and rows of a scoped read on %s storage', (storage) => {
  const schema: SchemaView = scopeSchema();
  const type: RecordTypeDef = typeIn(schema, storage);
  const UNIT = fieldId(type, 'unit');
  const NUMBER = fieldId(type, 'number');
  const CHOICE = fieldId(type, 'choice');
  const inScope = newId();
  const outOfScope = [newId(), newId(), newId()];
  let tenant: TestTenant;

  /** Writes `count` live records with plain SQL, unit `unit`, and their unit entries. */
  async function insert(count: number, unit: string): Promise<void> {
    const { records, index } = await recordTablesOf(getTenantDb(tenant.tenantId));
    const ids = Array.from({ length: count }, () => newId());
    const table = storage === 'json' ? records : `tenant."${type.table}"`;
    // The unit in `data` (json) or in the typed column `c_uuid` (table), as the store keeps it.
    const [columns, select, extra] =
      storage === 'json'
        ? ['data', 'jsonb_build_object($5::text, $4::text, $6::text, r.i)', [UNIT, NUMBER]]
        : ['c_uuid, c_numeric', '$4::uuid, r.i', []];
    await asMigrator(
      tenant,
      `insert into ${table} (tenant_id, id, type_id, ${columns})
       select $1::uuid, r.id, $2::uuid, ${select}
         from unnest($3::uuid[]) with ordinality as r(id, i)`,
      [tenant.tenantId, type.id, ids, unit, ...extra],
    );
    const field = type.fields.find((f) => f.id === UNIT);
    if (!field) throw new Error('no unit field');
    await asMigrator(
      tenant,
      `insert into ${index} (tenant_id, type_id, record_id, field_id, v_id)
       select r.tenant_id, r.type_id, r.id, $3::uuid, ${indexValueSql(type, field)}
         from ${table} r where r.tenant_id = $1::uuid and r.type_id = $2::uuid
          and r.id = any($4::uuid[])`,
      [tenant.tenantId, type.id, UNIT, ids],
    );
    // Fresh statistics of the parts this tenant uses, as autovacuum would soon take them.
    const parts = await asMigrator<{ part: string }>(
      tenant,
      `select distinct tableoid::regclass::text as part from ${table} where tenant_id = $1::uuid
       union select distinct tableoid::regclass::text from ${index} where tenant_id = $1::uuid`,
      [tenant.tenantId],
    );
    for (const { part } of parts) await asMigrator(tenant, `analyze ${part}`);
  }

  beforeAll(async () => {
    // The statements on the record index, which only the types of the shared record table have.
    tenant = await createTestTenant({ placement: 'shared' });
    await insert(20, inScope);
    for (const unit of outOfScope) await insert(2_000, unit);
    await setReady(tenant, type, [UNIT], true);
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const scopedRule = (ids: readonly string[]): AccessRule => ({
    allow: true,
    when: expr(inIds(UNIT, ids)),
  });
  /** The statements one `list` sent, and its page. */
  async function sentBy(
    read: AccessRule,
    q: Omit<ListQuery, 'typeId'> = {},
    view: SchemaView = schema,
  ): Promise<{ sent: Sent[]; rows: string[] }> {
    const sent: Sent[] = [];
    const store = createRecordStore({
      db: recording(getTenantDb(tenant.tenantId), sent),
      schema: view,
      policy: readPolicy(typeIn(view, storage), read),
      actor: { userId: newId(), staffId: null, requestId: 'test.scope-index' },
      actorOrgUnitId: null,
    });
    const page = await store.list({ typeId: type.id, limit: 50, ...q });
    return { sent, rows: page.rows.map((r) => r.id) };
  }

  it('binds the ids once, as one uuid[] parameter, never in the text, bound to tenant, type and field', async () => {
    const ids = padded([inScope], 10_000);
    const { sent, rows } = await sentBy(scopedRule(ids));
    expect(rows).toHaveLength(20);
    // The settings, the state rows, the probe and the lookup.
    expect(sent).toHaveLength(4);
    const [, , probe, lookup] = sent as [Sent, Sent, Sent, Sent];
    expect(probe.text).toContain('as plan_0');
    expect(lookup.text).toContain('plan_probe');
    for (const s of [probe, lookup]) {
      const arrays = s.params.filter((p) => Array.isArray(p));
      expect(arrays).toEqual([ids]);
      for (const id of [inScope, ids[9_999] as string]) expect(s.text).not.toContain(id);
      expect(s.text).toMatch(
        /i\.tenant_id = \$\d+::uuid and i\.type_id = \$1::uuid and i\.field_id = \$\d+::uuid and i\.v_id is not null and i\.v_id = any\(\$\d+::uuid\[\]\)/,
      );
      expect(s.params).toContain(tenant.tenantId);
      expect(s.params).toContain(UNIT);
    }
    // The probe carries no read condition; the lookup carries it once, with its own parameters.
    expect(probe.params.length).toBeLessThan(10);
    expect(lookup.params.length).toBeLessThanOrEqual(10_000 + 10);
  });

  it('a read without such a scope sends the statements of before', async () => {
    // K3's own read condition: `ne` on a choice field. No filter: the settings and the page.
    const ne: AccessRule = {
      allow: true,
      when: expr({ op: 'ne', left: { field: CHOICE }, right: { value: 'done' } }),
    };
    const plain = await sentBy(ne);
    expect(plain.sent).toHaveLength(2);
    expect(plain.sent.some((s) => s.text.includes('record_index_fields'))).toBe(false);
    // A filter on the flagged unit field: the settings, the state rows, the lookup; no probe.
    const filtered = await sentBy(ne, {
      filter: expr({ op: 'eq', left: { field: UNIT }, right: { value: inScope } }),
    });
    expect(filtered.sent).toHaveLength(3);
    expect(filtered.sent.some((s) => s.text.includes('as plan_0'))).toBe(false);
    expect(filtered.rows).toHaveLength(20);
    // The scope over a field that is not flagged: as without a scope.
    const unflagged = await sentBy(scopedRule([inScope]), {}, scopeSchema(false));
    expect(unflagged.sent).toHaveLength(2);
    expect(unflagged.rows).toHaveLength(20);
  });

  it('a scoped lookup finds its entries through the v_id index, as many whatever the records out of scope', async () => {
    /** Per statement after the settings and the state rows: the index names and the entries read. */
    const plansOf = async (): Promise<{ names: string[]; entries: number }[]> => {
      const { sent } = await sentBy(scopedRule([inScope]));
      const out: { names: string[]; entries: number }[] = [];
      for (const s of sent.slice(2)) {
        const [plan] = await getTenantDb(tenant.tenantId).read((tx) =>
          tx.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
            `explain (analyze, format json) ${s.text}`,
            [...s.params],
          ),
        );
        const seen = { names: [] as string[], entries: 0 };
        const walk = (node: PlanNode): void => {
          if (typeof node['Index Name'] === 'string') seen.names.push(node['Index Name']);
          // Rows read from the index table: returned, and removed by a filter or a recheck.
          if (
            typeof node['Relation Name'] === 'string' &&
            node['Relation Name'].includes('index')
          ) {
            const read =
              Number(node['Actual Rows'] ?? 0) +
              Number(node['Rows Removed by Filter'] ?? 0) +
              Number(node['Rows Removed by Index Recheck'] ?? 0);
            seen.entries += read * Number(node['Actual Loops'] ?? 1);
          }
          for (const child of node.Plans ?? []) walk(child);
        };
        const doc = plan?.['QUERY PLAN'][0];
        if (!doc) throw new Error('explain returned no plan');
        walk(doc.Plan);
        out.push(seen);
      }
      return out;
    };
    resetIndexPlanCounts();
    const before = await plansOf();
    expect(indexPlanCounts().lookup).toBe(1);
    // The probe and the lookup: each reads the 20 entries of the scope through the v_id index.
    expect(before).toHaveLength(2);
    for (const statement of before) {
      expect(statement.names.some((n) => n.includes('v_id'))).toBe(true);
      expect(statement.entries).toBe(20);
    }
    // Four times as many records out of scope (6,000, then 24,000): the same entries are read.
    for (const unit of outOfScope) await insert(6_000, unit);
    const after = await plansOf();
    expect(after.map((p) => p.entries)).toEqual([20, 20]);
    for (const statement of after) {
      expect(statement.names.some((n) => n.includes('v_id'))).toBe(true);
    }
  });
});
