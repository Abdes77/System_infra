// pnpm tenant:restore <sub-command> (docs/design/part-38.md §2.14, §4.5; TRST1S09): a tenant
// restore from a terminal, for a run the job cannot finish (a swap longer than the worker's
// transaction limit waits in `needs_command`) and for staff without the admin app.
//
//   preview --tenant <id> --at <ISO> --reason <text> --staff <email>
//   start --preview <run id> --confirm <subdomain> [--restore-removed-access]
//         [--confirm-access-changes] [--keep-deleted <id,id|all>] [--confirm-deleted] --staff <email>
//   resume --run <id> --staff <email>      cancel --run <id> --staff <email>
//   status --run <id>      list [--tenant <id>]      sweep      capture      (all: [--target <t>])
//
// It runs as the admin role with no transaction limit of its own (`rebuildEnv` of
// tools/jobs/rebuild.ts). `preview`, `start`, `resume` and `cancel` each check that the staff
// member exists, is not disabled and holds `tenants.restore`, then the tenant's feature
// `tenant_restore`, then write the staff audit row (`via: 'command'`), then call the engine;
// `preview`, `start` and `resume` run `advanceRun` to the end in this process with a lease owner
// of their own (no job) and print one line per phase and a last line `tenant:restore <run id>:
// <state> ...`. `status` and `list` ask the feature as `tenantRestore.get` and `.list` do (the
// run's tenant, the tenant named; without one, only the runs of tenants whose feature is on).
// Exit 0 when the run ends `done` or the sub-command succeeded; 1 otherwise, with the line
// `tenant:restore: <code>` on standard error. Nothing printed holds a URL, a password, a reason
// or a record value: errors are shown by their code only, never their message.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { newId } from '../../packages/db/src/id.ts';
import { authDb } from '../../packages/db/src/index.ts';
import { staffAudit, summarizeInput } from '../../packages/server-admin/src/audit.ts';
import { findStaffByEmail } from '../../packages/server-admin/src/auth/command-staff.ts';
import { registerLifecycleRestoreGuard } from '../../packages/server-admin/src/lifecycle/operations.ts';
import {
  advanceRun,
  cancelRun,
  clearEndedStages,
  loadRestoreRun,
  type RestoreActor,
  type RestoreRun,
  type RestoreRunState,
  reportTotals,
  requestRun,
} from '../../packages/server-admin/src/restore/engine.ts';
import { failureCode, RestoreError } from '../../packages/server-admin/src/restore/errors.ts';
import { explainChanges, explainStop } from '../../packages/server-admin/src/restore/explain.ts';
import {
  assertRestoreFeature,
  RESTORE_FEATURE,
} from '../../packages/server-admin/src/restore/feature.ts';
import {
  type RestoreSource,
  restoreSource,
} from '../../packages/server-admin/src/restore/source.ts';
import { registerVoiceRestoreReplay } from '../../packages/server-admin/src/restore/voice.ts';
import {
  clearStaffRoleCache,
  tableRolePermissions,
} from '../../packages/server-admin/src/staff-roles.ts';
import { rebuildEnv } from '../jobs/rebuild.ts';
import { captureFakeSnapshot } from './capture.ts';

// As `@erp/server-admin` does when it loads: no restore of a tenant with a queued or running
// deletion or export (T11FS05).
registerLifecycleRestoreGuard();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERMISSION = 'tenants.restore';
const SWEEP_AGE_MS = 24 * 3_600_000;
/** How far back `sweep` looks for ended runs whose staged pages were left. */
const SWEEP_STAGES_MS = 30 * 24 * 3_600_000;
/** More steps than any run needs: a guard against a loop that never ends. */
const MAX_STEPS = 1_000_000;

export const USAGE = `usage: pnpm tenant:restore <sub-command> [--target dev|test|split|e2e|perf]
  preview --tenant <id> --at <ISO> --reason <text> --staff <email>
  start --preview <run id> --confirm <subdomain> [--restore-removed-access] [--confirm-access-changes] [--keep-deleted <ids|all>] [--confirm-deleted] --staff <email>
  resume --run <id> --staff <email>
  cancel --run <id> --staff <email>
  status --run <id>
  list [--tenant <id>]
  sweep
  capture`;

