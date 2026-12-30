// Review of step TPERFS02b by TPERFS03 (docs/REQUIREMENTS.md section 12): scoped reads through
// the record index, on both storage settings, in the tenant's own record layout (`pnpm
// test:legacy` runs the file on the legacy one). Each case compares every page with the same
// `list` under `RECORD_INDEX=off`:
// - the id lists of the brief's item 2: repeated ids (two roles with the same scope), a null
//   entry, ids in capitals, ids that are no unit of the tenant or a unit of another tenant, an
//   empty scope and more than 200 ids, through the lookup and the walk;
// - item 3: wrong entries in the index (a record out of scope entered under a unit in scope,
//   entries of records that do not exist) never add a row, and every statement binds each read of
//   the index table to the tenant, the type and the field; the probe returns counts only;
// - item 4: a record changed, cleared or deleted by a write committed between the probe and the
//   page statement (`db.read` runs at READ COMMITTED) gives the rows of the scan after the write.
import type { TenantDb, TenantReadTx, TestTenant } from '@erp/db';
import { getTenantDb } from '@erp/db';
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
  type RecordRow,
  type RecordStore,
} from '../../src/index.ts';
import { indexValueSql } from '../../src/store/index-entries.ts';
import {
  type IndexPlanCounts,
  indexPlanCounts,
  resetIndexPlanCounts,
  resetIndexPlanLimits,
  setIndexPlanLimits,
} from '../../src/store/index-plan.ts';
import { systemPolicy } from '../../src/system.ts';
import { recordTablesOf } from '../../src/testing.ts';
import {
  asMigrator,
  expr,
  fieldId,
  idsOf,
  inIds,
  pagesOf,
  readPolicy,
  STORAGES,
  scopeSchema,
  setReady,
  storeOf,
  typeIn,
  unitIn,
} from '../scope-index/fixture.ts';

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

/** Lowered so that 40 records reach every path: one unit (10 entries) is no lookup, the walk is. */
const WALK_LIMITS = { lookupMax: 5, walkSizes: [4, 12] as [number, number], spreadFactor: 4 };
const COUNT = 40;

/** One statement a read sent, with its result rows. */
interface Seen {
  text: string;
  params: readonly unknown[];
  rows: Record<string, unknown>[];
}

/** `db` that records each statement and runs `after(text)` once it has returned. */
function intercepting(
  db: TenantDb,
  seen: Seen[],
  after: (text: string) => Promise<void> = async () => {},
): TenantDb {
  return {
    tenantId: db.tenantId,
    read: <T>(fn: (tx: TenantReadTx) => Promise<T>) =>
      db.read((tx) =>
        fn({
          tenantId: tx.tenantId,
          storage: tx.storage,
          query: (async (text: string, params: unknown[] = []) => {
            const rows = await tx.query(text, params);
            seen.push({ text, params, rows: rows as Record<string, unknown>[] });
            await after(text);
            return rows;
          }) as TenantReadTx['query'],
        }),
      ),
  };
}

afterEach(() => {
  resetIndexPlanLimits();
  resetIndexPlanCounts();
});

