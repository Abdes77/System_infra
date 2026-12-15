// A rule at the parameter bound stays cheap to plan (T12C CI repair; docs/DECISIONS.md). Since
// the split layout (T02B), a `json` type is read from `tenant.records_v2`, 32 hash parts pruned
// by the row policy only when the statement starts: the planner copies the read condition into
// the plan of every part, and a parallel plan copies that plan to shared memory. With a field
// `in` compiled as one equality per entry, a rule at `ACCESS_PARAMS_MAX` planned for 3.5 s and
// more, and its parallel plan needed 295 MB to 570 MB of shared memory (CI: "could not resize
// shared memory segment"). Now a field against constants is one `= any` per `in` node, its array
// a scalar subquery from `SHARED_LIST_MIN` entries: the same parameters, one by one, in the same
// order, so the bound and every row it allows are unchanged (via-read.test.ts proves the rows).
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AccessRule, Expr } from '../../src/index.ts';
import { compileExpr, SHARED_LIST_MIN } from '../../src/sql/compile.ts';
import { fieldSql } from '../../src/sql/field-sql.ts';
import { ACCESS_PARAMS_MAX, compileRule } from '../../src/store/condition.ts';
import { tableOf } from '../../src/store/get.ts';
import { systemPolicy } from '../../src/system.ts';
import { byId, f, manyParams, STORAGES, storeOf, typeIn, USER, viaSchema } from './support.ts';

/** Planning a statement at the bound over every part took 1.6 s to 3.5 s before the repair. */
const PLANNING_MS_MAX = 1_000;
/** Its plan, shown with every part, was 39 MB as JSON before the repair; now under 1 MB. */
const PLAN_BYTES_MAX = 4_000_000;
/** One equality per entry wrote about 75 bytes per parameter; a list entry about 14. */
const SQL_BYTES_PER_PARAM_MAX = 25;

describe.each(STORAGES)('a rule at the parameter bound, %s storage', (storage) => {
  const schema = viaSchema();
  const contact = typeIn(schema, storage);
  const text = f(contact, 'text');
  let tenant: TestTenant;
  let db: TenantDb;
  /** Record ids by their `text`. */
  const ids: Record<string, string> = {};
  /** The texts of the records among `found`, sorted. */
  const textsOf = (found: { id: string }[]) =>
    Object.entries(ids)
      .filter(([, id]) => found.some((r) => r.id === id))
      .map(([t]) => t)
      .sort();
  const ctx = () => ({
    db,
    schema,
    policy: { types: {} },
    actor: { userId: USER, staffId: null, requestId: 'test.via' },
    now: () => new Date(0),
  });

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const sys = storeOf(db, schema, systemPolicy());
    for (const t of ['C1', 'C2', 'C5', 'C7'])
      ids[t] = (await sys.create(contact.id, { values: byId(contact, { text: t }) })).id;
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  /** The statement of a scan of the contact type under `read`, built in the running transaction. */
  const statement = (read: AccessRule) => {
    const params: unknown[] = [contact.id];
    const condition = compileRule(ctx(), contact, read)?.condition?.(params);
    if (!condition) throw new Error('the rule does not compile');
    const sql =
      `select r.id from ${tableOf(contact)} r ` +
      `where r.type_id = $1::uuid and r.deleted_at is null and ${condition}`;
    return { sql, params, condition };
  };

  it('compiles to one array test per in node, with every value still its own parameter', async () => {
    const at: AccessRule = { allow: true, when: manyParams(text, ACCESS_PARAMS_MAX, ['C1', 'C5']) };
    const { params, condition } = await db.read(async () => statement(at));
    expect(params).toHaveLength(1 + ACCESS_PARAMS_MAX);
    expect(params.slice(1, 3)).toEqual(['C1', 'C5']);
    // 100 `in` nodes of 200 entries (support.ts `manyParams`): 100 array tests, no `or` per value.
    expect(condition.match(/ = any\(\(select array\[/g)).toHaveLength(ACCESS_PARAMS_MAX / 200);
    expect(condition.match(/\$\d+::text/g)).toHaveLength(ACCESS_PARAMS_MAX);
    expect(condition).not.toMatch(/::text\) is true\) or/);
    expect(condition.length).toBeLessThan(ACCESS_PARAMS_MAX * SQL_BYTES_PER_PARAM_MAX);
  });

  it('plans within budget over every part of the table and reads the same rows', async () => {
    const at: AccessRule = { allow: true, when: manyParams(text, ACCESS_PARAMS_MAX, ['C1', 'C5']) };
    const { plan, rows } = await db.read(async (tx) => {
      const { sql, params } = statement(at);
      const rows = await tx.query<{ id: string }>(sql, params);
      // Every part in the plan, as a parallel plan hands it to its workers.
      await tx.query('set local enable_partition_pruning = off');
      const [explained] = await tx.query<{ 'QUERY PLAN': unknown }>(
        `explain (verbose, summary, format json) ${sql}`,
        params,
      );
      return { plan: explained?.['QUERY PLAN'], rows };
    });
    expect(textsOf(rows)).toEqual(['C1', 'C5']);
    const planning = (plan as { 'Planning Time': number }[])[0]?.['Planning Time'];
    expect(planning).toBeLessThan(PLANNING_MS_MAX);
    expect(JSON.stringify(plan).length).toBeLessThan(PLAN_BYTES_MAX);
  });

  it('an in node means the same below and from SHARED_LIST_MIN entries, nulls and fields included', async () => {
    const node = (values: (string | null)[], withField: boolean): Expr =>
      ({
        v: 1,
        root: {
          op: 'in',
          left: { field: text },
          right: [
            // A missing page variable is a null entry (records.md §4.2), which never matches.
            ...values.map((value) => (value === null ? { var: 'page.missing' } : { value })),
            ...(withField ? [{ field: text }] : []),
          ],
        },
      }) as Expr;
    const filler = (n: number) => Array.from({ length: n }, (_, i) => `none-${i}`);
    const cases: [string, Expr, string[]][] = [
      ['two', node(['C1', 'C5'], false), ['C1', 'C5']],
      ['below', node(['C7', null, ...filler(SHARED_LIST_MIN - 3)], false), ['C7']],
      ['at', node(['C2', null, ...filler(SHARED_LIST_MIN - 1)], false), ['C2']],
      ['field', node(['C1', ...filler(SHARED_LIST_MIN)], true), ['C1', 'C2', 'C5', 'C7']],
      ['only nulls', node([null, null], false), []],
    ];
    for (const [name, expr, want] of cases) {
      const got = await db.read(async (tx) => {
        const { sql, params } = compileExpr(
          expr,
          (ref) => fieldSql(contact, ref),
          { user: { id: USER }, now: new Date(0).toISOString() },
          { firstParam: 2 },
        );
        expect(sql.includes('(select array['), name).toBe(name === 'at' || name === 'field');
        const found = await tx.query<{ id: string }>(
          `select r.id from ${tableOf(contact)} r where r.type_id = $1::uuid and ${sql}`,
          [contact.id, ...params],
        );
        return textsOf(found);
      });
      expect(got, name).toEqual(want);
    }
  });
});
