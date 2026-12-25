// What the two tests of the import mark share (`mark.test.ts`, small and inside `pnpm verify`;
// `mark.slow.test.ts`, the full KIMP17): a workspace with a published workflow on every write of a
// deal, two loads, one that sets off nothing and one that sets off workflows, and rows of the ledger
// as the load of TIMPS will write them. Records are written through the record store.
import { type ConfigObject, FEATURE_KEYS } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordStore } from '@erp/records';
import { createProject, type NoiseKind } from '../../src/intake/store.ts';
import {
  registerWorkflowsTriggerJob,
  WORKFLOWS_TRIGGER_JOB,
} from '../../src/jobs/workflows-trigger.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { setTriggerRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';
import { addRun, sql } from './support.ts';

/** A workflow of one step on deals; the event `deleted` has to stand alone in a trigger. */
function workflowOn(on: ('created' | 'updated' | 'deleted')[]): ConfigObject {
  const step = newId();
  return {
    id: newId(),
    kind: 'workflow',
    key: `x_import_mark_${on[0]}`,
    rev: 1,
    body: {
      name: { en: 'Import mark' },
      enabled: true,
      trigger: { kind: 'record', typeId: DEAL, on },
      runAs: { kind: 'trigger' },
      start: step,
      steps: [{ id: step, type: 'condition', when: { formula: '1 = 1' } }],
    },
  } as ConfigObject;
}
const WORKFLOWS = [workflowOn(['created', 'updated']), workflowOn(['deleted'])];

/** A load of a project of its own, ended. */
export interface Load {
  projectId: string;
  runId: string;
}
export interface MarkWorkspace extends Workspace {
  store: RecordStore;
  /** Sets off nothing, the default. */
  quiet: Load;
  /** Its project chose `workflows`. */
  loud: Load;
}

export async function addLoad(ws: Workspace, setsOff: NoiseKind[]): Promise<Load> {
  const { userId } = ws.members.admin;
  const projectId = await createProject(
    ws.db,
    { userId, staffId: null, requestId: 'import-mark-test' },
    { userId, name: `Load ${setsOff.join(' ')}`, options: { setsOff }, limits: {} },
  );
  return {
    projectId,
    runId: await addRun(ws, { projectId, kind: 'load', state: 'done', setsOff }),
  };
}

export async function markWorkspace(): Promise<MarkWorkspace> {
  const ws = await crmWorkspace('standard', WORKFLOWS);
  const keys = FEATURE_KEYS.filter((k) => k.startsWith('workflows.'));
  await overrideFeatures(ws.tenantId, Object.fromEntries(keys.map((k) => [k, true])));
  const { userId } = ws.members.admin;
  const principal = { kind: 'user', userId, roleId: null } as const;
  return {
    ...ws,
    store: (await principalOf(ws.db, principal, 'import-mark-test')).store,
    quiet: await addLoad(ws, []),
    loud: await addLoad(ws, ['workflows']),
  };
}

/** Only the job under test runs: every other subscriber waits for the same place of the tenant. */
export function useTriggerJob(): void {
  resetJobs();
  registerWorkflowsTriggerJob();
  // A reader of this file's own, made after the features were set.
  setTriggerRuntime(runtimeReader());
}
export async function closeTriggerJob(tenantIds: string[]): Promise<void> {
  setTriggerRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenantIds]),
  );
  resetJobs();
}

/** Runs the waiting trigger jobs; how many record events were handled, and that each ended well. */
export async function handled(
  tenantIds: string[],
  maxPasses: number,
): Promise<{ events: number; outcomes: string[] }> {
  const ran: RanJob[] = await runJobsUntilIdle({ tenantIds, maxPasses });
  const mine = ran.filter((r) => r.job === WORKFLOWS_TRIGGER_JOB);
  return {
    events: new Set(mine.map((r) => r.ref)).size,
    outcomes: [...new Set(mine.map((r) => r.outcome))],
  };
}

/** A row of the ledger; what is left out is as the hand-over writes it. */
export interface LedgerRow {
  run_id: string;
  command_id: string;
  record_id: string;
  type_id?: string;
  state?: string;
  action?: string;
  written_version?: number | null;
  undo_command_id?: string | null;
  pass?: number;
  import_id?: string | null;
  line?: number | null;
  object_no?: number;
  row_no?: number;
  source_object?: string;
  source_key?: string;
}
let seq = 0;
/** Writes rows of the ledger. */
export async function ledger(ws: Workspace, rows: LedgerRow[]): Promise<void> {
  const full = rows.map((row) => {
    seq += 1;
    return {
      type_id: DEAL,
      state: 'handed',
      pass: 1,
      object_no: 1,
      row_no: seq,
      import_id: newId(),
      line: seq,
      seq,
      source_object: 'deals',
      source_key: `i:${seq}`,
      ...row,
    };
  });
  await sql(
    ws,
    `insert into tenant.intake_writes
       (tenant_id, command_id, run_id, seq, import_id, line, object_no, row_no, pass, type_id,
        record_id, source_object, source_key, state, action, written_version, undo_command_id)
     select $1::uuid, command_id, run_id, seq, import_id, line, object_no, row_no, pass, type_id,
            record_id, source_object, source_key, state, action, written_version, undo_command_id
       from jsonb_populate_recordset(null::tenant.intake_writes, $2::jsonb)`,
    [JSON.stringify(full)],
  );
}

type Values = Parameters<RecordStore['create']>[1]['values'];
/** Creates a deal through the record store; its id. */
export async function createDeal(
  ws: MarkWorkspace,
  given: { id?: string; commandId?: string } = {},
): Promise<string> {
  const id = given.id ?? newId();
  await ws.store.create(DEAL, {
    ...given,
    id,
    values: { [NAME]: `Deal ${id.slice(-6)}`, [STAGE]: 'lead' } as Values,
  });
  return id;
}

/** Creates a deal as load `load` does: the ledger row first, then the write with its id. */
export async function importDeal(ws: MarkWorkspace, load: Load): Promise<string> {
  const id = newId();
  const commandId = newId();
  await ledger(ws, [{ run_id: load.runId, command_id: commandId, record_id: id }]);
  return createDeal(ws, { id, commandId });
}

/** The writes of `records` that started a run, as `<record>:<version>`. */
export const startedBy = async (ws: Workspace, records: string[]): Promise<string[]> =>
  (
    await sql<{ write: string }>(
      ws,
      `select record_id::text || ':' || record_version as write from tenant.workflow_runs
        where tenant_id = $1::uuid and record_id = any($2::uuid[]) order by record_id, record_version`,
      [records],
    )
  ).map((r) => r.write);