/** A refusal of the command itself; its code is what the command prints. */
export class CliError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'CliError';
    this.code = code;
  }
}

const usage = (): CliError => new CliError('usage');

export interface Output {
  out(line: string): void;
  err(line: string): void;
}

export interface CommandDeps {
  /** The restore source; `restoreSource()` of the environment when absent (tests pass theirs). */
  source?: RestoreSource;
  /** The tag of `capture`; `default` when absent. */
  captureTag?: string;
  /**
   * The environment whose databases `capture` copies; the process environment when absent (a
   * test passes the one of scratch databases no other test file changes, TS10AS13).
   */
  captureEnv?: Record<string, string | undefined>;
  io?: Output;
}

const OPTIONS = {
  target: { type: 'string' },
  tenant: { type: 'string' },
  at: { type: 'string' },
  reason: { type: 'string' },
  staff: { type: 'string' },
  preview: { type: 'string' },
  confirm: { type: 'string' },
  run: { type: 'string' },
  'restore-removed-access': { type: 'boolean' },
  'confirm-access-changes': { type: 'boolean' },
  'keep-deleted': { type: 'string' },
  'confirm-deleted': { type: 'boolean' },
} as const;

/** The options each sub-command takes and the ones it needs. */
const COMMANDS: Record<string, { takes: string[]; needs: string[] }> = {
  preview: {
    takes: ['tenant', 'at', 'reason', 'staff'],
    needs: ['tenant', 'at', 'reason', 'staff'],
  },
  start: {
    takes: [
      'preview',
      'confirm',
      'restore-removed-access',
      'confirm-access-changes',
      'keep-deleted',
      'confirm-deleted',
      'staff',
    ],
    needs: ['preview', 'confirm', 'staff'],
  },
  resume: { takes: ['run', 'staff'], needs: ['run', 'staff'] },
  cancel: { takes: ['run', 'staff'], needs: ['run', 'staff'] },
  status: { takes: ['run'], needs: ['run'] },
  list: { takes: ['tenant'], needs: [] },
  sweep: { takes: [], needs: [] },
  capture: { takes: [], needs: [] },
};

export interface ParsedCommand {
  command: string;
  target: string | undefined;
  values: Record<string, string | boolean | undefined>;
}

/** Reads the command line; throws `CliError('usage')` on an unknown sub-command or option. */
export function parseCommand(argv: readonly string[]): ParsedCommand {
  const args = argv[0] === '--' ? argv.slice(1) : [...argv];
  const command = args[0];
  if (command === undefined || !Object.hasOwn(COMMANDS, command)) throw usage();
  const spec = COMMANDS[command] as { takes: string[]; needs: string[] };
  // The type of the call itself: `parseArgs<{ options }>` without `allowPositionals` types the
  // positionals as `[]`, which a program with other Node types refuses (server-admin's tests).
  const parse = () =>
    parseArgs({
      args: args.slice(1),
      options: OPTIONS,
      allowPositionals: true,
      strict: true,
    });
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse();
  } catch {
    throw usage();
  }
  if (parsed.positionals.length > 0) throw usage();
  const values: ParsedCommand['values'] = {};
  for (const [name, value] of Object.entries(parsed.values)) {
    if (name === 'target') continue;
    if (!spec.takes.includes(name)) throw usage();
    values[name] = value;
  }
  for (const name of spec.needs) {
    const v = values[name];
    if (typeof v !== 'string' || v.trim() === '') throw usage();
  }
  const target = parsed.values.target;
  if (target !== undefined && target.trim() === '') throw usage();
  return { command, target, values };
}

const text = (parsed: ParsedCommand, name: string): string => String(parsed.values[name] ?? '');

// ---- staff ----

/**
 * The staff member of `--staff`: it must exist, not be disabled and hold `tenants.restore`
 * (permissions read as the staff gate reads them: `owner` holds all, other roles their row).
 */
