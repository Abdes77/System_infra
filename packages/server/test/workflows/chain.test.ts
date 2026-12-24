// Chain depth (docs/design/part-08.md 2.33, 2.40; step T08ES05): a record written by a step carries
// the step run's command id in its history row, and the run that owns that command id gives the
// depth of the run the write starts. A workflow that updates its own trigger record runs at
// depths 1 to 5; the sixth start is not made and the day's `skipped_chain` rises by one. A
// person's save starts at depth 1 again.
import type { ConfigObject } from '@erp/config';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordRow, RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { MAX_RUN_DEPTH } from '../../src/workflows/runs.ts';
import { setStepRuntime, setTriggerRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  NAME,
  PROBABILITY,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

/** A service role that reads and updates deals. */
const BOT_ROLE = '0190f300-0000-7000-8000-00000000e601';
const STEP = newId();
const BUMP = newId();
const objects: ConfigObject[] = [
  {
    id: BOT_ROLE,
    kind: 'role',
    key: 'x_wf_chain_bot',
    rev: 1,
    body: {
      name: { en: 'Chain bot' },
      grants: {},
      rules: { [DEAL]: { read: { allow: true }, update: { allow: true } } },
    },
  } as ConfigObject,
  {
    id: BUMP,
    kind: 'workflow',
    key: 'x_wf_chain_bump',
    rev: 1,
    body: {
      name: { en: 'Bump' },
      enabled: true,
      trigger: { kind: 'record', typeId: DEAL, on: ['updated'] },
      runAs: { kind: 'role', roleId: BOT_ROLE },
      start: STEP,
      steps: [
        {
          id: STEP,
          type: 'updateRecord',
          target: { kind: 'trigger' },
          values: { [PROBABILITY]: { formula: 'probability + 1' } },
        },
      ],
    },
  } as ConfigObject,
];

let ws: Workspace;
let sales: RecordStore;

beforeAll(async () => {
  ws = await crmWorkspace('standard', objects);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true });
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  setTriggerRuntime(runtimeReader());
  sales = (
    await principalOf(
      ws.db,
      { kind: 'user', userId: ws.members.sales.userId, roleId: null },
      'wf-chain-test',
    )
  ).store;
}, 60_000);

afterAll(async () => {
  setStepRuntime(null);
  setTriggerRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

const asOwner = <T>(fn: (tx: SqlRunner & { tenantId: string }) => Promise<T>): Promise<T> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ tenantId: ws.tenantId, query: (sql, params) => c.query(sql, params) });
    await c.query('commit');
    return out;
  });

/** The runs of a record: version that started it, depth, status, who started it. */
const runsOf = (recordId: string) =>
  asOwner(async (tx) =>
    (
      await tx.query(
        `select record_version, depth, status, started_by::text as started_by
           from tenant.workflow_runs where tenant_id = $1::uuid and record_id = $2::uuid
          order by record_version`,
        [tx.tenantId, recordId],
      )
    ).map((r) => ({
      version: Number(r.record_version),
      depth: Number(r.depth),
      status: r.status as string,
      startedBy: (r.started_by as string | null) ?? null,
    })),
  );

const skippedChain = () =>
  asOwner(async (tx) => {
    const [row] = await tx.query(
      `select coalesce(sum(skipped_chain), 0)::int as n from tenant.workflow_usage
        where tenant_id = $1::uuid`,
      [tx.tenantId],
    );
    return Number(row?.n ?? 0);
  });

const read = async (id: string): Promise<RecordRow> => {
  const row = await sales.get(DEAL, id);
  if (!row) throw new Error('the deal is gone');
  return row;
};

describe('chain depth', () => {
  it('a workflow that updates its own trigger record runs at depths 1 to 5; the sixth start is skipped', async () => {
    const created = await sales.create(DEAL, {
      values: { [NAME]: 'Chain', [STAGE]: 'lead', [PROBABILITY]: 0 } as Parameters<
        RecordStore['create']
      >[1]['values'],
    });
    const before = await skippedChain();
    // The person's save: version 2, the first run.
    const saved = await sales.update(DEAL, created.id, {
      expectedVersion: created.version,
      values: { [PROBABILITY]: 10 } as Parameters<RecordStore['update']>[2]['values'],
    });
    await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
    const runs = await runsOf(created.id);
    expect(runs.map((r) => r.depth)).toEqual([1, 2, 3, 4, 5]);
    expect(MAX_RUN_DEPTH).toBe(5);
    expect(runs.map((r) => r.version)).toEqual([2, 3, 4, 5, 6]);
    expect(runs.every((r) => r.status === 'done')).toBe(true);
    // The person's save names them; the steps' saves name no one (a service role writes).
    expect(runs[0]?.startedBy).toBe(ws.members.sales.userId);
    expect(runs.slice(1).every((r) => r.startedBy === null)).toBe(true);
    // Five steps wrote five versions; the write of the fifth starts nothing.
    const after = await read(created.id);
    expect(after.version).toBe(saved.version + 5);
    expect(after.values[PROBABILITY]).toBe(15);
    expect(await skippedChain()).toBe(before + 1);
  }, 50_000);

  it("a person's save starts at depth 1", async () => {
    const created = await sales.create(DEAL, {
      values: { [NAME]: 'Again', [STAGE]: 'lead', [PROBABILITY]: 0 } as Parameters<
        RecordStore['create']
      >[1]['values'],
    });
    await sales.update(DEAL, created.id, {
      expectedVersion: created.version,
      values: { [PROBABILITY]: 1 } as Parameters<RecordStore['update']>[2]['values'],
    });
    await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
    const chained = await read(created.id);
    // A second save by the person, after the chain ended: a new chain from depth 1.
    await sales.update(DEAL, created.id, {
      expectedVersion: chained.version,
      values: { [STAGE]: 'won' } as Parameters<RecordStore['update']>[2]['values'],
    });
    await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
    const runs = await runsOf(created.id);
    const second = runs.filter((r) => r.version > chained.version);
    expect(second[0]).toMatchObject({ version: chained.version + 1, depth: 1 });
    expect(second[0]?.startedBy).toBe(ws.members.sales.userId);
    expect(second.map((r) => r.depth)).toEqual([1, 2, 3, 4, 5]);
  }, 50_000);
});
