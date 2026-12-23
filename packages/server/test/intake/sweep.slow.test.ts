// The volume of `intake.sweep` (TIMPS1S10a): a project at the limit of `intake.rows`, 250,000 staged
// rows with a key each, and a ledger of as many writes. Every commit must stay under the limit of a
// tenant transaction and every run under the runner's 20 seconds; the clean-up of a big project would
// otherwise fail day after day, and its raw data stay. The tables are analysed before the rows are
// written, so the planner takes the workspace for one with hardly any: the case in which a delete
// that compares each row with a list of 20,000 runs past the limit. A slow test: collected only with
// `ERP_SLOW_TESTS=1` (vitest.config.ts).
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { RUN_LIMIT_MS } from '@erp/jobs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createProject } from '../../src/intake/store.ts';
import { runIntakeSweep } from '../../src/jobs/intake-sweep.ts';
import { contextOf } from '../files/jobs-support.ts';
import { DEAL, type Workspace } from '../procedures/support.ts';
import { addRun, intakeWorkspace, sql } from './support.ts';

const ROWS = 250_000;
let ws: Workspace;
let db: TenantDb;

beforeAll(async () => {
  ws = await intakeWorkspace();
  db = getTenantDb(ws.tenantId);
}, 120_000);
beforeEach(async () => {
  await withConn('migrator', 'tenant', async (c) => {
    for (const table of ['rows', 'keys', 'writes'])
      await c.query(`vacuum analyze tenant.intake_${table}`);
  });
}, 60_000);

const project = () =>
  createProject(
    db,
    { userId: ws.members.admin.userId, staffId: null, requestId: 'sweep-slow-test' },
    { userId: ws.members.admin.userId, name: 'Old system', limits: {} },
  );

/** One table of `ROWS` rows in state `state`, with a key for each row. */
async function stage(projectId: string, state: 'ready' | 'stale'): Promise<void> {
  await sql(
    ws,
    `insert into tenant.intake_objects
       (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, bytes, profiles, state)
     values ($1::uuid, $2::uuid, 1, 'people', 'People', '["Name"]', 's', $3::int, 9, '[]', $4)`,
    [projectId, ROWS, state],
  );
  await sql(
    ws,
    `insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells, source_key)
     select $1::uuid, $2::uuid, 1, n, jsonb_build_array(repeat(md5(n::text), 10)), 'i:' || n
       from generate_series(1, $3::int) n`,
    [projectId, ROWS],
  );
  await sql(
    ws,
    `insert into tenant.intake_keys (tenant_id, project_id, object_no, column_no, key_hash, row_no)
     select $1::uuid, $2::uuid, 1, 1, md5(n::text), n from generate_series(1, $3::int) n`,
    [projectId, ROWS],
  );
}

/** The whole sweep `days` from now; the longest run in milliseconds. */
async function sweep(days: number): Promise<number> {
  let longest = 0;
  for (let run = 0; run < 100; run++) {
    const started = Date.now();
    const result = await runIntakeSweep(contextOf('intake.sweep', db, undefined), {
      clock: () => Date.now() + days * 86_400_000,
    });
    longest = Math.max(longest, Date.now() - started);
    if (!result) return longest;
  }
  throw new Error('the sweep did not end within 100 runs');
}

const left = async (table: 'rows' | 'keys' | 'writes'): Promise<number> => {
  const [row] = await sql<{ n: number }>(
    ws,
    `select count(*)::int as n from tenant.intake_${table} where tenant_id = $1::uuid`,
  );
  return row?.n ?? -1;
};

describe('a project at the limit of `intake.rows`', () => {
  it.each([
    ['nobody touched for 30 days', 'ready', project, 31],
    ['whose table is `stale`', 'stale', project, 0],
    ['that does not exist', 'ready', async () => newId(), 0],
  ] as const)(
    'loses its staging: one %s',
    async (_, state, idOf, days) => {
      await stage(await idOf(), state);
      expect(await left('rows')).toBe(ROWS);
      expect(await sweep(days)).toBeLessThan(RUN_LIMIT_MS);
      expect([await left('rows'), await left('keys')]).toEqual([0, 0]);
    },
    300_000,
  );

  it('loses its ledger', async () => {
    const runId = await addRun(ws, { projectId: await project(), kind: 'load', state: 'done' });
    await sql(
      ws,
      `insert into tenant.intake_writes (tenant_id, command_id, run_id, seq, object_no, row_no,
              type_id, record_id, source_object, source_key, state)
       select $1::uuid, gen_random_uuid(), $2::uuid, n, 1, n, $3::uuid, gen_random_uuid(),
              'people', 'i:' || n, 'written'
         from generate_series(1, $4::int) n`,
      [runId, DEAL, ROWS],
    );
    expect(await sweep(31)).toBeLessThan(RUN_LIMIT_MS);
    expect(await left('writes')).toBe(0);
  }, 300_000);
});