async function permittedStaff(email: string): Promise<{ staffId: string }> {
  clearStaffRoleCache();
  const staff = await findStaffByEmail(email);
  if (!staff) throw new CliError('staff_unknown');
  if (staff.disabled) throw new CliError('staff_disabled');
  const held = staff.roleKey === null ? [] : await tableRolePermissions()(staff.roleKey);
  if (!held.includes(PERMISSION)) throw new CliError('staff_forbidden');
  return { staffId: staff.staffId };
}

/** The staff log's row of a request (the same request id as the engine's tenant entry). */
async function audit(
  action: string,
  actor: RestoreActor,
  tenantId: string | null,
  input: Record<string, unknown>,
  detail: Record<string, unknown>,
): Promise<void> {
  await staffAudit({
    id: newId(),
    staffId: actor.staffId,
    procedure: action,
    target: tenantId === null ? null : `tenant:${tenantId}`,
    input: summarizeInput(input),
    requestId: actor.requestId,
    detail: { via: 'command', ...detail },
  });
}

const actorOf = (staffId: string): RestoreActor => ({
  staffId,
  requestId: newId(),
  via: 'command',
});

/** The run of a run id, or `run_not_found`; `invalid_id` for text that is no id. */
async function runOf(runId: string): Promise<RestoreRun> {
  if (!UUID.test(runId)) throw new CliError('invalid_id');
  const run = await loadRestoreRun(runId);
  if (!run) throw new CliError('run_not_found');
  return run;
}

// ---- output ----

const countsOf = (run: RestoreRun): string =>
  Object.entries(reportTotals(run.report))
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(' ');

/** `<state>` and counts only, with the run's code when it ended without `done`. */
const summaryOf = (run: RestoreRun): string =>
  `${run.state}${run.errorCode ? ` code=${run.errorCode}` : ''} dryRun=${run.dryRun} ${countsOf(run)}`;

/** What a stop means and what to do, in words, before the line with its code. */
function explain(code: string, io: Output): void {
  const words = explainStop(code);
  if (words !== null) io.out(words);
}

const TERMINAL: ReadonlySet<RestoreRunState> = new Set(['done', 'failed', 'cancelled']);

/**
 * Works the run to its end in this process under a lease owner of its own, one step per call so
 * that every phase is seen; prints a line when the phase changes and the last line. Answers the
 * exit code: 0 for `done`, else 1 with the run's code on standard error.
 */
async function drive(
  runId: string,
  source: RestoreSource,
  io: Output,
  refuseSwap?: string,
): Promise<number> {
  // The replay hooks of the staff worker: a swap finished here must do the same.
  registerVoiceRestoreReplay();
  const owner = newId();
  let shown = '';
  let run: RestoreRun | null = null;
  for (let i = 0; i < MAX_STEPS; i++) {
    await advanceRun(runId, { leaseOwner: owner, source, budgetMs: 0, refuseSwap });
    run = await loadRestoreRun(runId);
    if (!run) throw new CliError('run_not_found');
    if (run.state !== shown) {
      shown = run.state;
      io.out(`tenant:restore ${runId}: phase ${run.state}`);
    }
    if (TERMINAL.has(run.state) || run.state === 'needs_command') break;
    // Another worker's live lease: nothing of this process moves the run.
    if (run.leaseOwner !== null && run.leaseOwner !== owner) {
      io.out(`tenant:restore ${runId}: ${summaryOf(run)}`);
      throw new CliError('run_busy');
    }
  }
  if (!run || !(TERMINAL.has(run.state) || run.state === 'needs_command')) {
    throw new CliError('run_not_finished');
  }
  if (run.state !== 'done') {
    explain(run.errorCode ?? run.state, io);
    for (const line of explainChanges(run.report)) io.out(`  ${line}`);
  }
  io.out(`tenant:restore ${runId}: ${summaryOf(run)}`);
  if (run.state === 'done') return 0;
  io.err(`tenant:restore: ${run.errorCode ?? run.state}`);
  return 1;
}

// ---- sub-commands ----

