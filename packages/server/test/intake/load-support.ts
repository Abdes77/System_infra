// A load as the tests of its end need it (TIMPSS08b): firms staged with their previewed outcome, a run
// at work with its mark, a batch handed over by `handOver` and written by T06C's real job, and a
// stand-in for the turn of `intake.load`, which loads one batch and ends the way every load does.
// The workspace is one on the CRM template (`intakeWorkspace`) and its admin owns the project.
import { getTenantDb, type JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import type { IntakePlan, PlanObject } from '@erp/intake';
import { defineJob, type JobContext, type JobResult, onEvent } from '@erp/jobs';
import { handOver, prepareBatch } from '../../src/intake/hand-over.ts';
import { knownOf, LOAD_MARK, loadMark } from '../../src/intake/known.ts';
import { endOfImport, finishLoad } from '../../src/intake/load-end.ts';
import { rowContext, writeKeys } from '../../src/intake/rows.ts';
import { ledgerOf, settleImport } from '../../src/intake/settle.ts';
import { createProject, LOAD_JOB, type RunAtWork } from '../../src/intake/store.ts';
import { endRun, noteDropped, workOnRun } from '../../src/jobs/intake-run.ts';
import { runImport } from '../../src/jobs/records-import.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { contextOf } from '../files/jobs-support.ts';
import type { Workspace } from '../procedures/support.ts';
import { addRun, inChange, sql } from './support.ts';

const FIRMS: PlanObject = {
  source: 'firms',
  target: { typeKey: 'company' },
  sourceId: 'Id',
  match: { by: 'link' },
  fields: [
    {
      to: { fieldKey: 'name' },
      from: { column: 'Name' },
      transform: { kind: 'text' },
      onError: 'skip_value',
    },
  ],
};
const PLAN: IntakePlan = { version: 1, objects: [FIRMS] };

export interface Load {
  projectId: string;
  runId: string;
  importId: string;
}

/** A load at work whose one batch, a firm for each name, is handed over and not begun. */
export async function handedLoad(ws: Workspace, names: readonly string[]): Promise<Load> {
  const db = getTenantDb(ws.tenantId);
  const { userId } = ws.members.admin;
  const plan = JSON.stringify(PLAN);
  const projectId = await createProject(
    db,
    { userId, staffId: null, requestId: 'load-support' },
    { userId, name: 'Old system', limits: { 'intake.projects': 1000 } },
  );
  await sql(
    ws,
    `update tenant.intake_projects set plan = $3::jsonb, version = 1
      where tenant_id = $1::uuid and id = $2::uuid`,
    [projectId, plan],
  );
  await sql(
    ws,
    `with rows as (
       insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
       select $1::uuid, $2::uuid, 1, r.n, r.cells
         from jsonb_array_elements($3::jsonb) with ordinality as r(cells, n))
     insert into tenant.intake_objects
       (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, profiles, state)
     values ($1::uuid, $2::uuid, 1, 'firms', 'firms', '["Id", "Name"]', '', $4::int, '[]', 'ready')`,
    [projectId, JSON.stringify(names.map((name, i) => [String(i + 1), name])), names.length],
  );
  const person = await recipientAccess(db, ws.tenantId, userId, 'load-support');
  if (!person) throw new Error('the admin is no member');
  const ctx = await rowContext({
    ...{ db, projectId, plan: PLAN, options: {}, access: person.access },
  });
  await inChange(ws, (tx) => writeKeys(tx, ctx, FIRMS, { after: 0, limit: 5_000 }));
  await sql(
    ws,
    `update tenant.intake_rows set record_id = gen_random_uuid(), outcome = 'create'
      where tenant_id = $1::uuid and project_id = $2::uuid`,
    [projectId],
  );
  const mark = await db.read((tx) => loadMark(tx, projectId));
  const runId = await addRun(ws, {
    ...{ projectId, kind: 'load', state: 'running' },
    plan: { plan: JSON.parse(plan) as JsonObject, version: 1 },
    cursor: { [LOAD_MARK]: mark },
  });
  const batch = await prepareBatch(
    { db, tenantId: ws.tenantId, idempotencyKey: `intake.load:${newId()}` },
    { projectId, runId, plan: PLAN, options: {}, after: 0 },
    FIRMS,
    1,
  );
  if (!batch) throw new Error('no batch');
  const importId = await inChange(ws, async (tx) => {
    const made = await handOver(tx, { projectId, runId }, batch);
    await tx.query(
      `update tenant.intake_runs set batch_import_id = $3::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, runId, made.importId],
    );
    return made.importId;
  });
  return { projectId, runId, importId };
}

/** T06C's real job writes the next `rows` rows of the import: one slice, which leaves its event. */
export const writeSome = (ws: Workspace, importId: string, rows: number): Promise<JobResult> =>
  runImport(contextOf('records.import', getTenantDb(ws.tenantId), { importId }), {
    batchRows: rows,
  });

/** The import ended a minute ago: whoever cancelled it, it writes no row any more. */
export const oldEnd = (ws: Workspace, importId: string) =>
  sql(
    ws,
    `update tenant.imports set finished_at = now() - interval '1 minute'
      where tenant_id = $1::uuid and id = $2::uuid`,
    [importId],
  );

/** The import as T06C's sweep or a restore leaves it, a minute after its end. */
export const endImport = (
  ws: Workspace,
  importId: string,
  status: 'failed' | 'done',
  errors: { row: number; field: string | null; message: string }[],
) =>
  sql(
    ws,
    `with gone as (delete from tenant.import_chunks
                    where tenant_id = $1::uuid and import_id = $2::uuid)
     update tenant.imports
        set status = $3, errors = $4::jsonb, finished_at = now() - interval '1 minute'
      where tenant_id = $1::uuid and id = $2::uuid`,
    [importId, status, JSON.stringify(errors)],
  );

/**
 * One turn of a load of one batch: `settleImport`, then its end by how the import ended. `work`
 * comes before it (a test lets it throw).
 */
export const loadTurn = (
  ctx: JobContext,
  work: (at: RunAtWork) => Promise<void> = async () => {},
): Promise<JobResult> =>
  workOnRun(
    ctx,
    'load',
    async (at) => {
      await work(at);
      const { run, batchImportId } = at;
      const ids = { projectId: run.projectId, runId: run.id };
      const settled = await settleImport(ctx.db, ctx.actor, run.id, batchImportId as string, {
        knownOf: await knownOf(ctx, ids),
      });
      if (!settled.done) return { again: { afterSeconds: 10 } };
      const to = endOfImport(settled) ?? { state: 'done' };
      const answer = await finishLoad(ctx, at, to);
      return answer === 'end' ? endRun(ctx, run, to) : answer;
    },
    { beforeEnd: (at, to) => finishLoad(ctx, at, to) },
  );

/** Defines `intake.load` with that turn, started as the real one is. */
export function registerLoadStandIn(work?: (at: RunAtWork) => Promise<void>): void {
  const job = defineJob({
    name: LOAD_JOB,
    queue: 'bulk',
    account: 'drops',
    dropped: noteDropped('load'),
    feature: 'intake.core',
    handler: (ctx) => loadTurn(ctx, work),
  });
  for (const end of ['done', 'fail', 'cancel']) onEvent(`records.import.${end}`, job);
}

/** What stands of a load: its run, its import, the ends of its rows and the links, in their order. */
export async function whatIsLeft(ws: Workspace, { projectId, runId, importId }: Load) {
  const [run] = await sql<{ state: string; code: string | null }>(
    ws,
    `select state, error_code as code from tenant.intake_runs
      where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
  const [found] = await sql<{ status: string }>(
    ws,
    'select status from tenant.imports where tenant_id = $1::uuid and id = $2::uuid',
    [importId],
  );
  const rows = (await ledgerOf(getTenantDb(ws.tenantId), runId)).map((r) => r.state);
  const links = await sql<{ key: string }>(
    ws,
    `select l.source_key as key from tenant.intake_links l
      where l.tenant_id = $1::uuid and l.project_id = $2::uuid order by 1`,
    [projectId],
  );
  return {
    run: [run?.state, run?.code],
    import: found?.status ?? null,
    rows,
    links: links.map((l) => l.key),
  };
}
