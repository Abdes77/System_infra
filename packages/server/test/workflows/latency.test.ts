// KW4 of the workflow engine (docs/design/part-08.md section 9; step T08ES14): the time from a
// record save to the first step of the run it starts finished, with the job worker running in the
// test process (`startWorker` of `@erp/jobs`, as `tools/kpi/jobs-worker.ts` and `pnpm worker`
// start one: client role, queues `interactive` and `automation`, dispatching). The worker works a
// scratch queue of the tenant's database and dispatches this tenant's pointers only, so the jobs of
// other test files running at the same time are never taken. A published workflow with a record
// trigger (`created`) and one `updateRecord` step; each save is a `records.create` through the API,
// timed from its answer until the step run row is `done` (polled every 20 ms).
//   - With `ERP_KW=1`: 100 saves; prints `KW4 p95=<ms> max=<ms> n=100`; p95 at most 3,000 ms.
//   - Without it (`pnpm verify`, which keeps heavy tests out): 3 saves, each reaching its first
//     step, in under 30 seconds, without a timing assertion.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { type ScratchQueue, scratchQueue, withConn } from '@erp/db/testing';
import { configureJobs, startWorker, type WorkerHandle } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  answer,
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

/** KW4's target: the 95th percentile of save to first step done, in milliseconds. */
const P95_MAX_MS = 3_000;
const POLL_MS = 20;
/** The longest one save may take to reach its first step before the test gives up on it. */
const GIVE_UP_MS = 20_000;

const WORKFLOW = newId();
const STEP = newId();
const BOT_ROLE = '0190f300-0000-7000-8000-00000000e142';
const objects: ConfigObject[] = [
  {
    id: BOT_ROLE,
    kind: 'role',
    key: 'x_wf_kw4_bot',
    rev: 1,
    body: {
      name: { en: 'KW4 bot' },
      grants: {},
      rules: { [DEAL]: { read: { allow: true }, update: { allow: true } } },
    },
  } as ConfigObject,
  {
    id: WORKFLOW,
    kind: 'workflow',
    key: 'x_wf_kw4_latency',
    rev: 1,
    body: {
      name: { en: 'Qualify on save' },
      enabled: true,
      trigger: { kind: 'record', typeId: DEAL, on: ['created'] },
      runAs: { kind: 'role', roleId: BOT_ROLE },
      start: STEP,
      steps: [
        {
          id: STEP,
          type: 'updateRecord',
          target: { kind: 'trigger' },
          values: { [PROBABILITY]: { formula: '10' } },
        },
      ],
    },
  } as ConfigObject,
];

let ws: Workspace;
let app: ReturnType<typeof testApp>;
let scratch: ScratchQueue | null = null;
let worker: WorkerHandle | null = null;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The tenant database the workspace lives in (`main`, or another under `pnpm test:split`). */
async function databaseOf(tenantId: string): Promise<string> {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query('select database_id::text as id from platform.tenants where id = $1::uuid', [tenantId]),
  );
  return String(row?.id ?? 'main');
}

/**
 * Saves `n` deals one after another through the API; for each, the milliseconds from the save's
 * answer until the first step run of the run it started is `done`.
 */
async function measure(n: number): Promise<number[]> {
  const client = app.as(ws.members.admin.session, ws.host);
  return withConn('migrator', 'tenant', async (c) => {
    await c.query(`select set_config('app.tenant_id', $1, false)`, [ws.tenantId]);
    const firstStepDone = async (recordId: string): Promise<boolean> => {
      const rows = await c.query(
        `select s.status from tenant.workflow_step_runs s
           join tenant.workflow_runs r on r.tenant_id = s.tenant_id and r.id = s.run_id
          where s.tenant_id = $1::uuid and r.workflow_id = $2::uuid and r.record_id = $3::uuid
            and s.step_id = $4::uuid`,
        [ws.tenantId, WORKFLOW, recordId, STEP],
      );
      return rows.some((r) => r.status === 'done');
    };
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const saved = await answer<{ id: string }>(
        client.call('records.create', {
          typeId: DEAL,
          values: { [NAME]: `Latency ${i + 1}`, [STAGE]: 'lead' },
        }),
      );
      const answeredAt = performance.now();
      expect(saved.status, JSON.stringify(saved.data)).toBe(200);
      while (!(await firstStepDone(saved.data.id))) {
        if (performance.now() - answeredAt > GIVE_UP_MS) {
          throw new Error(`save ${i + 1} did not reach its first step in ${GIVE_UP_MS} ms`);
        }
        await sleep(POLL_MS);
      }
      out.push(performance.now() - answeredAt);
    }
    return out;
  });
}

/** The value at fraction `p` of the sorted list (nearest rank). */
function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil(p * sorted.length));
  return sorted[rank - 1] as number;
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', objects);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true });
  // Made after the overrides; the engine's own readers first read this tenant after them too.
  app = testApp();
  resetJobs();
  registerServerJobs();
  const databaseId = await databaseOf(ws.tenantId);
  scratch = await scratchQueue({ databaseId });
  worker = await startWorker({
    role: 'client',
    kind: 'worker',
    queues: ['interactive', 'automation'],
    dispatch: true,
    build: null,
    schema: scratch.schema,
    databaseIds: [databaseId],
    tenantIds: [ws.tenantId],
    stopGraceMs: 3_000,
  });
}, 120_000);

afterAll(async () => {
  await worker?.stop();
  if (ws) {
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
      await c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
      if (worker) await c.query('delete from jobs.workers where id = $1::uuid', [worker.id]);
    });
  }
  await scratch?.drop();
  resetJobs();
}, 60_000);

describe('KW4: save to first step finished, worker in the test process', () => {
  it.runIf(process.env.ERP_KW !== '1')(
    'smoke: three saves each reach their first step',
    async () => {
      const started = performance.now();
      const times = await measure(3);
      expect(times).toHaveLength(3);
      expect(performance.now() - started).toBeLessThan(30_000);
    },
    30_000,
  );

  describe.runIf(process.env.ERP_KW === '1')('measured (ERP_KW=1)', () => {
    it('p95 over 100 saves is at most 3 s', async () => {
      const times = await measure(100);
      const p95 = Math.round(percentile(times, 0.95));
      const max = Math.round(Math.max(...times));
      process.stdout.write(`KW4 p95=${p95} max=${max} n=${times.length}\n`);
      expect(times).toHaveLength(100);
      expect(p95).toBeLessThanOrEqual(P95_MAX_MS);
    }, 600_000);
  });
});