async function preview(p: ParsedCommand, source: RestoreSource, io: Output): Promise<number> {
  const staff = await permittedStaff(text(p, 'staff'));
  const tenantId = text(p, 'tenant');
  if (!UUID.test(tenantId)) throw new CliError('invalid_id');
  await assertRestoreFeature(tenantId);
  const actor = actorOf(staff.staffId);
  await audit(
    'tenantRestore.preview',
    actor,
    tenantId,
    { tenantId, at: text(p, 'at'), reason: text(p, 'reason') },
    {},
  );
  const { runId } = await requestRun(
    { tenantId, at: text(p, 'at'), reason: text(p, 'reason') },
    actor,
    { source },
  );
  return drive(runId, source, io);
}

async function start(p: ParsedCommand, source: RestoreSource, io: Output): Promise<number> {
  const staff = await permittedStaff(text(p, 'staff'));
  const previewId = text(p, 'preview');
  if (!UUID.test(previewId)) throw new CliError('invalid_id');
  // The feature of the dry run's tenant; an id that names no run is `preview_required`
  // (`requestRun`), as with the API.
  const dry = await loadRestoreRun(previewId);
  if (dry) await assertRestoreFeature(dry.tenantId);
  const actor = actorOf(staff.staffId);
  const request = {
    previewRunId: previewId,
    confirmSubdomain: text(p, 'confirm'),
    restoreRemovedAccess: p.values['restore-removed-access'] === true,
    confirmAccessChanges: p.values['confirm-access-changes'] === true,
    keepDeleted: keepDeletedOf(p),
    confirmDeleted: p.values['confirm-deleted'] === true,
  };
  await audit('tenantRestore.start', actor, dry?.tenantId ?? null, request, {
    previewRunId: previewId,
  });
  const { runId } = await requestRun(request, actor, { source });
  return drive(runId, source, io);
}

/** `--keep-deleted`: `all`, or ids with commas between them. */
function keepDeletedOf(p: ParsedCommand): 'all' | string[] | undefined {
  if (typeof p.values['keep-deleted'] !== 'string') return undefined;
  const given = text(p, 'keep-deleted').trim();
  if (given === 'all') return 'all';
  return given.split(',').flatMap((id) => (id.trim() === '' ? [] : [id.trim()]));
}

async function resume(p: ParsedCommand, source: RestoreSource, io: Output): Promise<number> {
  const staff = await permittedStaff(text(p, 'staff'));
  const run = await runOf(text(p, 'run'));
  // From the swap on the run is brought to its end whatever the feature says; a swap that was not
  // applied is refused by the swap itself (docs/DECISIONS.md F12-4).
  let refuseSwap: string | undefined;
  try {
    await assertRestoreFeature(run.tenantId);
  } catch (error) {
    const off = error instanceof RestoreError && error.code === 'feature_off';
    if (!off || !FROM_SWAP.has(run.state)) throw error;
    refuseSwap = 'feature_off';
  }
  await audit(
    'tenantRestore.resume',
    actorOf(staff.staffId),
    run.tenantId,
    { runId: run.id },
    {
      runId: run.id,
    },
  );
  return drive(run.id, source, io, refuseSwap);
}

/** The states `resume` goes on in with the feature off: rows may be replaced, or it only ends. */
const FROM_SWAP: ReadonlySet<string> = new Set(['swapping', 'needs_command', 'auth', 'finishing']);

async function cancel(p: ParsedCommand, source: RestoreSource, io: Output): Promise<number> {
  const staff = await permittedStaff(text(p, 'staff'));
  const run = await runOf(text(p, 'run'));
  await assertRestoreFeature(run.tenantId);
  const actor = actorOf(staff.staffId);
  await audit('tenantRestore.cancel', actor, run.tenantId, { runId: run.id }, { runId: run.id });
  const { state } = await cancelRun(run.id, actor, { source });
  io.out(`tenant:restore ${run.id}: ${state}`);
  return 0;
}

async function status(p: ParsedCommand, io: Output): Promise<number> {
  const run = await runOf(text(p, 'run'));
  // As `tenantRestore.get`: the run of a tenant whose feature is off is reached by nobody.
  await assertRestoreFeature(run.tenantId);
  const phase = typeof run.phaseCursor.table === 'string' ? ` table=${run.phaseCursor.table}` : '';
  io.out(`tenant:restore ${run.id}: ${summaryOf(run)}${phase}`);
  return 0;
}

