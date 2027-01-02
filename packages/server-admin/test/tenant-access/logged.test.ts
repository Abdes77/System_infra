// T12GS02 (autobuild/SPEC.md Q12.119): every staff request that opens a tenant database leaves one
// row in that tenant's own audit log first, through `staffTenantDb` (`src/tenant-access.ts`; the row
// itself is written by `src/staff-tasks/access-log.ts`, which the staff tasks share).
// - The source guard: no `.ts` file of `src/` names a tenant opener (`getTenantDb`,
//   `snapshotTenantDb`, `purgeTenantData`), nor a function of another package that opens a tenant
//   database itself (`loadConfigInput`, `openQueue`), outside `tenant-access.ts` and the entries
//   below, each a file and the exact expression with its reason; the moved files name none of
//   the tenant openers at all. Of `@erp/server` these are the look at the advertising money and its
//   settling, and the erasure of a member's own layer, which open the tenant by its id.
// - Each moved procedure, called through the staff app, leaves its `staff_access.<access>` row in
//   its tenant's log (read through `AUDIT_LOG_SOURCE`) and none in a second tenant's, opened with
//   the role the site had before (the helper's test seam records it).
// - `tenantRestore.*` logs through its own change: `requestRun` and `cancelRun` rows are found.
// - Fail closed: when the row cannot be written, `tenantConfig.draftGet`
//   answers an error and no tenant database was handed out, so nothing was read. That of `tenants.export`
//   is written by the first slice of its operation (T12HS09b; `test/lifecycle/export-log.test.ts`).
// - The two links of T11F (`lifecycle.exportLink`, `archiveLink`) are made after their staff task alone
//   (the source guard); the cases of the links are in `test/staff-tasks/links.test.ts` (T12HS08b).
// - `upgrades.*` and `rollouts.rollback` open no tenant in the request (T12HS10): a pass writes the row, by the
//   reach, for a staff task or a target of a one-off upgrade.
// - While the tenant's deletion runs every one of them is refused (`deletion_running`), unlogged.
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { TestTenant } from '@erp/db';
import { AUDIT_LOG_SOURCE, getTenantDb, OUTBOX_SOURCE, type Row, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '@erp/db/testing';
import { setSiteBuilder } from '@erp/server/sites';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { staffAuditScope } from '../../src/audit.ts';
import { ensureStaffUser } from '../../src/auth/index.ts';
import { createRollout } from '../../src/fleet/rollouts/index.ts';
import { DELETION_RUNNING_SQL } from '../../src/lifecycle/operations.ts';
import type { AdminContext } from '../../src/procedures/base.ts';
import { cancelRun, requestRun } from '../../src/restore/engine.ts';
import { type RestoreSource, RestoreSourceError } from '../../src/restore/source.ts';
import {
  type StaffTenantAccess,
  type StaffTenantAccessEntry,
  type StaffTenantRole,
  setStaffTenantAccessForTests,
  staffTenantDb,
} from '../../src/tenant-access.ts';
import {
  ADMIN_TEST_HOST,
  type StaffTestSession,
  signInStaff,
  staffApp,
  staffTestAuth,
} from '../../src/testing.ts';
import { stubStores } from '../lifecycle/delete-support.ts';
import { useOwnWork } from '../staff-tasks/beside.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(() => setSiteBuilder(null));
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const HOOK_MS = 60_000;
const SRC = new URL('../../src/', import.meta.url).pathname;
/** The tenant openers of `@erp/db`. */
const DIRECT =
  /\b(getTenantDb|snapshotTenantDb|purgeTenantData|purgeTenantBatch|tenantRowsLeft|closeTenantToChanges|closeTenantUnless|tenantIsOpen)\b/;
/** Those, and the functions of other packages the staff packages import that open one themselves. */
const OPENER =
  /\b(getTenantDb|snapshotTenantDb|purgeTenantData|purgeTenantBatch|tenantRowsLeft|closeTenantToChanges|closeTenantUnless|tenantIsOpen|loadConfigInput|openQueue|queueReader|openTenantPool|hasFunds|settleFundsForDeletion|forgetPersonal)\b/;

// ---------- the source guard ----------

type Kind = 'exempt' | 'own-change' | 'logged' | 'comment';
interface Entry {
  file: string;
  /** The exact expression of the line that names the opener. */
  expression: string;
  kind: Kind;
  reason: string;
}

const T12H = 'published version and pins only, no record or log row; T12H moves it to a tick';
const ROLLOUT_TICK =
  'the rollout tick (worker or cron, no staff request); published versions and pins only, no record or log row, and an upgrade it writes logs itself with the staff id that started the rollout';
const TESTS_TICK =
  'the experiments part of the fleet tick (worker or cron, no staff request); it ends open tests, deletes old units and compares index rows, never a record or log row, and every change it writes logs itself';
const DELETION =
  'the deletion operation of a tenant (tenants.delete or the automatic one); the log goes with the tenant and platform.staff_audit keeps the record';
const EXPORT =
  'only an export operation runs it, and the first slice of one that staff asked for commits the log row (staff_access.export) before it reads (test/lifecycle/export-log.test.ts)';
const TASK =
  'as a staff task (T12HS08a, T12HS08b), run by the runner alone, after the log row (test/staff-tasks/kinds.test.ts)';
const PHASE = 'a job phase of a tenant restore (worker, no staff request); the run logs itself';

const ONE_OFF =
  'a target of a one-off upgrade (upgrades.apply), by the tick or a pass and never by the request (T12HS10)';

/** Every place of `src/` that may name a tenant opener, one expression each. */
const ENTRIES: readonly Entry[] = [
  {
    file: 'lifecycle/delete.ts',
    expression: 'await purgeTenantData(tenantId);',
    kind: 'exempt',
    reason: 'tenants.delete: the log goes with the tenant; platform.staff_audit keeps the record',
  },
  {
    file: 'lifecycle/delete.ts',
    expression: 'const n = await purgeTenantBatch(tenantId, table, batchSize);',
    kind: 'exempt',
    reason: `the purge in batches: ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: 'if ((await tenantRowsLeft(tenantId, p.tables)).length > 0) {',
    kind: 'exempt',
    reason: `the look for late rows after the batches, names of tables only: ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: 'const left = await tenantRowsLeft(tenantId);',
    kind: 'exempt',
    reason: `the proof that no row is left, names of tables only: ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: 'return closeTenantToChanges(tenantId);',
    kind: 'exempt',
    reason: `the mark that ends the tenant's writes, no row read: ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: 'await closeTenantUnless(tenantId, async (tx, wasOpen) => {',
    kind: 'exempt',
    reason: `the same mark, unless there are posted documents that are not kept, open refunds, or a kept table changed, counts and a yes or no only: ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: 'keep.standing = await getTenantDb(tenantId).read((tx) =>',
    kind: 'exempt',
    reason: `how many rows the kept tables have and a sum over them: ${DELETION}`,
  },
  {
    file: 'lifecycle/open-refunds.ts',
    expression: 'return await getTenantDb(tenantId).read(openRefunds);',
    kind: 'exempt',
    reason: `the count of the refunds a deletion waits for: ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: '(await tenantIsOpen(tenantId).catch((error: unknown) => {',
    kind: 'exempt',
    reason: `askAgain: whether the tenant's database takes writes, no row read: ${DELETION}`,
  },
  {
    file: 'lifecycle/open-refunds.ts',
    expression: 'return (await sealedOnce(tenantId)) && !(await tenantIsOpen(tenantId));',
    kind: 'exempt',
    reason: `whether the tenant's database takes writes, no row read: ${DELETION}`,
  },
  {
    file: 'lifecycle/documents.ts',
    expression: 'const n: unknown = await getTenantDb(tenantId).read(countPostedDocuments);',
    kind: 'exempt',
    reason:
      'how many posted documents there are, a number only, which staff confirm before there is a deletion: the staff task tenants.postedDocuments, without a log row (test/export-delete/count-task.test.ts)',
  },
  {
    file: 'lifecycle/documents.ts',
    expression: 'return getTenantDb(tenantId).read(async (tx) => {',
    kind: 'exempt',
    reason: `the posted documents kept before the purge: ${DELETION}`,
  },
  {
    file: 'lifecycle/documents.ts',
    expression: 'const db = getTenantDb(tenantId);',
    kind: 'exempt',
    reason: `the companies and the names of the fields, kept with them: ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: 'const posted: unknown = await getTenantDb(tenantId).read(anyPostedDocuments);',
    kind: 'exempt',
    reason: `whether there are posted documents, which stop the automatic deletion and its notice (lifecycle tick, no staff request): ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: 'const [row] = await getTenantDb(tenantId).read((tx) =>',
    kind: 'exempt',
    reason: `the count of the files a deletion removes: ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: "await getTenantDb(tenantId).read((tx) => tx.query('select 1 as one'));",
    kind: 'exempt',
    reason: `whether the database is still reached right before the first removal, no row read: ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: 'await settleFundsForDeletion(tenantId, { stripe });',
    kind: 'exempt',
    reason: `deleteTenant without the runner, its advertising money before anything is removed: ${DELETION}`,
  },
  {
    file: 'lifecycle/open-funds.ts',
    expression: 'return await hasFunds(tenantId);',
    kind: 'exempt',
    reason: `whether the tenant ever paid for advertising in advance: ${DELETION}`,
  },
  {
    file: 'lifecycle/open-funds.ts',
    expression: 'await settleFundsForDeletion(tenantId, {}, { sliceMs });',
    kind: 'exempt',
    reason: `the settling of the advertising money; every change logs itself: ${DELETION}`,
  },
  {
    file: 'lifecycle/open-funds.ts',
    expression: '// engine settles it (`settleFundsForDeletion` of `@erp/server`)',
    kind: 'comment',
    reason: 'a comment of the wait of a deletion; opens nothing',
  },
  {
    file: 'lifecycle/retained.ts',
    expression: 'return getTenantDb(tenantId).read(async (tx) => {',
    kind: 'exempt',
    reason: `the audit rows kept before the purge: ${DELETION}`,
  },
  {
    file: 'lifecycle/export.ts',
    expression: 'tenantDb: (tenantId) => getTenantDb(tenantId),',
    kind: 'logged',
    reason: `the live source of the export runner: ${EXPORT}`,
  },
  {
    file: 'lifecycle/branch.ts',
    expression: 'if (!isBranchState(state)) return getTenantDb(tenantId);',
    kind: 'logged',
    reason: `the live database of an export without a branch: ${EXPORT}`,
  },
  {
    file: 'lifecycle/branch.ts',
    expression: 'return snapshotTenantDb(tenantId, override).read(fn);',
    kind: 'logged',
    reason: `the Neon branch of an export: ${EXPORT}`,
  },
  {
    file: 'lifecycle/branch.ts',
    expression: '// (`snapshotTenantDb`, `closeSnapshot` of `@erp/db`); it has no Neon client',
    kind: 'comment',
    reason: 'a comment of the export source; opens nothing',
  },
  {
    file: 'lifecycle/branch.ts',
    expression: 'Tenant rows are read through `snapshotTenantDb` with the',
    kind: 'comment',
    reason: 'a comment of the export source; opens nothing',
  },
  {
    file: 'lifecycle/archive.ts',
    expression: 'return getTenantDb(tenantId).read(async (tx) => {',
    kind: 'exempt',
    reason:
      'the monthly archive of old audit rows (lifecycle tick, no staff request): it copies the log itself into the retained files of the same tenant',
  },
  {
    file: 'config/upgrade.ts',
    expression: 'const openTenant: TenantOpener = (tenantId) => getTenantDb(tenantId);',
    kind: 'exempt',
    reason:
      'the default opener of planTenantUpgrade, applyUpgrade and rollbackUpgrade, for tools/seed and the rollout tick (no staff request); upgrades.* and rollouts.rollback pass staffTenantDb',
  },
  {
    file: 'fleet/signin-rules.ts',
    expression: 'getTenantDb(tenantId),',
    kind: 'exempt',
    reason:
      'the alert rule signin_rule_unmet of the fleet tick (background, no staff request): reads the sign-in policy and whether a connection is active; only a count over all workspaces leaves it',
  },
  {
    file: 'fleet/rollouts/plan.ts',
    expression: 'const published = await getPublished(getTenantDb(tenantId));',
    kind: 'exempt',
    reason: `planCandidate of planRolloutPage: ${ROLLOUT_TICK}`,
  },
  {
    file: 'fleet/rollouts/waves.ts',
    expression: 'const tenantDb = getTenantDb(tenantId);',
    kind: 'exempt',
    reason: `upgradeWrittenOf, the recheck of a target: ${ROLLOUT_TICK}`,
  },
  {
    file: 'fleet/health.ts',
    expression: 'deps.tenantDb ?? ((id: string) => getTenantDb(id))',
    kind: 'exempt',
    reason: `the fleet health tick (background, no staff request): ${T12H}`,
  },
  {
    file: 'fleet/health.ts',
    expression: 'through `getPublished(getTenantDb(id))` and',
    kind: 'comment',
    reason: 'a comment of the health tick; opens nothing',
  },
  {
    file: 'fleet/health.ts',
    expression: '/** Seams of the health pass; the product uses `getTenantDb(id)`',
    kind: 'comment',
    reason: 'a comment of the health tick; opens nothing',
  },
  {
    file: 'lifecycle/export.ts',
    expression: 'await writeAccessRow(getTenantDb(tenantId), entry, { onceSince: createdAt });',
    kind: 'logged',
    reason: 'the log row of an export that staff asked for, by its first slice, before it reads',
  },
  {
    file: 'lifecycle/export.ts',
    expression: 'await commitChange(getTenantDb(tenantId), {',
    kind: 'own-change',
    reason: 'the row `tenant.exported` at the end of an export that staff asked for (T12HS13)',
  },
  {
    file: 'restore/engine.ts',
    expression: 'commitChange(getTenantDb(run.tenantId), {',
    kind: 'own-change',
    reason:
      'tenantEntry: the entries of a run in the log of its tenant, with the staff id: the first one before anything of the tenant is read (the look of a start at the log is inside that change, and its refusal is logged as the end of the run), written by a pass for tenantRestore.preview, start and cancel, which open no tenant',
  },
  {
    file: 'restore/engine.ts',
    expression: 'const live = getTenantDb(ctx.run.tenantId);',
    kind: 'exempt',
    reason: `checkingPhase: ${PHASE}`,
  },
  {
    file: 'restore/engine.ts',
    expression: 'snapshotTenantDb(this.run.tenantId, this.override(',
    kind: 'exempt',
    reason: `the snapshot of the phase context: ${PHASE}`,
  },
  {
    file: 'restore/swap.ts',
    expression: 'const db = getTenantDb(run.tenantId);',
    kind: 'exempt',
    reason: `swappingPhase: ${PHASE}`,
  },
  {
    file: 'restore/swap.ts',
    expression: 'return await getTenantDb(run.tenantId).read(async (tx) => {',
    kind: 'exempt',
    reason: `decideSwap, the run's own lock and entry, called by the phases and the end of a run: ${PHASE}`,
  },
  {
    file: 'restore/stage.ts',
    expression: 'const tables = await getTenantDb(run.tenantId).read(',
    kind: 'exempt',
    reason: `stagingPhase: ${PHASE}`,
  },
  {
    file: 'restore/access.ts',
    expression: 'const live = getTenantDb(ctx.run.tenantId);',
    kind: 'exempt',
    reason: `excludedUsers of the access phase: ${PHASE}`,
  },
  {
    file: 'restore/access.ts',
    expression: 'await commitChange(getTenantDb(ctx.run.tenantId), {',
    kind: 'own-change',
    reason: `countLeaversAnew of the access phase: its one change reads and writes only the dates of leaving and logs itself without a name, with the id of the run as request: ${PHASE}`,
  },
  {
    file: 'restore/deleted.ts',
    expression: 'const liveOf = (ctx: PhaseContext) => getTenantDb(ctx.run.tenantId);',
    kind: 'exempt',
    reason: `countDeleted and countTaken, called by countingPhase only (ids and versions): ${PHASE}`,
  },
  {
    file: 'restore/count.ts',
    expression: 'const live = (ctx: PhaseContext) => getTenantDb(ctx.run.tenantId);',
    kind: 'exempt',
    reason: `the counts of the checking phase: ${PHASE}`,
  },
  {
    file: 'restore/count.ts',
    expression: '// `getTenantDb(tenantId)` and the admin platform role',
    kind: 'comment',
    reason: 'a comment of a restore phase; opens nothing',
  },
  {
    file: 'restore/replay.ts',
    expression: "/** The tenant's live data (`getTenantDb(tenantId)`). */",
    kind: 'comment',
    reason: 'a comment of a restore phase; opens nothing',
  },
  {
    file: 'restore/replay.ts',
    expression: "/** The tenant's data in the snapshot (`snapshotTenantDb`). */",
    kind: 'comment',
    reason: 'a comment of a restore phase; opens nothing',
  },
  {
    file: 'restore/source.ts',
    expression: 'that `snapshotTenantDb` and',
    kind: 'comment',
    reason: 'a comment of the restore source; opens nothing',
  },
  {
    file: 'restore/source.ts',
    expression: 'what `snapshotTenantDb`/`snapshotPlatformDb` take.',
    kind: 'comment',
    reason: 'a comment of the restore source; opens nothing',
  },
  {
    file: 'staff-tasks/kinds/record-storage.ts',
    expression: 'const state = await getTenantDb(tenantId).read(async (tx) => ({',
    kind: 'logged',
    reason: `the work of recordStorage.tenant ${TASK}`,
  },
  {
    file: 'staff-tasks/kinds/record-storage.ts',
    expression: 'const loaded = await loadConfigInput(tenantId);',
    kind: 'logged',
    reason: `the keys of the record types in the answer of recordStorage.tenant ${TASK}`,
  },
  {
    file: 'staff-tasks/kinds/advertising-funds.ts',
    expression: 'const opened = (context: StaffTaskContext) => getTenantDb(loggedTenant(context));',
    kind: 'logged',
    reason: `the work of advertisingFunds.fees.setTenant and funds.get, list, adjust, refund and compare ${TASK}`,
  },
  {
    file: 'staff-tasks/kinds/totals-rollups.ts',
    expression: 'return { db: getTenantDb(tenantId), schema };',
    kind: 'logged',
    reason: `the work of totalsRollups.tenant, create, rebuild and setEnabled ${TASK}`,
  },
  {
    file: 'staff-tasks/kinds/experiments.ts',
    expression: 'return getTenantDb(tenantId);',
    kind: 'logged',
    reason: `the work of experiments.list, get, events, report, forecast, applies.list, decide and undo, after the record of the look ${TASK}`,
  },
  {
    file: 'staff-tasks/kinds/experiments.ts',
    expression: 'const db = shows ? await shown(context) : getTenantDb(loggedTenant(context));',
    kind: 'logged',
    reason: `the work of experiments.create, start, setShares and stop ${TASK}`,
  },
  {
    file: 'procedures/jobs.ts',
    expression:
      'const productOpener: JobsQueueOpener = async (databaseId) => queueReader(databaseId);',
    kind: 'exempt',
    reason:
      "the job queue of a whole tenant database by the reach of the database, through the functions `jobs.staff_*`, which reach the queue's tables and no tenant row; what jobs.retry and jobs.discard change in the tenant is a staff task (staff-tasks/kinds/jobs.ts)",
  },
  {
    file: 'experiments/staff-read.ts',
    expression: 'await commitStaffRead(getTenantDb(tenantId), staff, now);',
    kind: 'logged',
    reason: `noteStaffRead (the daily record of a look and its notification; it reads the configuration and the roles of the tenant), the first thing of experiments.list, get, events, report, forecast, applies.list, decide and undo ${TASK}`,
  },
  {
    file: 'fleet/rollouts/one-off.ts',
    expression: 'const db = getTenantDb(tenantId);',
    kind: 'logged',
    reason: `enter: it writes the log row itself, before the target is begun and anything is read: ${ONE_OFF}`,
  },
  {
    file: 'fleet/rollouts/one-off.ts',
    expression: 'const versionsOf = (tenantId: string) => listVersions(getTenantDb(tenantId));',
    kind: 'logged',
    reason: `the versions of the tenant once the target was begun, and what another writer wrote, after the log row: ${ONE_OFF}`,
  },
  {
    file: 'fleet/rollouts/one-off.ts',
    expression: 'const own = getTenantDb(tenantId);',
    kind: 'logged',
    reason: `ownUpgrade: whether the log has the change of this rollout, for a target that was begun, so after the log row: ${ONE_OFF}`,
  },
  {
    file: 'staff-tasks/runner.ts',
    expression: 'await writeAccessRow(getTenantDb(tenantId), entry);',
    kind: 'logged',
    reason:
      'the runner of the staff tasks (T12HS07a): it writes the log row of a task itself, before the work begins (test/staff-tasks/runner.test.ts)',
  },
  {
    file: 'staff-tasks/kinds/jobs.ts',
    expression: 'const open = (tenantId: string): TenantDb => getTenantDb(tenantId);',
    kind: 'logged',
    reason:
      'the work of the staff tasks jobs.retry and jobs.discard (T12HS07b), run by the runner alone, after the log row (test/staff-tasks/kinds.test.ts)',
  },
  {
    file: 'staff-tasks/kinds/payments.ts',
    expression: 'const rows = await getTenantDb(tenantId).read((tx) =>',
    kind: 'logged',
    reason: `the work of payments.refunds.open ${TASK}`,
  },
  {
    file: 'staff-tasks/kinds/payments.ts',
    expression: 'getTenantDb(tenantId),',
    kind: 'logged',
    reason: `the work of payments.refunds.cancel, which cancelRefund does on this database ${TASK}`,
  },
  {
    file: 'automations/queue-results.ts',
    expression: 'const db = getTenantDb(tenantId);',
    kind: 'exempt',
    reason:
      'queueJob of the automations part of the fleet tick (worker or cron, no staff request): asks whether an event of the job automations.results waits, and writes one, a change that logs itself',
  },
  {
    file: 'experiments/close.ts',
    expression: 'await stopTenantTest(getTenantDb(tenantId), SYSTEM, testId, why, opts);',
    kind: 'exempt',
    reason: `closeTest: ${TESTS_TICK}`,
  },
  {
    file: 'experiments/close.ts',
    expression: 'const db = getTenantDb(tenantId);',
    kind: 'exempt',
    reason: `closeAndLook: ${TESTS_TICK}`,
  },
  {
    file: 'experiments/steps/mend-index.ts',
    expression: 'return getTenantDb(tenantId).read((tx) =>',
    kind: 'exempt',
    reason: `wrongRows: ${TESTS_TICK}`,
  },
  {
    file: 'experiments/steps/upkeep.ts',
    expression: 'const db = getTenantDb(tenantId);',
    kind: 'exempt',
    reason: `upkeepStep: ${TESTS_TICK}`,
  },
];

/** The files that open a tenant only through `staffTenantDb`: they name no tenant opener at all. */
const MOVED = ['procedures/audit.ts', 'procedures/tenant-config.ts', 'procedures/sites.ts'];

/** The files that leave the tenant's work to the queue it has (T12HS09b), and how they wait for it. */
const BY_QUEUE = [
  ['procedures/export.ts', 'lookedAfter('],
  ['procedures/delete.ts', 'lookedAfter('],
  ['procedures/tenant-restore.ts', 'startPass('],
] as const;

/** The files whose tenant work is staff tasks: they open no tenant at all. */
const BY_TASK = [
  'procedures/jobs.ts',
  'procedures/record-storage.ts',
  'procedures/totals-rollups.ts',
  'procedures/experiments.ts',
  'procedures/lifecycle.ts',
  'procedures/payments.ts',
  'procedures/advertising/funds.ts',
  'procedures/upgrades.ts',
];

/**
 * Staff request paths that pass through background folders or other packages, each with its
 * verdict: `logged` (a row in the tenant's log before any read), `exempt` (no tenant's rows read
 * on a tenant database), each with the file and the function that proves it.
 */
const REQUEST_PATHS = [
  {
    procedure: 'fleet.health',
    file: 'fleet/health.ts',
    name: 'readTenantHealth',
    verdict: 'exempt',
    reason: 'reads the platform rows the health tick wrote; not an opener',
  },
  {
    procedure: 'tenantRestore.preview, tenantRestore.start, tenantRestore.cancel',
    file: 'restore/engine.ts',
    name: 'tenantEntry',
    verdict: 'logged',
    reason:
      'the pass commits the tenant change with the staff id for them (own change, enterRun and endCancel)',
  },
  {
    procedure: 'rollouts.rollback',
    file: 'fleet/rollouts/control.ts',
    name: 'rollbackTarget',
    verdict: 'logged',
    reason:
      'the work of the staff task rollouts.rollback in its one tenant, run by the runner alone, after the log row (test/staff-tasks/kinds.test.ts)',
  },
  {
    procedure: 'rollouts.create, rollouts.start, rollouts.pause, rollouts.resume, rollouts.cancel',
    file: 'fleet/rollouts/control.ts',
    name: 'transition',
    verdict: 'exempt',
    reason: 'change the platform row of the rollout only; the tick plans and applies later',
  },
  {
    procedure: 'totalsRollups.tenant, create, rebuild, setEnabled',
    file: 'staff-tasks/kinds/totals-rollups.ts',
    name: 'publishedConfigOf',
    verdict: 'logged',
    reason: `the published configuration is read by @erp/server ${TASK}`,
  },
  {
    procedure:
      'experiments.list, experiments.get, experiments.events, experiments.report, experiments.forecast, experiments.applies.list, experiments.decide, experiments.undo',
    file: 'experiments/staff-read.ts',
    name: 'noteStaffRead',
    verdict: 'logged',
    reason: `the daily record of a look (@erp/server commitStaffRead, which reads the configuration and the roles of the tenant through tenantAdmins) ${TASK}`,
  },
  {
    procedure: 'recordStorage.tenant',
    file: 'staff-tasks/kinds/record-storage.ts',
    name: 'loadConfigInput',
    verdict: 'logged',
    reason: `the configuration read of @erp/config/server ${TASK}`,
  },
] as const;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (entry.name.endsWith('.ts')) out.push(path);
  }
  return out.sort();
}

/** The text with every import declaration blanked (its lines kept): an import opens nothing. */
const withoutImports = (text: string): string =>
  text.replace(/^import\s[\s\S]*?\bfrom\s*['"][^'"\n]+['"];?$/gm, (found) =>
    found.replace(/[^\n]/g, ''),
  );

interface SourceFile {
  rel: string;
  text: string;
}

/** The lines of `files` that name an opener without an entry, and how often each entry was met. */
function scan(files: readonly SourceFile[]): { unlisted: string[]; used: Map<Entry, number> } {
  const used = new Map<Entry, number>();
  const unlisted: string[] = [];
  for (const { rel, text } of files) {
    if (rel === 'tenant-access.ts') continue;
    withoutImports(text)
      .split('\n')
      .forEach((line, n) => {
        if (!OPENER.test(line)) return;
        const matches = ENTRIES.filter((e) => e.file === rel && line.includes(e.expression));
        if (matches.length !== 1) unlisted.push(`${rel}:${n + 1}: ${line.trim()}`);
        for (const e of matches) used.set(e, (used.get(e) ?? 0) + 1);
      });
  }
  return { unlisted, used };
}

describe('the source guard', () => {
  const files = sourceFiles(SRC).map((path) => ({
    rel: relative(SRC, path),
    text: readFileSync(path, 'utf8'),
  }));

  it('finds no opener outside tenant-access.ts and the named entries', () => {
    const { unlisted, used } = scan(files);
    expect(unlisted).toEqual([]);
    // Each entry names exactly one place: a stale or doubled entry fails.
    expect(
      ENTRIES.filter((e) => used.get(e) !== 1).map((e) => `${e.file}: ${e.expression}`),
    ).toEqual([]);
    for (const e of ENTRIES) expect(e.reason.length, e.expression).toBeGreaterThan(10);
  });

  it('reports an unlisted call of each opener, the indirect ones included', () => {
    const source = (call: string) =>
      [
        "import { loadConfigInput } from '@erp/config/server';",
        "import { openQueue } from '@erp/db/queue';",
        'export const read = impl.some.read.handler(async ({ input }) => {',
        `  return ${call};`,
        '});',
      ].join('\n');
    const calls = [
      'loadConfigInput(input.tenantId)',
      "openQueue({ databaseId: 'main' })",
      'getTenantDb(input.tenantId)',
      'snapshotTenantDb(input.tenantId, at)',
      'purgeTenantData(input.tenantId)',
      'hasFunds(input.tenantId)',
      'settleFundsForDeletion(input.tenantId)',
      'forgetPersonal(input.tenantId, input.userId)',
    ];
    for (const call of calls) {
      const rel = 'procedures/new.ts';
      expect(scan([{ rel, text: source(call) }]).unlisted).toEqual([`${rel}:4: return ${call};`]);
    }
    // An entry is for its own file and expression: another call in a listed file is reported too.
    for (const rel of ['staff-tasks/kinds/record-storage.ts', 'procedures/jobs.ts']) {
      const added = scan([{ rel, text: source('loadConfigInput(input.tenantId)') }]).unlisted;
      expect(added).toEqual([`${rel}:4: return loadConfigInput(input.tenantId);`]);
    }
  });

  it('what only the work of a staff task may call is called by its kinds alone (T12HS08a)', () => {
    /** The files of `src/` that name `name`, less the one that defines it and those that hand it on. */
    const callers = (name: string, home?: string) =>
      files
        .filter((f) => {
          const text = withoutImports(f.text).replace(/^export \{[^}]*\} from .*$/gm, '');
          return f.rel !== home && new RegExp(`\\b${name}\\b`).test(text);
        })
        .map((f) => f.rel);
    // They open the tenant themselves: the runner's log row comes first.
    expect(callers('noteStaffRead', 'experiments/staff-read.ts')).toEqual([
      'staff-tasks/kinds/experiments.ts',
    ]);
    expect(callers('publishedConfigOf')).toEqual(['staff-tasks/kinds/totals-rollups.ts']);
    // It works on the database it is given, and asks the provider.
    expect(callers('cancelRefund', 'payments/cancel-refund.ts')).toEqual([
      'staff-tasks/kinds/payments.ts',
    ]);
    // No log row: a number, a workspace that is only being made, a probe of no tenant (T12HS09a).
    expect(callers('countPosted', 'lifecycle/documents.ts')).toEqual([
      'staff-tasks/kinds/tenants.ts',
    ]);
    expect(callers('provision\\(signupId')).toEqual(['staff-tasks/kinds/provision.ts']);
    expect(callers('await runIsolationCheck', 'fleet/isolation.ts')).toEqual([
      'staff-tasks/kinds/isolation.ts',
    ]);
    expect(callers('sendWaitingEvents', 'lifecycle/waiting-events.ts')).toEqual([
      'staff-tasks/kinds/tenants.ts',
    ]);
    // They work on the database they are given.
    for (const [home, kinds] of [
      ['procedures/totals-rollups.ts', 'staff-tasks/kinds/totals-rollups.ts'],
      ['procedures/experiments.ts', 'staff-tasks/kinds/experiments.ts'],
    ] as const) {
      const text = files.find((f) => f.rel === home)?.text ?? '';
      const work = [
        ...text.matchAll(
          /^export (?:const|async function|function) (\w+)(?: = )?\(\s*(?:by|db):/gm,
        ),
      ].map((m) => m[1] as string);
      expect(work.length, home).toBe(home.endsWith('experiments.ts') ? 12 : 4);
      // The requests of the same file name them in a type at most.
      const requests = text.slice(text.search(/^export const \w+ = impl\./m));
      for (const name of work) {
        expect(callers(name, home), name).toEqual([kinds]);
        expect(requests, name).not.toMatch(new RegExp(`(?<!typeof )\\b${name}\\b`));
      }
    }
  });

  it('the kinds of experiments.* that show a test write the record of a look before they open it', () => {
    const text = files.find((f) => f.rel === 'staff-tasks/kinds/experiments.ts')?.text ?? '';
    const start = text.indexOf('async function shown(');
    expect(start).toBeGreaterThan(0);
    const body = text.slice(start, text.indexOf('\n}\n', start));
    const noted = body.indexOf('await noteStaffRead(');
    expect(noted).toBeGreaterThan(0);
    expect(body.indexOf('getTenantDb(')).toBeGreaterThan(noted);
    expect(text.match(/\bnoteStaffRead\(/g)).toHaveLength(1);
    // Every read goes that way, and the two moves that say how a test stands.
    expect(text).toContain('await read(await shown(context), input)');
    const shows = [...text.matchAll(/^moves<\w+>\('([\w.]+)'[^;]*shows: true[^;]*;/gm)];
    expect(shows.map((m) => m[1])).toEqual(['experiments.decide', 'experiments.undo']);
  });

  it('no staff procedure runs the units of the experiments tick, whose openers are exempt', () => {
    const TICK =
      /\b(closeTenantTests|closeAndLook|forgetTenant|mendIndexRows|experimentsPart|PLATFORM_TICK_STEPS|closingStep|purgeUnitsStep|upkeepStep|mendIndexStep|returnsStep|dueUnitsStep|verdictsStep|recheckStep|watchStep)\b/;
    const named = (f: SourceFile) =>
      TICK.test(f.text) || /experiments\/(close|tick|walk|steps\/)/.test(f.text);
    expect(
      files.filter((f) => f.rel.startsWith('procedures/') && named(f)).map((f) => f.rel),
    ).toEqual([]);
    // The folder is reached from the fleet alone (its tick, and the alert rules of TAB2's figures and
    // of TAB3, which read platform rows), apart from the files of the staff API and the record of a
    // look, which its staff tasks write.
    const importers = files.filter(
      (f) =>
        !f.rel.startsWith('experiments/') && /from '\.\.?\/(\.\.\/)?experiments\//.test(f.text),
    );
    expect(importers.map((f) => f.rel).sort()).toEqual([
      'fleet/alert-rules.ts',
      'fleet/tick.ts',
      'procedures/experiments.ts',
      'staff-tasks/kinds/experiments.ts',
    ]);
    const kinds = files.find((f) => f.rel === 'staff-tasks/kinds/experiments.ts')?.text ?? '';
    expect(kinds.match(/from '\.\.\/\.\.\/experiments\/[\w-]+\.ts'/g)).toEqual([
      "from '../../experiments/staff-read.ts'",
    ]);
    const procedure = files.find((f) => f.rel === 'procedures/experiments.ts')?.text ?? '';
    expect(procedure.match(/from '\.\.\/experiments\/[\w-]+\.ts'/g)?.sort()).toEqual([
      "from '../experiments/apply.ts'",
      "from '../experiments/baseline.ts'",
      "from '../experiments/policy.ts'",
      "from '../experiments/reason.ts'",
      "from '../experiments/report.ts'",
      "from '../experiments/store.ts'",
    ]);
    const rules = files.find((f) => f.rel === 'fleet/alert-rules.ts')?.text ?? '';
    expect(rules.match(/from '\.\.\/experiments\/[\w-]+\.ts'/g)).toEqual([
      "from '../experiments/alerts.ts'",
      "from '../experiments/figures.ts'",
    ]);
    // None of them opens a tenant outside the entry above, nor do the files of the rules and those
    // they read with.
    for (const name of [
      ...['alerts', 'applies', 'apply', 'baseline', 'figures', 'policy', 'reason', 'report'],
      ...['store', 'verdict'],
    ]) {
      const text = files.find((f) => f.rel === `experiments/${name}.ts`)?.text;
      expect(text, name).toBeDefined();
      expect(OPENER.test(text ?? ''), name).toBe(false);
    }
  });

  it('exports, deletions and restores open no tenant in the request: a pass does, which they wait for (T12HS09b)', () => {
    for (const [rel, waits] of BY_QUEUE) {
      const text = files.find((f) => f.rel === rel)?.text ?? '';
      expect(text, rel).toContain(waits);
      expect(OPENER.test(text), rel).toBe(false);
      expect(text, rel).not.toMatch(/staffTenantDb|tenantReach|runOperationInline|advanceRun/);
    }
    const restore = files.find((f) => f.rel === 'procedures/tenant-restore.ts')?.text ?? '';
    // Each of the three leaves its entry to the run.
    expect(restore.match(/\.\.\.leftOver/g)).toHaveLength(3);
  });

  it('the two moved files name no tenant opener at all, comments and imports included', () => {
    for (const rel of MOVED) {
      const file = files.find((f) => f.rel === rel);
      expect(file, rel).toBeDefined();
      expect(DIRECT.test(file?.text ?? ''), rel).toBe(false);
      expect(file?.text, rel).toContain('staffTenantDb');
    }
    expect(files.find((f) => f.rel === 'tenant-access.ts')?.text).toContain('getTenantDb(');
  });

  it('the files whose tenant work is staff tasks name no opener, not staffTenantDb either (T12HS07b, T12HS08a to T12HS08d)', () => {
    for (const rel of BY_TASK) {
      const text = files.find((f) => f.rel === rel)?.text ?? '';
      expect(text, rel).toMatch(/\brunStaffTask\b/);
      expect(DIRECT.test(text), rel).toBe(false);
      expect(text, rel).not.toMatch(/staffTenantDb|tenantReach/);
    }
  });

  it('tenants.ts and templates.ts open no tenant database, not through staffTenantDb either (T12HS06)', () => {
    for (const rel of ['procedures/tenants.ts', 'procedures/templates.ts', 'config/reported.ts']) {
      const file = files.find((f) => f.rel === rel);
      expect(file, rel).toBeDefined();
      expect(OPENER.test(file?.text ?? ''), rel).toBe(false);
      expect(file?.text, rel).not.toMatch(/staffTenantDb|getPublished|tenantReach/);
    }
  });

  it('a function with a default opener is called by the tick and the staff tasks alone (T12HS10)', () => {
    const WITH_DEFAULT =
      /(?<!function )\b(planTenantUpgrade|applyUpgrade|rollbackUpgrade|rollbackTarget)\b(?= ?\()|\?\? applyUpgrade\b/;
    const callers = files.filter((f) =>
      WITH_DEFAULT.test(f.text.replace(/^\s*(\/\/|\*).*$/gm, '')),
    );
    expect(callers.map((f) => f.rel)).toEqual([
      // `applyUpgrade` plans with the other of its own file.
      'config/upgrade.ts',
      // `rollbackTarget`, which the kind calls.
      'fleet/rollouts/control.ts',
      'fleet/rollouts/one-off.ts',
      'fleet/rollouts/plan.ts',
      'fleet/rollouts/waves.ts',
      'staff-tasks/kinds/upgrades.ts',
    ]);
    // No staff procedure runs the units of the rollout tick, whose openers are exempt above.
    const TICK =
      /\b(planRolloutPage|runRolloutTick|applyRunningRollout|recheck\w+|upgradeWrittenOf)\b/;
    expect(
      files.filter((f) => f.rel.startsWith('procedures/') && TICK.test(f.text)).map((f) => f.rel),
    ).toEqual([]);
  });

  it('makes a link to a stored file of a tenant in two places, each after its log row', () => {
    const SIGN = '.signGet(';
    const signing = files.filter((f) => f.rel !== 'lifecycle/ops-store.ts');
    expect(signing.filter((f) => f.text.includes(SIGN)).map((f) => f.rel)).toEqual([
      'procedures/lifecycle.ts',
    ]);
    const text = files.find((f) => f.rel === 'procedures/lifecycle.ts')?.text ?? '';
    const parts = text.split(SIGN);
    expect(parts).toHaveLength(3);
    for (const before of parts.slice(0, 2)) {
      const handler = before.slice(before.lastIndexOf('.handler('));
      expect(handler).toContain('await logLink(context, ');
    }
    // The row is that of a staff task; only a tenant that is gone gets none.
    const start = text.indexOf('async function logLink(');
    const body = text.slice(start, text.indexOf('\n}\n', start));
    expect(body).toContain('if (!tenant) return false;');
    expect(body).toContain('await runStaffTask<{ ok: true }>(context, kind, tenantId, input);');
  });

  it('names each request path through a background folder or another package', () => {
    for (const path of REQUEST_PATHS) {
      const file = files.find((f) => f.rel === path.file);
      expect(file?.text, `${path.procedure}: ${path.file}`).toContain(path.name);
      expect(path.reason.length).toBeGreaterThan(10);
    }
    // The exempt background paths open nothing themselves.
    const isolation = files.find((f) => f.rel === 'fleet/isolation.ts')?.text ?? '';
    expect(OPENER.test(isolation)).toBe(false);
    const health = files.find((f) => f.rel === 'fleet/health.ts')?.text ?? '';
    const start = health.indexOf('export async function readTenantHealth');
    expect(start).toBeGreaterThan(0);
    const body = health.slice(start, health.indexOf('\n}\n', start));
    expect(OPENER.test(body)).toBe(false);
  });
});

// ---------- the procedures ----------

const staff = staffApp();
let owner: StaffTestSession;
let a: TestTenant;
let b: TestTenant;
let c: TestTenant;
let r: TestTenant;
let templateId: string;
const tenants: TestTenant[] = [];
const opened: StaffTenantAccessEntry[] = [];
useOwnWork(() => tenants.map((t) => t.tenantId));

interface LogRow extends Row {
  id: string;
  action: string;
  staff: string | null;
  user_id: string | null;
  object_kind: string;
  object_id: string;
  detail: unknown;
}

/** The tenant's `staff_access.*` rows, oldest first, through `AUDIT_LOG_SOURCE`. */
const accessRows = (tenantId: string): Promise<LogRow[]> =>
  getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query<LogRow>(
      `select a.id::text as id, a.action, a.actor_staff_id::text as staff,
              a.actor_user_id::text as user_id, a.object_kind, a.object_id, a.detail
         from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action like 'staff\\_access.%'
        order by a.at, a.id`,
      [tenantId],
    ),
  );

/** The folders of the object store and the ops store, the file's own. */
let stores: ReturnType<typeof stubStores>;

/** A finished rollout with tenant A as its one applied target; resolves to its id. */
async function doneRollout(): Promise<string> {
  const actor = { userId: null, staffId: owner.staffId, requestId: newId() };
  const { id } = await createRollout(
    { templateId, version: 1, selector: { tenantIds: [a.tenantId] }, observeMinutes: 0 },
    actor,
  );
  await withConn('migrator', 'platform', async (conn) => {
    await conn.query(
      `update platform.rollouts set state = 'done', finished_at = now() where id = $1::uuid`,
      [id],
    );
    await conn.query(
      `insert into platform.rollout_targets
         (rollout_id, tenant_id, wave, state, from_version, config_version, planned_at, applied_at)
       values ($1::uuid, $2::uuid, 1, 'applied', 1, 2, now(), now())`,
      [id, a.tenantId],
    );
  });
  return id;
}

/** Calls a procedure; `tenants.export` answers a stream, read to its end. */
async function call(procedure: string, input: unknown): Promise<number> {
  if (procedure !== 'tenants.export')
    return (await staff.call(procedure, input, owner.cookie)).status;
  const res = await staff.fetch(
    new Request(`https://${ADMIN_TEST_HOST}/api/rpc/tenants/export`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: `https://${ADMIN_TEST_HOST}`,
        cookie: owner.cookie,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  await res.arrayBuffer();
  return res.status;
}

/** A source with a window and nothing else (the request never opens a snapshot). */
const windowOnly: RestoreSource = {
  kind: 'fake',
  window: async () => new Date(0),
  open: () => Promise.reject(new RestoreSourceError('source_unavailable', 'not in this test')),
  reopen: () => Promise.reject(new RestoreSourceError('source_unavailable', 'not in this test')),
  close: async () => {},
  sweep: async () => 0,
};

beforeAll(async () => {
  stores = stubStores();
  setStaffTenantAccessForTests({ opened: (entry) => void opened.push(entry) });
  [owner, a, b, c, r] = await Promise.all([
    signInStaff('owner'),
    createTestTenant(),
    createTestTenant(),
    createTestTenant(),
    createTestTenant(),
  ]);
  tenants.push(a, b, c, r);
  // The restore tenant was made 10 minutes ago, as far as a restore sees.
  await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `update platform.tenants set created_at = now() - interval '10 minutes' where id = $1::uuid`,
      [r.tenantId],
    ),
  );
  // A published template version, the target of `upgrades.*`.
  const key = `lg_${newId().replaceAll('-', '').slice(-12)}`;
  const made = await staff.call('templates.create', { key, name: `Template ${key}` }, owner.cookie);
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  templateId = (made.data as { id: string }).id;
  const type = newId();
  const applied = await staff.call(
    'templates.draftApply',
    {
      templateId,
      draftRev: 0,
      ops: [
        {
          op: 'add',
          object: {
            id: type,
            kind: 'record_type',
            key: 'company',
            body: { name: { en: 'Company' }, pluralName: { en: 'Companies' }, storage: 'json' },
          },
        },
      ],
    },
    owner.cookie,
  );
  expect(applied.status, JSON.stringify(applied.data)).toBe(200);
  const published = await staff.call('templates.publish', { templateId }, owner.cookie);
  expect(published.status, JSON.stringify(published.data)).toBe(200);
}, HOOK_MS);

afterAll(async () => {
  setDbRole('client');
  setStaffTenantAccessForTests(null);
  for (const t of tenants) {
    await withConn('dispatch', t.target, async (conn) => {
      await conn.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
    });
  }
  await withConn('migrator', 'platform', async (conn) => {
    await conn.query(
      `delete from platform.rollout_targets where rollout_id in
         (select id from platform.rollouts where template_id = $1::uuid)`,
      [templateId],
    );
    await conn.query('delete from platform.rollouts where template_id = $1::uuid', [templateId]);
  });
  await withConn('migrator', 'platform', (conn) =>
    conn.query('delete from platform.tenant_restore_runs where tenant_id = any($1::uuid[])', [
      tenants.map((t) => t.tenantId),
    ]),
  );
  await withConn('migrator', 'platform', (conn) =>
    conn.query('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [
      tenants.map((t) => t.tenantId),
    ]),
  );
  for (const t of tenants) await purgeTenant(t.tenantId);
  vi.unstubAllEnvs();
  for (const dir of [stores.opsDir, stores.objectsDir]) {
    rmSync(dir, { recursive: true, force: true });
  }
}, HOOK_MS);

interface Case {
  procedure: string;
  access: StaffTenantAccess;
  /** `reach`: a pass wrote the row, by the reach of the database. */
  role: StaffTenantRole | 'reach';
  input: () => unknown | Promise<unknown>;
  /** The tenants the call logs in (default: tenant A). */
  logged?: () => string[];
}

const target = () => ({ templateId, version: 1 });

const CASES: Case[] = [
  {
    procedure: 'tenants.export',
    access: 'export',
    role: 'reach',
    input: () => ({ tenantId: a.tenantId }),
  },
  {
    procedure: 'audit.list',
    access: 'audit_read',
    role: 'admin',
    input: () => ({ tenantId: a.tenantId }),
  },
  // Refused (the tenant has no such website), after the row.
  {
    procedure: 'staff.sites.get',
    access: 'sites_read',
    role: 'admin',
    input: () => ({ tenantId: a.tenantId, siteId: newId() }),
  },
  {
    procedure: 'staff.sites.look',
    access: 'sites_read',
    role: 'admin',
    input: () => ({ tenantId: a.tenantId, siteId: newId(), versionId: newId() }),
  },
  {
    procedure: 'staff.sites.clear',
    access: 'sites_write',
    role: 'admin',
    input: () => ({
      tenantId: a.tenantId,
      siteId: newId(),
      versionId: newId(),
      flagId: newId(),
      reason: 'a logged clearing',
    }),
  },
  {
    procedure: 'staff.sites.stop',
    access: 'sites_write',
    role: 'admin',
    input: () => ({
      tenantId: a.tenantId,
      siteId: newId(),
      code: 'fraud',
      reason: 'a logged stop',
    }),
  },
  {
    procedure: 'staff.sites.endStop',
    access: 'sites_write',
    role: 'admin',
    input: () => ({
      tenantId: a.tenantId,
      siteId: newId(),
      expectedRev: 1,
      reason: 'a logged end',
    }),
  },
  // Only with an automation that makes websites is the company's database opened.
  {
    procedure: 'staff.sites.build',
    access: 'sites_write',
    role: 'admin',
    input: () => {
      setSiteBuilder(async () => ({ buildId: 'never' }));
      return { tenantId: a.tenantId, siteId: newId() };
    },
  },
  // Given to a company that may not have the names it is refused before its database is opened
  // (../sites/main-domain.test.ts); taken, as here, the company's log has its row.
  {
    procedure: 'staff.sites.giveMainDomain',
    access: 'sites_write',
    role: 'admin',
    input: () => ({
      tenantId: a.tenantId,
      siteId: newId(),
      on: false,
      reason: 'a logged taking',
    }),
  },
  {
    procedure: 'tenantConfig.draftGet',
    access: 'config_read',
    role: 'client',
    input: () => ({ tenantId: a.tenantId }),
  },
  {
    procedure: 'tenantConfig.versions',
    access: 'config_read',
    role: 'client',
    input: () => ({ tenantId: a.tenantId }),
  },
  {
    procedure: 'tenantConfig.draftApply',
    access: 'config_write',
    role: 'client',
    input: () => ({ tenantId: a.tenantId, expectedRev: 0, ops: [] }),
  },
  {
    procedure: 'tenantConfig.draftDiscard',
    access: 'config_write',
    role: 'client',
    input: () => ({ tenantId: a.tenantId, expectedRev: 0 }),
  },
  {
    procedure: 'tenantConfig.publish',
    access: 'config_write',
    role: 'client',
    input: () => ({ tenantId: a.tenantId, baseVersion: 0, expectedRev: 0 }),
  },
  {
    procedure: 'tenantConfig.rollback',
    access: 'config_write',
    role: 'client',
    input: () => ({ tenantId: a.tenantId, toVersion: 1 }),
  },
  {
    procedure: 'upgrades.plan',
    access: 'upgrade',
    role: 'reach',
    // One row per tenant of the call; a tenant named twice is one tenant.
    input: () => ({ tenantIds: [a.tenantId, c.tenantId, a.tenantId], target: target() }),
    logged: () => [a.tenantId, c.tenantId],
  },
  {
    procedure: 'upgrades.apply',
    access: 'upgrade',
    role: 'reach',
    input: () => ({ tenantIds: [a.tenantId, c.tenantId], target: target() }),
    logged: () => [a.tenantId, c.tenantId],
  },
  {
    procedure: 'upgrades.rollback',
    access: 'upgrade',
    role: 'reach',
    input: () => ({ tenantId: a.tenantId }),
  },
  {
    procedure: 'rollouts.rollback',
    access: 'upgrade',
    role: 'reach',
    input: async () => ({ rolloutId: await doneRollout() }),
  },
];

describe('each moved procedure logs in its tenant first', () => {
  it('docs/ARCHITECTURE.md names each of them in the row of its access', () => {
    const doc = readFileSync(
      new URL('../../../../docs/ARCHITECTURE.md', import.meta.url),
      'utf8',
    ).split('\n');
    for (const { procedure, access } of CASES) {
      const row = doc.find((line) => line.startsWith(`| \`${access}\` |`));
      expect(row, access).toBeDefined();
      // The table writes the first procedure of a group in full and the others by their name.
      const name = procedure.split('.').at(-1);
      expect(row, procedure).toMatch(new RegExp(`\`(\\w+\\.)?${name}\``));
    }
  });

  it.each(CASES.map((c) => [c.procedure, c] as const))('%s', async (_name, testCase) => {
    const input = await testCase.input();
    const logged = testCase.logged?.() ?? [a.tenantId];
    const before = new Map<string, Set<string>>();
    for (const id of logged) before.set(id, new Set((await accessRows(id)).map((row) => row.id)));
    const from = opened.length;

    const status = await call(testCase.procedure, input);
    expect(status, testCase.procedure).toBeLessThan(500);

    for (const id of logged) {
      const fresh = (await accessRows(id)).filter((row) => !before.get(id)?.has(row.id));
      expect(fresh, `${testCase.procedure} in ${id}`).toHaveLength(1);
      expect(fresh[0]).toMatchObject({
        action: `staff_access.${testCase.access}`,
        staff: owner.staffId,
        user_id: null,
        object_kind: 'tenant',
        object_id: id,
      });
      // Exactly the procedure and the staff member's name (`owner`): no input, no email.
      expect(fresh[0]?.detail).toEqual({ procedure: testCase.procedure, staffName: 'owner' });
    }
    // The role each site opened with, as before the log.
    const handed = opened.slice(from);
    expect(handed.map((e) => e.tenantId).sort()).toEqual([...logged].sort());
    for (const e of handed) {
      expect(e).toMatchObject({
        role: testCase.role,
        access: testCase.access,
        procedure: testCase.procedure,
        staffId: owner.staffId,
      });
    }
    // The second tenant's log holds nothing of it.
    expect(await accessRows(b.tenantId)).toEqual([]);
  });

  it('writes the event staff_access.logged with the access, once per row', async () => {
    const rows = await accessRows(a.tenantId);
    const events = await getTenantDb(a.tenantId, 'admin').read((tx) =>
      tx.query<{ payload: { access: string } }>(
        `select o.payload from ${OUTBOX_SOURCE} o
          where o.tenant_id = $1::uuid and o.topic = 'staff_access.logged'`,
        [a.tenantId],
      ),
    );
    expect(events.map((e) => e.payload.access).sort()).toEqual(
      rows.map((row) => row.action.replace('staff_access.', '')).sort(),
    );
  });
});

describe('while the deletion of the tenant runs', () => {
  /** Runs `fn` while tenant A has a deletion in `state` (its lease far ahead: no tick takes it). */
  async function whileDeleting<T>(state: 'queued' | 'running', fn: () => Promise<T>): Promise<T> {
    const id = newId();
    await withConn('migrator', 'platform', (conn) =>
      conn.query(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, not_before, lease_until)
         values ($1::uuid, $2::uuid, 'delete', $3, now() + interval '1 day',
                 case when $3 = 'running' then now() + interval '1 day' end)`,
        [id, a.tenantId, state],
      ),
    );
    try {
      return await fn();
    } finally {
      await withConn('migrator', 'platform', (conn) =>
        conn.query('delete from platform.tenant_operations where id = $1::uuid', [id]),
      );
    }
  }

  // A row written now could miss the deletion's last retained file and be purged unkept.
  it.each(CASES.map((c) => [c.procedure, c] as const))(
    '%s is refused in it, unlogged and unopened',
    async (procedure, testCase) => {
      const input = await testCase.input();
      const before = (await accessRows(a.tenantId)).length;
      const from = opened.length;
      const res = await whileDeleting('running', () => staff.call(procedure, input, owner.cookie));
      if (['upgrades.plan', 'upgrades.apply'].includes(procedure)) {
        // One outcome per tenant: this one's is the generic code, the other tenant goes on.
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        const { results } = res.data as { results: { tenantId: string; code?: string }[] };
        expect(results.find((o) => o.tenantId === a.tenantId)?.code).toBe('CONFLICT');
      } else if (procedure === 'rollouts.rollback') {
        expect(res.data).toMatchObject({ rolledBack: 0, refused: [{ tenantId: a.tenantId }] });
      } else {
        expect(res.status, JSON.stringify(res.data)).toBe(409);
        expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'deletion_running' } });
      }
      expect(await accessRows(a.tenantId)).toHaveLength(before);
      expect(opened.slice(from).filter((e) => e.tenantId === a.tenantId)).toEqual([]);
    },
  );

  it('hands out nothing when the deletion began while the log row was being written', async () => {
    // The look before the row found no deletion; one is claimed before the row commits. Its tail
    // may be over before the row is there, so the row may go unkept: nothing may be read for it.
    const id = newId();
    const from = opened.length;
    setStaffTenantAccessForTests({
      write: async () => {
        await withConn('migrator', 'platform', (conn) =>
          conn.query(
            `insert into platform.tenant_operations
               (id, tenant_id, kind, state, not_before, lease_until)
             values ($1::uuid, $2::uuid, 'delete', 'running', now() + interval '1 day',
                     now() + interval '1 day')
             on conflict do nothing`,
            [id, a.tenantId],
          ),
        );
      },
      opened: (entry) => void opened.push(entry),
    });
    try {
      const res = await staff.call('audit.list', { tenantId: a.tenantId }, owner.cookie);
      expect(res.status, JSON.stringify(res.data)).toBe(409);
      expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'deletion_running' } });
    } finally {
      setStaffTenantAccessForTests({ opened: (entry) => void opened.push(entry) });
      await withConn('migrator', 'platform', (conn) =>
        conn.query('delete from platform.tenant_operations where id = $1::uuid', [id]),
      );
    }
    expect(opened.slice(from)).toEqual([]);
  });

  it('says why when a deletion that failed past its line closed the database, and only then', async () => {
    const id = newId();
    const setState = (state: string | null) =>
      withConn('migrator', 'tenant', (conn) =>
        conn.query('select hosting.set_state($1::uuid, $2, null)', [a.tenantId, state]),
      );
    const from = opened.length;
    const ask = () => staff.call('audit.list', { tenantId: a.tenantId }, owner.cookie);
    await setState('read_only');
    try {
      // A move of the tenant's database is no deletion.
      expect((await ask()).data).not.toMatchObject({ code: 'CONFLICT' });
      await withConn('migrator', 'platform', (conn) =>
        conn.query(
          `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
           values ($1::uuid, $2::uuid, 'delete', 'failed', '{"phase": "purge"}')`,
          [id, a.tenantId],
        ),
      );
      const res = await ask();
      expect(res.status, JSON.stringify(res.data)).toBe(409);
      expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'deletion_begun' } });
      // Any other failure of the row stays what it is.
      await setState('active');
      setStaffTenantAccessForTests({
        write: () => Promise.reject(new Error('no row')),
        opened: (entry) => void opened.push(entry),
      });
      expect((await ask()).data).not.toMatchObject({ code: 'CONFLICT' });
    } finally {
      setStaffTenantAccessForTests({ opened: (entry) => void opened.push(entry) });
      await setState('active');
      await withConn('migrator', 'platform', (conn) =>
        conn.query('delete from platform.tenant_operations where id = $1::uuid', [id]),
      );
    }
    expect(opened.slice(from)).toEqual([]);
  });

  it('goes on while the deletion only waits: its rows are still to be kept', async () => {
    const res = await whileDeleting('queued', () =>
      staff.call('audit.list', { tenantId: a.tenantId }, owner.cookie),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  });

  it('can look the deletion up through the index of the open operations', async () => {
    // On an empty copy with the table's own indexes, less the one on `state`: which of the two the
    // planner takes for a handful of rows hangs on the statistics of the moment.
    const plan = await withConn('migrator', 'platform', async (conn) => {
      await conn.query(
        'create temp table ops_copy (like platform.tenant_operations including indexes)',
      );
      await conn.query('drop index pg_temp.ops_copy_state_not_before_idx');
      await conn.query('set enable_seqscan = off');
      const rows = await conn.query<Record<string, string>>(
        `explain ${DELETION_RUNNING_SQL.replace('platform.tenant_operations', 'pg_temp.ops_copy')}`,
        [a.tenantId],
      );
      return rows.map((row) => row['QUERY PLAN']).join('\n');
    });
    expect(plan).toContain('ops_copy_tenant_id_kind_idx');
    expect(plan).toMatch(/Index Cond: .*tenant_id.*kind/);
  });
});

describe('the sites without a role of their own keep the process role', () => {
  // `tenantConfig.*` opened the tenant with a bare `getTenantDb(id)`, the process
  // role: the staff server sets `admin` when it starts (`apps/admin/server/index.ts`, `hosted.ts`), the
  // tests leave `client`. They still open with whichever it is.
  it.each([['tenantConfig.draftGet', () => ({ tenantId: a.tenantId })]] as const)(
    '%s opens on admin when the process runs as admin',
    async (procedure, input) => {
      const given = await input();
      const from = opened.length;
      setDbRole('admin');
      try {
        expect(await call(procedure, given), procedure).toBeLessThan(500);
      } finally {
        setDbRole('client');
      }
      const handed = opened.slice(from);
      expect(handed.map((e) => [e.tenantId, e.role])).toEqual([[a.tenantId, 'admin']]);
    },
  );
});

describe('tenantRestore logs through its own change', () => {
  it('finds the rows of requestRun and cancelRun with the staff id', async () => {
    const actor = () => ({ staffId: owner.staffId, requestId: newId(), via: 'api' as const });
    const at = new Date(Date.now() - 120_000);
    const { runId } = await requestRun(
      { tenantId: r.tenantId, at, reason: 'logged test reason' },
      actor(),
      { source: windowOnly },
    );
    expect(await cancelRun(runId, actor(), { source: windowOnly })).toEqual({ state: 'cancelled' });
    const rows = await getTenantDb(r.tenantId, 'admin').read((tx) =>
      tx.query<{ action: string; staff: string | null; user_id: string | null }>(
        `select a.action, a.actor_staff_id::text as staff, a.actor_user_id::text as user_id
           from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.object_id = $2
          order by a.at, a.id`,
        [r.tenantId, runId],
      ),
    );
    expect(rows).toEqual([
      { action: 'tenant.restore.requested', staff: owner.staffId, user_id: null },
      { action: 'tenant.restore.cancelled', staff: owner.staffId, user_id: null },
    ]);
  });
});

describe('the helper', () => {
  const contextOf = (staffId: string, procedure: string): AdminContext => {
    const requestId = newId();
    return {
      requestId,
      staff: { staffId, roleKey: 'owner', secondFactor: true },
      permissions: [],
      audit: staffAuditScope({ staffId, procedure, input: {}, requestId }),
    } as unknown as AdminContext;
  };

  it('writes one row per request and tenant, and leaves out a name that is an email', async () => {
    const email = `logged.${newId().slice(-12)}@staff.test`;
    const staffId = await ensureStaffUser(
      { email, name: email, roleKey: 'owner', totpSecret: null },
      staffTestAuth(),
    );
    const context = contextOf(staffId, 'audit.list');
    const before = (await accessRows(c.tenantId)).length;
    const first = await staffTenantDb(context, c.tenantId, 'audit_read', 'admin');
    const second = await staffTenantDb(context, c.tenantId, 'audit_read', 'admin');
    expect(first.tenantId).toBe(c.tenantId);
    expect(second.tenantId).toBe(c.tenantId);
    const rows = await accessRows(c.tenantId);
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({ staff: staffId, detail: { procedure: 'audit.list' } });
    expect(rows.at(-1)?.detail).toEqual({ procedure: 'audit.list' });
  });

  it('refuses a request without a procedure path, writing nothing', async () => {
    const context = { ...contextOf(owner.staffId, 'audit.list'), audit: {} } as AdminContext;
    const before = (await accessRows(c.tenantId)).length;
    await expect(staffTenantDb(context, c.tenantId, 'audit_read', 'admin')).rejects.toThrow(
      /procedure path/,
    );
    expect(await accessRows(c.tenantId)).toHaveLength(before);
  });
});

describe('fail closed', () => {
  it('rollouts.rollback refuses a tenant whose row cannot be written, unread', async () => {
    const rolloutId = await doneRollout();
    const before = (await accessRows(a.tenantId)).length;
    const from = opened.length;
    setStaffTenantAccessForTests({
      write: () => {
        throw new Error('the log row cannot be written (test)');
      },
      opened: (entry) => void opened.push(entry),
    });
    try {
      const res = await staff.call('rollouts.rollback', { rolloutId }, owner.cookie);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toEqual({
        rolledBack: 0,
        refused: [{ tenantId: a.tenantId, code: 'ERROR' }],
        left: 0,
      });
    } finally {
      setStaffTenantAccessForTests({ opened: (entry) => void opened.push(entry) });
    }
    expect(opened.slice(from)).toEqual([]);
    expect(await accessRows(a.tenantId)).toHaveLength(before);
  });

  it('answers an error and hands out no database when the row cannot be written', async () => {
    let tried = 0;
    setStaffTenantAccessForTests({
      write: () => {
        tried += 1;
        throw new Error('the log row cannot be written (test)');
      },
      opened: (entry) => void opened.push(entry),
    });
    try {
      const before = (await accessRows(a.tenantId)).length;
      const from = opened.length;
      const draft = await staff.call(
        'tenantConfig.draftGet',
        { tenantId: a.tenantId },
        owner.cookie,
      );
      expect(draft.status).toBeGreaterThanOrEqual(400);
      expect(tried).toBe(1);
      // No database was handed out, so no tenant reader ran; nothing of the rows committed.
      expect(opened.slice(from)).toEqual([]);
      expect(await accessRows(a.tenantId)).toHaveLength(before);
    } finally {
      setStaffTenantAccessForTests({ opened: (entry) => void opened.push(entry) });
    }
  });
});
