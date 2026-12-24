// A list reads its records once, whatever the planner expects (records.md §6.2; track "keeper's
// repairs 5"). In a workspace that is not in the planner's statistics yet (new, or just filled by
// an import) PostgreSQL expects one record on every side of a join: as `r.id in (<page>)` the page
// query ran again for every record of the tenant, and the candidates of an index plan were compared
// with every record. Here every statement of `list` is run again under `explain (analyze)` with the
// joins that hide it switched off, so the planner has only the bad plan left if the statement
// allows one, and the rows each plan node handled are counted.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AccessPolicy,
  createRecordStore,
  type ListQuery,
  type RecordTypeDef,
  type SchemaView,
} from '../src/index.ts';
import { indexPlanCounts, resetIndexPlanCounts } from '../src/store/index-plan.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';
import { fieldId, STORAGES, sampleType, valuesById } from './contract/support.ts';

const COUNT = 300;
const LIMIT = 40;
const actor = { userId: newId(), staffId: null, requestId: 'test.list-one-read' };
const PARENT = newId();
const RARE = newId();

// `seqscan`: a table of a few pages is read whole for each id, which is cheap there and says nothing
// about a large one.
const SETTINGS = ['hashjoin', 'mergejoin', 'material', 'memoize', 'hashagg', 'sort', 'seqscan']
  .map((s) => `set_config('enable_${s}', 'off', true)`)
  .join(', ');

interface PlanNode {
  'Node Type': string;
  'Actual Rows': number;
  'Actual Loops': number;
  'Rows Removed by Filter'?: number;
  'Rows Removed by Join Filter'?: number;
  Plans?: PlanNode[];
}
/** The most rows one node of the plan handled over all its loops, kept or thrown away. */
function mostRows(node: PlanNode): number {
  const each =
    node['Actual Rows'] +
    (node['Rows Removed by Filter'] ?? 0) +
    (node['Rows Removed by Join Filter'] ?? 0);
  return Math.max(each * node['Actual Loops'], ...(node.Plans ?? []).map(mostRows));
}

/** A handle that also explains each statement that reads a page, and keeps the row counts. */
function explaining(db: TenantDb): { db: TenantDb; rows: number[] } {
  const rows: number[] = [];
  return {
    rows,
    db: {
      tenantId: db.tenantId,
      read: (fn) =>
        db.read((tx) =>
          fn({
            tenantId: tx.tenantId,
            query: async (text, params = []) => {
              if (/plan_pos/.test(text) || / limit \$\d+\)/.test(text)) {
                await tx.query(`select ${SETTINGS}`);
                const [row] = await tx.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
                  `explain (analyze, format json) ${text}`,
                  params,
                );
                for (const { Plan } of row?.['QUERY PLAN'] ?? []) rows.push(mostRows(Plan));
              }
              return tx.query(text, params);
            },
          }),
        ),
    },
  };
}

const flagged: SchemaView = {
  types: sampleSchema().types.map((t) => ({
    ...t,
    fields: t.fields.map((f) => ({ ...f, indexed: true })),
  })),
};

describe.each(STORAGES)('list reads its records once, on %s storage', (storage) => {
  const type: RecordTypeDef = sampleType(storage);
  const f = (key: string) => fieldId(type, key);
  const policy: AccessPolicy = {
    types: {
      [type.id]: {
        // Reads every record but every tenth, so the read condition is part of the statement.
        read: {
          allow: true,
          when: {
            v: 1,
            root: { op: 'ne', left: { field: f('text') }, right: { value: 'closed' } },
          },
        },
        create: { allow: false },
        update: { allow: false },
        delete: { allow: false },
        hidden: [],
        readonly: [],
      },
    },
  };
  let tenant: TestTenant;
  let db: TenantDb;

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    vi.stubEnv('SAMPLE_FORCE_INDEXED', '1');
    try {
      for (let i = 0; i < COUNT; i++) {
        await insertRawRecord(
          db,
          type.id,
          valuesById(type, {
            text: i % 10 === 0 ? 'closed' : 'open',
            number: (i * 7) % COUNT,
            reference: i === 5 ? RARE : PARENT,
          }),
        );
      }
    } finally {
      vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
    }
  }, 60_000);
  afterAll(async () => {
    vi.unstubAllEnvs();
    await purgeTenant(tenant.tenantId);
  });

  const parentIs = (value: string): ListQuery['filter'] => ({
    v: 1,
    root: { op: 'eq', left: { field: f('reference') }, right: { value } },
  });
  const byNumber: ListQuery['sort'] = [{ field: f('number'), dir: 'desc' }];
  const CASES: [string, Omit<ListQuery, 'typeId'>, string, number][] = [
    ['a filter that one record meets', { filter: parentIs(RARE) }, 'lookup', 1],
    ['a filter that most records meet', { filter: parentIs(PARENT) }, 'lookup', LIMIT],
    ['no filter', {}, 'scan', LIMIT],
    ['a sort', { sort: byNumber }, 'walk1', LIMIT],
    ['a filter and a sort', { filter: parentIs(PARENT), sort: byNumber }, 'lookup', LIMIT],
  ];

  describe.each(['off', ''])('with RECORD_INDEX=%s', (index) => {
    it.each(CASES)('%s', async (_name, query, path, rows) => {
      vi.stubEnv('RECORD_INDEX', index);
      resetIndexPlanCounts();
      const seen = explaining(db);
      const store = createRecordStore({ db: seen.db, schema: flagged, policy, actor });
      const got = await store.list({ typeId: type.id, limit: LIMIT, ...query });
      expect(got.rows).toHaveLength(rows);
      expect(indexPlanCounts()).toMatchObject({ [index === 'off' ? 'scan' : path]: 1 });
      expect(seen.rows).toHaveLength(1);
      // One pass over the tenant's records is COUNT rows; run again per record it is many times it.
      expect(seen.rows[0]).toBeLessThanOrEqual(2 * COUNT);
    });
  });
});