async function list(p: ParsedCommand, io: Output): Promise<number> {
  const tenantId = p.values.tenant === undefined ? undefined : text(p, 'tenant');
  if (tenantId !== undefined && !UUID.test(tenantId)) throw new CliError('invalid_id');
  // As `tenantRestore.list`: the tenant's feature must be on; without a tenant, only the runs of
  // the tenants whose feature is on now.
  if (tenantId !== undefined) await assertRestoreFeature(tenantId);
  const rows = await authDb('admin').query<{
    id: string;
    tenant_id: string;
    at: Date | string;
    dry_run: boolean;
    state: string;
    error_code: string | null;
    via: string;
  }>(
    `select id::text as id, tenant_id::text as tenant_id, at, dry_run, state, error_code, via
       from platform.tenant_restore_runs
      where ($1::uuid is null or tenant_id = $1::uuid)
        and exists (select 1 from platform_api.tenant_runtime(tenant_id) rt
                     where rt.features ? $2)
      order by created_at desc, id desc
      limit 200`,
    [tenantId ?? null, RESTORE_FEATURE],
  );
  for (const r of rows) {
    io.out(
      `tenant:restore ${r.id}: ${r.state} tenant=${r.tenant_id} at=${new Date(r.at).toISOString()} ` +
        `dryRun=${r.dry_run} via=${r.via}${r.error_code ? ` code=${r.error_code}` : ''}`,
    );
  }
  io.out(`tenant:restore: ${rows.length} run(s)`);
  return 0;
}

async function sweep(source: RestoreSource, io: Output): Promise<number> {
  const removed = await source.sweep(new Date(Date.now() - SWEEP_AGE_MS));
  const pages = await clearEndedStages(new Date(Date.now() - SWEEP_STAGES_MS));
  if (pages > 0) io.out(`tenant:restore: cleared ${pages} staged page(s) of ended runs`);
  io.out(`tenant:restore: swept ${removed} snapshot(s)`);
  return 0;
}

async function capture(
  source: RestoreSource,
  tag: string,
  env: CommandDeps['captureEnv'],
  io: Output,
): Promise<number> {
  if (source.kind !== 'fake') throw new CliError('source_not_fake');
  const made = await captureFakeSnapshot({ tag, env });
  io.out(`tenant:restore: captured ${made.length} database(s)`);
  return 0;
}

/**
 * Runs one command line (without `node` and the script) and answers the exit code. The
 * environment is set before any connection opens: the target's URLs and `TENANT_TX_LIMIT_MS=0`
 * unless set (as `rebuildEnv` of tools/jobs/rebuild.ts does).
 */
export async function main(argv: readonly string[], deps: CommandDeps = {}): Promise<number> {
  const io: Output = deps.io ?? {
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  };
  try {
    const parsed = parseCommand(argv);
    try {
      Object.assign(process.env, rebuildEnv(parsed.target));
    } catch {
      throw usage();
    }
    const source = deps.source ?? restoreSource();
    switch (parsed.command) {
      case 'preview':
        return await preview(parsed, source, io);
      case 'start':
        return await start(parsed, source, io);
      case 'resume':
        return await resume(parsed, source, io);
      case 'cancel':
        return await cancel(parsed, source, io);
      case 'status':
        return await status(parsed, io);
      case 'list':
        return await list(parsed, io);
      case 'sweep':
        return await sweep(source, io);
      default:
        return await capture(source, deps.captureTag ?? 'default', deps.captureEnv, io);
    }
  } catch (error) {
    const code = error instanceof CliError ? error.code : failureCode(error);
    // `status` and `list` only read: their output is the rows or nothing.
    if (argv[0] !== 'status' && argv[0] !== 'list') explain(code, io);
    io.err(`tenant:restore: ${code}`);
    if (code === 'usage') io.out(USAGE);
    return 1;
  }
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  process.exit(await main(process.argv.slice(2)));
}