describe.each(STORAGES)('review of scoped reads on %s storage', (storage) => {
  const schema = scopeSchema();
  const type = typeIn(schema, storage);
  const UNIT = fieldId(type, 'unit');
  const NUMBER = fieldId(type, 'number');
  const TEXT = fieldId(type, 'text');
  let tenant: TestTenant;
  let other: TestTenant;
  let writer: RecordStore;
  let otherUnit: string;
  const units: string[] = [];
  const rows: RecordRow[] = [];

  beforeAll(async () => {
    // The lookups and walks of the record index, which only the types of the shared record table have.
    [tenant, other] = await Promise.all([
      createTestTenant({ placement: 'shared' }),
      createTestTenant({ placement: 'shared' }),
    ]);
    writer = storeOf(tenant, schema, systemPolicy());
    for (let i = 0; i < 4; i++) units.push(await unitIn(tenant));
    otherUnit = await unitIn(other);
    for (let start = 0; start < COUNT; start += 10) {
      const written = await Promise.all(
        Array.from({ length: 10 }, (_, k) => start + k).map((i) =>
          writer.create(type.id, {
            values: {
              [TEXT]: `r${String(i).padStart(2, '0')}`,
              // Ties on the sort, and some records without a sort value.
              ...(i % 10 === 9 ? {} : { [NUMBER]: i % 7 }),
              // Every ninth record has no unit.
              ...(i % 9 === 8 ? {} : { [UNIT]: units[i % 4] as string }),
            },
          }),
        ),
      );
      rows.push(...written);
    }
    // The other tenant holds records under its own unit, which a scope below also names.
    const otherWriter = storeOf(other, schema, systemPolicy());
    for (let i = 0; i < 4; i++) {
      await otherWriter.create(type.id, { values: { [UNIT]: otherUnit, [NUMBER]: i } });
    }
    await setReady(tenant, type, [UNIT, NUMBER], true);
    await setReady(other, type, [UNIT, NUMBER], true);
  }, 60_000);
  afterAll(async () => {
    await Promise.all([purgeTenant(tenant.tenantId), purgeTenant(other.tenantId)]);
  });

  const scoped = (root: ExprNode): AccessRule => ({ allow: true, when: expr(root) });

  /** Every page of `q` under `read`, with the index (under `limits`) and off; the counts. */
  async function agree(
    read: AccessRule,
    q: Omit<ListQuery, 'typeId'> = {},
    limits = {},
  ): Promise<{ counts: IndexPlanCounts; ids: string[] }> {
    const store = storeOf(tenant, schema, readPolicy(type, read));
    const query = { typeId: type.id, limit: 4, ...q };
    const scanned = await pagesOf(store, query, true);
    setIndexPlanLimits(limits);
    resetIndexPlanCounts();
    const indexed = await pagesOf(store, query);
    const counts = indexPlanCounts();
    resetIndexPlanLimits();
    expect(indexed).toEqual(scanned);
    return { counts, ids: idsOf(indexed) };
  }

  const byNumber = (dir: 'asc' | 'desc') => ({ sort: [{ field: NUMBER, dir }] });

  it('item 2: repeated, foreign and empty id lists agree with the scan; null and capital ids never compile', async () => {
    const [u0, u1, u2] = units as [string, string, string];
    const inOf = (values: (string | null)[]): ExprNode => ({
      op: 'in',
      left: { field: UNIT },
      right: values.map((value) => ({ value })),
    });
    // Two roles with the same scope: `or` of two `in` on the field, each id twice.
    const twice = scoped({ op: 'or', args: [inOf([u0, u1]), inOf([u1, u0])] });
    const looked = await agree(twice);
    expect(looked.counts.lookup).toBeGreaterThan(0);
    expect(looked.counts.scan).toBe(0);
    const walked = await agree(twice, byNumber('desc'), WALK_LIMITS);
    expect(walked.counts.walk2).toBeGreaterThan(0);
    expect(walked.ids).toHaveLength(
      rows.filter((r) => [u0, u1].includes(r.values[UNIT] as string)).length,
    );
    // More than 200 entries in chunks of distinct ids (as `in` must hold them), the first unit in
    // two chunks: the candidate list holds it twice.
    const chunk = (unit: string): ExprNode =>
      inOf([unit, ...Array.from({ length: 149 }, () => newId())]);
    const repeated = await agree(scoped({ op: 'or', args: [chunk(u0), chunk(u1), chunk(u0)] }));
    expect(repeated.counts.lookup).toBeGreaterThan(0);
    // Capitals: the condition does not compile, so no read happens with or without the index.
    const upper = storeOf(tenant, schema, readPolicy(type, scoped(inOf([u2.toUpperCase()]))));
    await expect(upper.list({ typeId: type.id })).rejects.toThrow('forbidden');
    // Ids that are no unit of the tenant, and another tenant's unit: nothing of theirs.
    const foreign = await agree(
      scoped(inOf([newId(), otherUnit, u2])),
      byNumber('asc'),
      WALK_LIMITS,
    );
    expect(foreign.ids.sort()).toEqual(
      rows
        .filter((r) => r.values[UNIT] === u2)
        .map((r) => r.id)
        .sort(),
    );
    const onlyForeign = await agree(scoped(inOf([otherUnit])));
    expect(onlyForeign.ids).toEqual([]);
    // A null entry: the condition does not compile either (`expandRoleVars` skips null ids).
    const nullEntry = storeOf(tenant, schema, readPolicy(type, scoped(inOf([u0, null]))));
    await expect(nullEntry.list({ typeId: type.id })).rejects.toThrow('forbidden');
    // An empty scope: answered as before, with no row.
    const empty = await agree(scoped({ op: 'or', args: [] }));
    expect(empty.ids).toEqual([]);
  });

  it('item 3: wrong entries in the index never add a row, and every index read is bound', async () => {
    const [u0, , , u3] = units as [string, string, string, string];
    const { index, records } = await recordTablesOf(getTenantDb(tenant.tenantId));
    const table = storage === 'json' ? records : `tenant."${type.table}"`;
    const outside = rows.filter((r) => r.values[UNIT] === u3).map((r) => r.id);
    const field = type.fields.find((f) => f.id === UNIT);
    if (!field || outside.length === 0) throw new Error('no record of the fourth unit');
    // The entries of the fourth unit's records say the first unit; entries of records that do
    // not exist say it too. The record rows are unchanged.
    await asMigrator(
      tenant,
      `update ${index} set v_id = $4::uuid
        where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid
          and record_id = any($5::uuid[])`,
      [tenant.tenantId, type.id, UNIT, u0, outside],
    );
    await asMigrator(
      tenant,
      `insert into ${index} (tenant_id, type_id, record_id, field_id, v_id)
       select $1::uuid, $2::uuid, x.id, $3::uuid, $4::uuid from unnest($5::uuid[]) as x(id)`,
      [tenant.tenantId, type.id, UNIT, u0, [newId(), newId()]],
    );
    try {
      const read = scoped(inIds(UNIT, [u0]));
      const looked = await agree(read);
      expect(looked.counts.lookup).toBeGreaterThan(0);
      for (const id of outside) expect(looked.ids).not.toContain(id);
      const walked = await agree(
        read,
        { ...byNumber('asc'), limit: 2 },
        { ...WALK_LIMITS, lookupMax: 1 },
      );
      expect(walked.counts.walk2).toBeGreaterThan(0);
      for (const id of outside) expect(walked.ids).not.toContain(id);

      // The statements of a scoped lookup and of a scoped walk.
      for (const [q, limits] of [
        [{}, {}],
        [
          { ...byNumber('desc'), limit: 2 },
          { ...WALK_LIMITS, lookupMax: 1 },
        ],
      ] as const) {
        const seen: Seen[] = [];
        const store = createRecordStore({
          db: intercepting(getTenantDb(tenant.tenantId), seen),
          schema,
          policy: readPolicy(type, read),
          actor: { userId: newId(), staffId: null, requestId: 'test.scope-index-review' },
          actorOrgUnitId: null,
        });
        setIndexPlanLimits(limits);
        await store.list({ typeId: type.id, limit: 4, ...q });
        resetIndexPlanLimits();
        // The lookup, or the walk through `streamWalkStatement`, was among them.
        expect(seen.some((x) => x.text.includes('sort' in q ? 'plan_stream' : 'plan_probe'))).toBe(
          true,
        );
        const reads = seen.filter((s) => s.text.includes(`${index} i`));
        expect(reads.length).toBeGreaterThan(0);
        for (const s of reads) {
          // Each read of the index table names the tenant, the type and a field, by parameter.
          const named = s.text.split(`${index} i where `).slice(1);
          expect(named).toHaveLength(s.text.split(`${index} i`).length - 1);
          for (const after of named) {
            const m = after.match(
              /^i\.tenant_id = \$(\d+)::uuid and i\.type_id = \$1::uuid and i\.field_id = \$(\d+)::uuid/,
            );
            expect(m, after.slice(0, 120)).not.toBeNull();
            expect(s.params[Number(m?.[1]) - 1]).toBe(tenant.tenantId);
            expect([UNIT, NUMBER]).toContain(s.params[Number(m?.[2]) - 1]);
          }
          expect(s.text).not.toContain(u0);
        }
        // The probe returns counts, never an id.
        for (const s of seen.filter((x) => x.text.includes(' as plan_0'))) {
          for (const row of s.rows) {
            for (const [key, value] of Object.entries(row)) {
              expect(key).toMatch(/^plan_\d+$/);
              expect(typeof value).toBe('number');
            }
          }
        }
      }
    } finally {
      // The entries as the store writes them again.
      await asMigrator(
        tenant,
        `delete from ${index} i where i.tenant_id = $1::uuid and i.type_id = $2::uuid
           and i.field_id = $3::uuid
           and not exists (select 1 from ${table} r
                            where r.tenant_id = $1::uuid and r.id = i.record_id)`,
        [tenant.tenantId, type.id, UNIT],
      );
      await asMigrator(
        tenant,
        `update ${index} i set v_id = (select ${indexValueSql(type, field)}
            from ${table} r
           where r.tenant_id = $1::uuid and r.id = i.record_id)
          where i.tenant_id = $1::uuid and i.type_id = $2::uuid and i.field_id = $3::uuid`,
        [tenant.tenantId, type.id, UNIT],
      );
    }
    // Restored: the lookup agrees and sees the fourth unit's records under their own unit.
    const back = await agree(scoped(inIds(UNIT, [u3])));
    expect(back.ids.sort()).toEqual([...outside].sort());
  });

  it('item 4: a write committed between the probe and the page statement', async () => {
    const [u0, u1] = units as [string, string];
    const read = scoped(inIds(UNIT, [u0]));
    const current = (id: string) => rows.find((r) => r.id === id) as RecordRow;
    const replace = (next: RecordRow) => {
      rows[rows.findIndex((r) => r.id === next.id)] = next;
    };
    const writes: [string, () => Promise<void>][] = [
      [
        'a record moved into the scope',
        async () => {
          const row = rows.find((r) => r.values[UNIT] === u1) as RecordRow;
          replace(
            await writer.update(type.id, row.id, {
              expectedVersion: row.version,
              values: { [UNIT]: u0 },
            }),
          );
        },
      ],
      [
        'a record moved out of the scope',
        async () => {
          const row = rows.find((r) => r.values[UNIT] === u0) as RecordRow;
          replace(
            await writer.update(type.id, row.id, {
              expectedVersion: row.version,
              values: { [UNIT]: u1 },
            }),
          );
        },
      ],
      [
        'a record cleared',
        async () => {
          const row = rows.find((r) => r.values[UNIT] === u0) as RecordRow;
          replace(
            await writer.update(type.id, row.id, {
              expectedVersion: row.version,
              values: { [UNIT]: null },
            }),
          );
        },
      ],
      [
        'a record deleted',
        async () => {
          const row = rows.find((r) => r.values[UNIT] === u0) as RecordRow;
          await writer.remove(type.id, row.id, { expectedVersion: current(row.id).version });
          rows.splice(rows.indexOf(row), 1);
        },
      ],
    ];
    for (const [name, write] of writes) {
      for (const [q, limits] of [
        [{}, {}],
        [byNumber('asc'), { ...WALK_LIMITS, lookupMax: 1 }],
      ] as const) {
        let done = false;
        const store = createRecordStore({
          db: intercepting(getTenantDb(tenant.tenantId), [], async (text) => {
            if (done || !text.includes(' as plan_0')) return;
            done = true;
            await write();
          }),
          schema,
          policy: readPolicy(type, read),
          actor: { userId: newId(), staffId: null, requestId: 'test.scope-index-review' },
          actorOrgUnitId: null,
        });
        setIndexPlanLimits(limits);
        const page = await store.list({ typeId: type.id, limit: 50, ...q });
        resetIndexPlanLimits();
        expect(done, name).toBe(true);
        const after = await pagesOf(
          storeOf(tenant, schema, readPolicy(type, read)),
          {
            typeId: type.id,
            limit: 50,
            ...q,
          },
          true,
        );
        expect(page.rows, `${name} ${JSON.stringify(q)}`).toEqual(after[0]?.rows);
      }
    }
  });
});
