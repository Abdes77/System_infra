// T12GS02 (autobuild/SPEC.md Q12.119): every staff request that opens a tenant database leaves one
// row in that tenant's own audit log first, through `staffTenantDb` (`src/tenant-access.ts`).
// - The source guard: no `.ts` file of `src/` names a tenant opener (`getTenantDb`,
//   `snapshotTenantDb`, `purgeTenantData`), nor a function of another package that opens a tenant
//   database itself (`loadConfigInput`, `openQueue`), outside `tenant-access.ts` and the entries
//   below, each a file and the exact expression with its reason; the seven moved files name none of
//   the tenant openers at all.
// - Each moved procedure, called through the staff app, leaves its `staff_access.<access>` row in
//   its tenant's log (read through `AUDIT_LOG_SOURCE`) and none in a second tenant's, opened with
//   the role the site had before (the helper's test seam records it).
// - `tenantRestore.*` logs through its own change: `requestRun` and `cancelRun` rows are found.
// - Fail closed: when the row cannot be written, `tenants.export` and `tenantConfig.draftGet`
//   answer an error and no tenant database was handed out, so nothing was read.
// - The two links of T11F (`lifecycle.exportLink`, `archiveLink`) open no tenant database, but the
//   file behind them is the tenant's data: each leaves its row before the link is made, and no
//   link is answered without it. For a deleted tenant nothing is written: its log is gone.
// - While the tenant's deletion runs every one of them is refused (`deletion_running`), unlogged.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { TenantWriteTx, TestTenant } from '@erp/db';
import {
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  OUTBOX_SOURCE,
  type Row,
  setDbRole,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { dispatchDatabaseIds } from '@erp/db/queue';
import {
  closeConnections,
  createTestTenant,
  grantTenantFeature,
  purgeTenant,
  restoreProcessEnv,
  type ScratchQueue,
  scratchQueue,
  withConn,
} from '@erp/db/testing';
import { putAdsTask } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { staffAuditScope } from '../../src/audit.ts';
import { ensureStaffUser } from '../../src/auth/index.ts';
import { createRollout } from '../../src/fleet/rollouts/index.ts';
import { deleteTenant } from '../../src/lifecycle/delete.ts';
import { DELETION_RUNNING_SQL } from '../../src/lifecycle/operations.ts';
import { retainedKey } from '../../src/lifecycle/ops-store.ts';
import type { AdminContext } from '../../src/procedures/base.ts';
import { setJobsQueueOpener } from '../../src/procedures/jobs.ts';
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
import { testInput } from '../experiments/stories/input.ts';
import { stubStores } from '../lifecycle/delete-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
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
  /\b(getTenantDb|snapshotTenantDb|purgeTenantData|purgeTenantBatch|tenantRowsLeft|closeTenantToChanges|closeTenantUnless)\b/;
/** Those, and the functions of other packages the staff packages import that open one themselves. */
const OPENER =
  /\b(getTenantDb|snapshotTenantDb|purgeTenantData|purgeTenantBatch|tenantRowsLeft|closeTenantToChanges|closeTenantUnless|loadConfigInput|openQueue)\b/;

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
  'only an export operation runs it, and tenants.export, the one place that creates one, commits the log row (staff_access.export) through staffTenantDb first';
const PHASE = 'a job phase of a tenant restore (worker, no staff request); the run logs itself';

/** Every place of `src/` that may name a tenant opener, one expression each. */
const ENTRIES: readonly Entry[] = [
  {
    file: 'procedures/tenants.ts',
    expression: "getPublished(getTenantDb(id, 'admin'))",
    kind: 'exempt',
    reason: `tenants.get summary: ${T12H}`,
  },
  {
    file: 'procedures/templates.ts',
    expression: "getPublished(getTenantDb(t.id, 'admin'))",
    kind: 'exempt',
    reason: `template usage of templates.*: ${T12H}`,
  },
  {
    file: 'procedures/upgrades.ts',
    expression: "getPublished(getTenantDb(t.id, 'admin'))",
    kind: 'exempt',
    reason: `upgrades.candidates: ${T12H}`,
  },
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
    reason: `the same mark, unless there are posted documents that are not kept, open refunds, money at an advertising platform, or a kept table changed, counts and a yes or no only: ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: "keep.standing = await getTenantDb(tenantId, 'admin').read((tx) =>",
    kind: 'exempt',
    reason: `how many rows the kept tables have and a sum over them: ${DELETION}`,
  },
  {
    file: 'lifecycle/open-refunds.ts',
    expression: "return await getTenantDb(tenantId, 'admin').read(openRefunds);",
    kind: 'exempt',
    reason: `the count of the refunds a deletion waits for: ${DELETION}`,
  },
  {
    file: 'lifecycle/documents.ts',
    expression:
      "const n: unknown = await getTenantDb(tenantId, 'admin').read(countPostedDocuments);",
    kind: 'exempt',
    reason: `how many posted documents there are, a number only, which staff confirm: ${DELETION}`,
  },
  {
    file: 'lifecycle/documents.ts',
    expression: "return getTenantDb(tenantId, 'admin').read(async (tx) => {",
    kind: 'exempt',
    reason: `the posted documents kept before the purge: ${DELETION}`,
  },
  {
    file: 'lifecycle/documents.ts',
    expression: "const db = getTenantDb(tenantId, 'admin');",
    kind: 'exempt',
    reason: `the companies and the names of the fields, kept with them: ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression:
      "const posted: unknown = await getTenantDb(tenantId, 'admin').read(anyPostedDocuments);",
    kind: 'exempt',
    reason: `whether there are posted documents, which stop the automatic deletion and its notice (lifecycle tick, no staff request): ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: "const [row] = await getTenantDb(tenantId, 'admin').read((tx) =>",
    kind: 'exempt',
    reason: `the count of the files a deletion removes: ${DELETION}`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: "return getTenantDb(tenantId, 'admin').read(adsMoney);",
    kind: 'exempt',
    reason: `whether money lies at an advertising platform, yes or no: ${DELETION}; for one that stops there, and so leaves the tenant, platform.tenant_operations keeps who asked, when and the code`,
  },
  {
    file: 'lifecycle/delete.ts',
    expression: "return await getTenantDb(tenantId, 'admin').read(adsMoney);",
    kind: 'exempt',
    reason: `the same yes or no right before prepaid advertising money is settled: ${DELETION}; for one that stops there, as above`,
  },
  {
    file: 'lifecycle/retained.ts',
    expression: "return getTenantDb(tenantId, 'admin').read(async (tx) => {",
    kind: 'exempt',
    reason: `the audit rows kept before the purge: ${DELETION}`,
  },
  {
    file: 'lifecycle/export.ts',
    expression: "tenantDb: (tenantId) => getTenantDb(tenantId, 'admin'),",
    kind: 'logged',
    reason: `the live source of the export runner: ${EXPORT}`,
  },
  {
    file: 'lifecycle/branch.ts',
    expression: "if (!isBranchState(state)) return getTenantDb(tenantId, 'admin');",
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
    expression: "return getTenantDb(tenantId, 'admin').read(async (tx) => {",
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
    expression: "getTenantDb(tenantId, 'admin'),",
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
    expression: "deps.tenantDb ?? ((id: string) => getTenantDb(id, 'admin'))",
    kind: 'exempt',
    reason: `the fleet health tick (background, no staff request): ${T12H}`,
  },
  {
    file: 'fleet/health.ts',
    expression: "through `getPublished(getTenantDb(id, 'admin'))` and",
    kind: 'comment',
    reason: 'a comment of the health tick; opens nothing',
  },
  {
    file: 'fleet/health.ts',
    expression: "/** Seams of the health pass; the product uses `getTenantDb(id, 'admin')`",
    kind: 'comment',
    reason: 'a comment of the health tick; opens nothing',
  },
  {
    file: 'restore/engine.ts',
    expression: "await commitChange(getTenantDb(run.tenantId, 'admin'), {",
    kind: 'own-change',
    reason:
      'tenantEntry: requestRun and cancelRun (tenantRestore.preview, start, cancel) commit the tenant change with the staff id before anything of the tenant is read',
  },
  {
    file: 'restore/engine.ts',
    expression: "const live = getTenantDb(ctx.run.tenantId, 'admin');",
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
    expression: "const db = getTenantDb(run.tenantId, 'admin');",
    kind: 'exempt',
    reason: `swappingPhase: ${PHASE}`,
  },
  {
    file: 'restore/stage.ts',
    expression: "const tables = await getTenantDb(run.tenantId, 'admin').read(",
    kind: 'exempt',
    reason: `stagingPhase: ${PHASE}`,
  },
  {
    file: 'restore/access.ts',
    expression: "const live = getTenantDb(ctx.run.tenantId, 'admin');",
    kind: 'exempt',
    reason: `excludedUsers of the access phase: ${PHASE}`,
  },
  {
    file: 'restore/deleted.ts',
    expression: "const liveOf = (ctx: PhaseContext) => getTenantDb(ctx.run.tenantId, 'admin');",
    kind: 'exempt',
    reason: `countDeleted and countTaken, called by countingPhase only (ids and versions): ${PHASE}`,
  },
  {
    file: 'restore/deleted.ts',
    expression: 'const db = getTenantDb(run.tenantId);',
    kind: 'own-change',
    reason: `dropDeletedIndex of the finishing phase, its one change logs itself with the staff id of the run: ${PHASE}`,
  },
  {
    file: 'restore/count.ts',
    expression: "const live = (ctx: PhaseContext) => getTenantDb(ctx.run.tenantId, 'admin');",
    kind: 'exempt',
    reason: `the counts of the checking phase: ${PHASE}`,
  },
  {
    file: 'restore/count.ts',
    expression: "// `getTenantDb(tenantId, 'admin')` and the admin platform role",
    kind: 'comment',
    reason: 'a comment of a restore phase; opens nothing',
  },
  {
    file: 'restore/replay.ts',
    expression: "/** The tenant's live data (`getTenantDb(tenantId, 'admin')`). */",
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
    file: 'procedures/record-storage.ts',
    expression: 'const loaded = await loadConfigInput(tenantId);',
    kind: 'logged',
    reason:
      'typeKeys of recordStorage.tenant, called after staffTenantDb committed the log row (storage_read) of the same tenant',
  },
  {
    file: 'procedures/jobs.ts',
    expression: 'const productOpener: JobsQueueOpener = (databaseId) => openQueue({ databaseId });',
    kind: 'exempt',
    reason:
      "the job queue of a whole tenant database as erp_dispatch, which reaches the queue's tables and no tenant row; jobs.retry and jobs.discard open the tenant itself through staffTenantDb",
  },
  {
    file: 'procedures/jobs.ts',
    expression: '/** Opens the queue of one tenant database; the product opens `openQueue`',
    kind: 'comment',
    reason: 'a comment of the opener of the queues; opens nothing',
  },
  {
    file: 'procedures/jobs.ts',
    expression: "* product's `openQueue`; `null` restores the product opener.",
    kind: 'comment',
    reason: 'a comment of the test seam of the queues; opens nothing',
  },
  {
    file: 'experiments/staff-read.ts',
    expression: "await commitStaffRead(getTenantDb(tenantId, 'admin'), staff, now);",
    kind: 'logged',
    reason:
      'noteStaffRead of experiments.list, get, events, report and forecast (the daily record of a look and its notification), called by lookInto after staffTenantDb committed the log row (tests_read) of the same tenant: on a later look of the day it writes nothing, and it reads the configuration and the roles of the tenant for its notification',
  },
  {
    file: 'experiments/close.ts',
    expression:
      "await stopTenantTest(getTenantDb(tenantId, 'admin'), SYSTEM, testId, why, { now });",
    kind: 'exempt',
    reason: `closeTest: ${TESTS_TICK}`,
  },
  {
    file: 'experiments/close.ts',
    expression: "const db = getTenantDb(tenantId, 'admin');",
    kind: 'exempt',
    reason: `closeAndLook: ${TESTS_TICK}`,
  },
  {
    file: 'experiments/steps/mend-index.ts',
    expression: "return getTenantDb(tenantId, 'admin').read((tx) =>",
    kind: 'exempt',
    reason: `wrongRows: ${TESTS_TICK}`,
  },
  {
    file: 'experiments/steps/upkeep.ts',
    expression: "const db = getTenantDb(tenantId, 'admin');",
    kind: 'exempt',
    reason: `upkeepStep: ${TESTS_TICK}`,
  },
];

/** The files that open a tenant only through `staffTenantDb`: they name no tenant opener at all. */
const MOVED = [
  'procedures/export.ts',
  'procedures/audit.ts',
  'procedures/tenant-config.ts',
  'procedures/jobs.ts',
  'procedures/record-storage.ts',
  'procedures/totals-rollups.ts',
  'procedures/experiments.ts',
  'procedures/advertising/managed.ts',
];

/**
 * Staff request paths that pass through background folders or other packages, each with its
 * verdict: `logged` (a row in the tenant's log before any read), `exempt` (no tenant's rows read
 * on a tenant database), each with the file and the function that proves it.
 */
const REQUEST_PATHS = [
  {
    procedure: 'isolation.run',
    file: 'fleet/isolation.ts',
    name: 'probeIsolation',
    verdict: 'exempt',
    reason: 'probeIsolation reads no tenant rows and sets no tenant (a catalog and role probe)',
  },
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
    reason: 'requestRun and cancelRun commit the tenant change with the staff id (own change)',
  },
  {
    procedure: 'rollouts.rollback',
    file: 'fleet/rollouts/control.ts',
    name: 'rollbackRollout',
    verdict: 'logged',
    reason:
      'opens each tenant through its `open` option, which the procedure sets to staffTenantDb',
  },
  {
    procedure: 'rollouts.create, rollouts.start, rollouts.pause, rollouts.resume, rollouts.cancel',
    file: 'fleet/rollouts/control.ts',
    name: 'transition',
    verdict: 'exempt',
    reason: 'change the platform row of the rollout only; the tick plans and applies later',
  },
  {
    procedure: 'tenants.create',
    file: 'procedures/tenants.ts',
    name: 'provision',
    verdict: 'exempt',
    reason:
      'creates the tenant: @erp/server provision writes its first configuration through commitChange (its own audit rows); no existing tenant data is read',
  },
  {
    procedure: 'totalsRollups.tenant, create, rebuild, setEnabled',
    file: 'procedures/totals-rollups.ts',
    name: 'publishedConfigOf',
    verdict: 'logged',
    reason:
      'the published configuration is read by @erp/server after staffTenantDb logged the request',
  },
  {
    procedure:
      'experiments.list, experiments.get, experiments.events, experiments.report, experiments.forecast',
    file: 'experiments/staff-read.ts',
    name: 'noteStaffRead',
    verdict: 'logged',
    reason:
      'the daily record of a look (@erp/server commitStaffRead, which reads the configuration and the roles of the tenant through tenantAdmins) runs after staffTenantDb logged the request',
  },
  {
    procedure: 'recordStorage.tenant',
    file: 'procedures/record-storage.ts',
    name: 'loadConfigInput',
    verdict: 'logged',
    reason:
      'the configuration read of @erp/config/server runs after staffTenantDb logged the request',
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
    ];
    for (const call of calls) {
      const rel = 'procedures/new.ts';
      expect(scan([{ rel, text: source(call) }]).unlisted).toEqual([`${rel}:4: return ${call};`]);
    }
    // An entry is for its own file and expression: another call in a listed file is reported too.
    for (const rel of ['procedures/record-storage.ts', 'procedures/jobs.ts']) {
      const added = scan([{ rel, text: source('loadConfigInput(input.tenantId)') }]).unlisted;
      expect(added).toEqual([`${rel}:4: return loadConfigInput(input.tenantId);`]);
    }
  });

  it('recordStorage.tenant reads the configuration after the log row', () => {
    const text = files.find((f) => f.rel === 'procedures/record-storage.ts')?.text ?? '';
    const handler = text.slice(text.indexOf('export const recordStorageTenant'));
    const logged = handler.indexOf('await staffTenantDb(');
    expect(logged).toBeGreaterThan(0);
    expect(handler.indexOf('typeKeys(')).toBeGreaterThan(logged);
    // The one place that calls it.
    expect(text.match(/\btypeKeys\(/g)).toHaveLength(2);
  });

  it('totalsRollups.* read the configuration after the log row', () => {
    const text = files.find((f) => f.rel === 'procedures/totals-rollups.ts')?.text ?? '';
    const handlers = text.split('.handler(').slice(1);
    expect(handlers).toHaveLength(4);
    for (const handler of handlers) {
      const logged = handler.indexOf('await staffTenantDb(');
      expect(logged).toBeGreaterThan(0);
      expect(handler.indexOf('await schemaOf(')).toBeGreaterThan(logged);
    }
  });

  it('experiments.* writes the record of a look after the log row, in one place', () => {
    const text = files.find((f) => f.rel === 'procedures/experiments.ts')?.text ?? '';
    const start = text.indexOf('async function lookInto(');
    expect(start).toBeGreaterThan(0);
    const body = text.slice(start, text.indexOf('\n}\n', start));
    const logged = body.indexOf("await opened(context, tenantId, 'tests_read')");
    expect(logged).toBeGreaterThan(0);
    expect(body.indexOf('noteStaffRead(')).toBeGreaterThan(logged);
    // The one call of it in `src/`, and the one place that opens a tenant to read its tests.
    const callers = files.filter((f) => /\bnoteStaffRead\(/.test(withoutImports(f.text)));
    expect(callers.map((f) => f.rel).sort()).toEqual([
      'experiments/staff-read.ts',
      'procedures/experiments.ts',
    ]);
    expect(text.match(/\bnoteStaffRead\(/g)).toHaveLength(1);
    // Every other open of a tenant in the file is `opened`, which is `staffTenantDb`.
    expect(text.match(/\bstaffTenantDb\(/g)).toHaveLength(1);
  });

  it('no staff procedure runs the units of the experiments tick, whose openers are exempt', () => {
    const TICK =
      /\b(closeTenantTests|closeAndLook|forgetTenant|mendIndexRows|experimentsPart|PLATFORM_TICK_STEPS|closingStep|purgeUnitsStep|upkeepStep|mendIndexStep)\b/;
    const named = (f: SourceFile) =>
      TICK.test(f.text) || /experiments\/(close|tick|walk|steps\/)/.test(f.text);
    expect(
      files.filter((f) => f.rel.startsWith('procedures/') && named(f)).map((f) => f.rel),
    ).toEqual([]);
    // The folder is reached from the fleet alone (its tick, and the alert rule of TAB2's figures),
    // apart from the four files of the staff API.
    const importers = files.filter(
      (f) =>
        !f.rel.startsWith('experiments/') && /from '\.\.?\/(\.\.\/)?experiments\//.test(f.text),
    );
    expect(importers.map((f) => f.rel).sort()).toEqual([
      'fleet/alert-rules.ts',
      'fleet/tick.ts',
      'procedures/experiments.ts',
    ]);
    const procedure = files.find((f) => f.rel === 'procedures/experiments.ts')?.text ?? '';
    expect(procedure.match(/from '\.\.\/experiments\/[\w-]+\.ts'/g)?.sort()).toEqual([
      "from '../experiments/baseline.ts'",
      "from '../experiments/report.ts'",
      "from '../experiments/staff-read.ts'",
      "from '../experiments/store.ts'",
    ]);
    const rules = files.find((f) => f.rel === 'fleet/alert-rules.ts')?.text ?? '';
    expect(rules.match(/from '\.\.\/experiments\/[\w-]+\.ts'/g)).toEqual([
      "from '../experiments/figures.ts'",
    ]);
    // None of the four opens a tenant outside the entry above, nor does the file of the rule.
    for (const name of ['baseline', 'figures', 'report', 'store']) {
      const file = files.find((f) => f.rel === `experiments/${name}.ts`);
      expect(file, name).toBeDefined();
      expect(OPENER.test(file?.text ?? ''), name).toBe(false);
    }
  });

  it('the deletion asks about money at the platforms in one place: a yes or no of two tables, for no staff request of its own', () => {
    // The entry above excuses the line that opens the tenant, not what is read under it. So the
    // question is held here: one statement over the tenant's deposits and balances that answers one
    // boolean, in three functions that do not leave the file and are called by the deletion alone.
    const text = files.find((f) => f.rel === 'lifecycle/delete.ts')?.text ?? '';
    const bodyOf = (head: string) => {
      const start = text.indexOf(head);
      expect(start, head).toBeGreaterThan(0);
      return text.slice(start, text.indexOf('\n}\n', start));
    };
    const question = bodyOf('\nasync function adsMoney(');
    expect(question).toContain('): Promise<boolean> {');
    expect(question.match(/\b(tenant|platform|auth|hosting)\.\w+/g)).toEqual([
      'tenant.ads_deposits',
      'tenant.ads_balances',
    ]);
    expect(question.match(/\.query\b/g)).toHaveLength(1);
    expect(question).toContain('tx.query<{ money: boolean }>(');
    expect(question).toContain('[tx.tenantId]');
    expect(question).toContain("if (typeof row?.money !== 'boolean') throw");
    expect(question.trimEnd().endsWith('return row.money;')).toBe(true);
    const asked = bodyOf('\nasync function adsMoneyOf(');
    expect(asked).toContain('): Promise<boolean> {');
    // Beside the tenant's own answer it reads whether the tenant has a place, of the platform.
    expect(asked.match(/\b(tenant|platform|auth|hosting)\.\w+/g)).toEqual(['platform.ads_slots']);
    expect(asked.trimEnd().endsWith("return getTenantDb(tenantId, 'admin').read(adsMoney);")).toBe(
      true,
    );
    // The third: the same question for a deletion that is about to settle prepaid money. It reads nothing
    // else, answers yes, no or "no answer", and logs an error only without its text's values.
    const before = bodyOf('\nasync function adsMoneyBeforeFunds(');
    expect(before).toContain('): Promise<boolean | null> {');
    expect(before).not.toMatch(/\b(tenant|platform|auth|hosting)\.\w+/);
    expect(before.match(/getTenantDb\(/g)).toHaveLength(1);
    expect(before).toContain("return await getTenantDb(tenantId, 'admin').read(adsMoney);");
    expect(before).toContain('scrubError(error)');
    expect(before.trimEnd().endsWith('return null;\n  }')).toBe(true);
    // None is exported, and no other file names one, a comment included.
    expect(text).not.toMatch(/export[^\n;]*\badsMoney(Of|BeforeFunds)?\b/);
    const named = files
      .filter((f) => /\badsMoney(Of|BeforeFunds)?\b/.test(f.text))
      .map((f) => f.rel);
    expect(named).toEqual(['lifecycle/delete.ts']);
    // The three callers: the first phase of the runner, every settling, and the transaction that ends the writes.
    const code = text
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .join('\n');
    expect(code.match(/\badsMoneyOf\(/g)).toHaveLength(2);
    expect(code).toContain(
      'if (await adsMoneyOf(tenantId, isAutomatic(operation))) return stoppedByMoney();',
    );
    expect(code.match(/\badsMoneyBeforeFunds\(/g)).toHaveLength(2);
    expect(code).toContain('const money = await adsMoneyBeforeFunds(tenantId);');
    // What follows its answer, as for the first: a yes stops the deletion, no answer is a wait.
    expect(code).toContain('if (money) return stoppedByMoney();');
    expect(code).toContain(
      "return waitForFunds({ reason: 'advertising_not_settled', unanswered: true });",
    );
    // The function itself, the read of each of the two others, and the transaction.
    expect(code.match(/\badsMoney\b/g)).toHaveLength(4);
    expect(code).toContain('if (await adsMoney(tx)) {');
  });

  it('the moved files name no tenant opener at all, comments and imports included', () => {
    for (const rel of MOVED) {
      const file = files.find((f) => f.rel === rel);
      expect(file, rel).toBeDefined();
      expect(DIRECT.test(file?.text ?? ''), rel).toBe(false);
      expect(file?.text, rel).toContain('staffTenantDb');
    }
    expect(files.find((f) => f.rel === 'tenant-access.ts')?.text).toContain('getTenantDb(');
  });

  it('a procedure that calls a function with a default opener passes staffTenantDb', () => {
    const WITH_DEFAULT = /\b(planTenantUpgrade|applyUpgrade|rollbackUpgrade|rollbackRollout)\(/;
    const callers = files.filter(
      (f) => f.rel.startsWith('procedures/') && WITH_DEFAULT.test(f.text),
    );
    expect(callers.map((f) => f.rel)).toEqual(['procedures/rollouts.ts', 'procedures/upgrades.ts']);
    for (const f of callers) expect(f.text, f.rel).toContain('staffTenantDb(');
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
const scratch: ScratchQueue[] = [];
const opened: StaffTenantAccessEntry[] = [];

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
const setStatusOfA = (status: string) =>
  withConn('migrator', 'platform', (conn) =>
    conn.query('update platform.tenants set status = $2 where id = $1::uuid', [a.tenantId, status]),
  );
/** Tenant `a`, closed until the test ends: `payments.refunds.*` are for a closed tenant only. */
async function closedForNow(): Promise<string> {
  await setStatusOfA('closed');
  onTestFinished(async () => void (await setStatusOfA('active')));
  return a.tenantId;
}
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

/** A `commitChange` that writes one outbox event in `t`; resolves to its id. */
const writeTestEvent = (t: TestTenant): Promise<string> =>
  commitChange(getTenantDb(t.tenantId), {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'loggedtest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx: TenantWriteTx) =>
      writeEvent(tx, { topic: `loggedtest.${newId().slice(-8)}.made`, payload: {} }),
    audit: () => ({}),
    events: () => [{ topic: 'loggedtest.noise', payload: {} }],
  });

/** A failure row of `jobs.failures` for an event of `t`; resolves to its id. */
async function addFailure(t: TestTenant): Promise<string> {
  const id = newId();
  const queue = scratch[0]?.queue;
  if (!queue) throw new Error('no scratch queue');
  await queue.failures.add({
    id,
    queue: 'interactive',
    job: 'loggedtest.made',
    tenantId: t.tenantId,
    outboxId: await writeTestEvent(t),
    attempts: 5,
    code: 'internal',
    message: 'it failed',
  });
  return id;
}

/** The folders of the object store and the ops store, the file's own. */
let stores: ReturnType<typeof stubStores>;

/** A finished export of tenant A, made through `tenants.export`; resolves to its operation. */
async function doneExport(): Promise<string> {
  const made = await staff.call('tenants.export', { tenantId: a.tenantId }, owner.cookie);
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  return (made.data as { operationId: string }).operationId;
}

/** A retained file of the audit log of `tenantId`, with its bytes; resolves to its id. */
async function plantArchive(tenantId: string): Promise<string> {
  const id = newId();
  const key = retainedKey(tenantId, 'audit', `2025-03-${id}`);
  const path = join(stores.opsDir, key);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, gzipSync('{"a":1}\n'));
  await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `insert into platform.retained_archives
         (id, tenant_id, kind, source, object_key, period_from, period_to, rows, bytes, sha256,
          expires_at)
       values ($1::uuid, $2::uuid, 'audit', 'archive', $3, '2025-03-01T00:00:00Z',
               '2025-04-01T00:00:00Z', 1, 28, 'x', '2033-01-01T00:00:00Z')`,
      [id, tenantId, key],
    ),
  );
  return id;
}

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
  await grantTenantFeature(a.tenantId, 'experiments.core');
  // The restore tenant was made 10 minutes ago, as far as a restore sees.
  await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `update platform.tenants set created_at = now() - interval '10 minutes' where id = $1::uuid`,
      [r.tenantId],
    ),
  );
  for (const databaseId of dispatchDatabaseIds()) {
    if (databaseId === 'main') scratch.push(await scratchQueue({ databaseId }));
  }
  setJobsQueueOpener(async () => {
    const queue = scratch[0]?.queue;
    if (!queue) throw new Error('no scratch queue');
    return queue;
  });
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
  setJobsQueueOpener(null);
  for (const t of tenants) {
    await withConn('dispatch', t.target, async (conn) => {
      await conn.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
      await conn.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
    });
  }
  for (const s of scratch) await s.drop();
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
  for (const table of ['tenant_operations', 'retained_archives']) {
    await withConn('migrator', 'platform', (conn) =>
      conn.query(`delete from platform.${table} where tenant_id = any($1::uuid[])`, [
        tenants.map((t) => t.tenantId),
      ]),
    );
  }
  for (const t of tenants) await purgeTenant(t.tenantId);
  vi.unstubAllEnvs();
  for (const dir of [stores.opsDir, stores.objectsDir]) {
    rmSync(dir, { recursive: true, force: true });
  }
}, HOOK_MS);

interface Case {
  procedure: string;
  access: StaffTenantAccess;
  role: StaffTenantRole;
  input: () => unknown | Promise<unknown>;
  /** The tenants the call logs in (default: tenant A). */
  logged?: () => string[];
}

const target = () => ({ templateId, version: 1 });

const CASES: Case[] = [
  {
    procedure: 'tenants.export',
    access: 'export',
    role: 'admin',
    input: () => ({ tenantId: a.tenantId }),
  },
  {
    procedure: 'lifecycle.exportLink',
    access: 'export',
    role: 'admin',
    input: async () => ({ operationId: await doneExport() }),
  },
  {
    procedure: 'lifecycle.archiveLink',
    access: 'audit_read',
    role: 'admin',
    input: async () => ({ archiveId: await plantArchive(a.tenantId) }),
  },
  {
    procedure: 'audit.list',
    access: 'audit_read',
    role: 'admin',
    input: () => ({ tenantId: a.tenantId }),
  },
  {
    procedure: 'recordStorage.tenant',
    access: 'storage_read',
    role: 'admin',
    input: () => ({ tenantId: a.tenantId }),
  },
  {
    procedure: 'totalsRollups.tenant',
    access: 'totals_read',
    role: 'admin',
    input: () => ({ tenantId: a.tenantId }),
  },
  // Refused (the tenant has no record type, no such rollup), after the row.
  {
    procedure: 'totalsRollups.create',
    access: 'totals_write',
    role: 'admin',
    input: () => ({
      tenantId: a.tenantId,
      typeId: newId(),
      dateField: null,
      dims: [],
      measures: [],
    }),
  },
  {
    procedure: 'totalsRollups.rebuild',
    access: 'totals_write',
    role: 'admin',
    input: () => ({ tenantId: a.tenantId, rollupId: newId() }),
  },
  {
    procedure: 'payments.refunds.open',
    access: 'payments_read',
    role: 'admin',
    input: async () => ({ tenantId: await closedForNow() }),
  },
  // Refused (the tenant has no such refund), after the row.
  {
    procedure: 'payments.refunds.cancel',
    access: 'payments_write',
    role: 'admin',
    input: async () => ({ tenantId: await closedForNow(), refundId: newId(), reason: 'why' }),
  },
  {
    procedure: 'totalsRollups.setEnabled',
    access: 'totals_write',
    role: 'admin',
    input: () => ({ tenantId: a.tenantId, rollupId: newId(), enabled: true }),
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
    role: 'client',
    // One row per tenant of the call; a tenant named twice is one tenant.
    input: () => ({ tenantIds: [a.tenantId, c.tenantId, a.tenantId], target: target() }),
    logged: () => [a.tenantId, c.tenantId],
  },
  {
    procedure: 'upgrades.apply',
    access: 'upgrade',
    role: 'client',
    input: () => ({ tenantIds: [a.tenantId, c.tenantId], target: target() }),
    logged: () => [a.tenantId, c.tenantId],
  },
  {
    procedure: 'upgrades.rollback',
    access: 'upgrade',
    role: 'client',
    input: () => ({ tenantId: a.tenantId }),
  },
  {
    procedure: 'rollouts.rollback',
    access: 'upgrade',
    role: 'client',
    input: async () => ({ rolloutId: await doneRollout() }),
  },
  {
    procedure: 'jobs.retry',
    access: 'job_retry',
    role: 'admin',
    input: async () => ({ id: await addFailure(a) }),
  },
  {
    procedure: 'jobs.discard',
    access: 'job_discard',
    role: 'admin',
    input: async () => ({ id: await addFailure(a) }),
  },
  {
    procedure: 'experiments.list',
    access: 'tests_read',
    role: 'client',
    input: () => ({ tenantId: a.tenantId }),
  },
  {
    procedure: 'experiments.get',
    access: 'tests_read',
    role: 'client',
    input: () => ({ tenantId: a.tenantId, testId: newId() }),
  },
  {
    procedure: 'experiments.events',
    access: 'tests_read',
    role: 'client',
    input: () => ({ tenantId: a.tenantId, testId: newId() }),
  },
  {
    procedure: 'experiments.report',
    access: 'tests_read',
    role: 'client',
    input: () => ({ tenantId: a.tenantId, testId: newId() }),
  },
  {
    procedure: 'experiments.forecast',
    access: 'tests_read',
    role: 'client',
    input: () => ({ tenantId: a.tenantId, testId: newId() }),
  },
  {
    procedure: 'experiments.create',
    access: 'tests_write',
    role: 'client',
    // No kind of this name: refused by the engine, after the database was opened.
    input: () => ({ ...testInput('loggedtest.kind'), tenantId: a.tenantId }),
  },
  {
    procedure: 'experiments.start',
    access: 'tests_write',
    role: 'client',
    input: () => ({ tenantId: a.tenantId, testId: newId(), rev: 1 }),
  },
  {
    procedure: 'experiments.setShares',
    access: 'tests_write',
    role: 'client',
    input: () => ({ tenantId: a.tenantId, testId: newId(), shares: { a: 5000, b: 5000 } }),
  },
  {
    procedure: 'experiments.stop',
    access: 'tests_write',
    role: 'client',
    input: () => ({ tenantId: a.tenantId, testId: newId(), reason: 'a logged stop' }),
  },
  // Two tasks of staff at tenant A, each of which needs the request: it is opened once.
  {
    procedure: 'advertising.tasks.list',
    access: 'advertising_read',
    role: 'admin',
    input: async () => {
      for (const code of ['trade_check', 'page_check'] as const) {
        await putAdsTask({
          tenantId: a.tenantId,
          platform: 'google',
          code,
          params: null,
          now: new Date().toISOString(),
        });
      }
      return { tenantId: a.tenantId };
    },
  },
  {
    procedure: 'advertising.tasks.add',
    access: 'advertising_write',
    role: 'admin',
    input: () => ({ tenantId: a.tenantId, platform: 'google', code: 'verification' }),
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
      } else if (procedure === 'advertising.tasks.list') {
        // The list is of every customer: this one's rows say that nobody could look.
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        const { tasks } = res.data as { tasks: { for: string; whyNot: string | null }[] };
        const ofStaff = tasks.filter((task) => task.for === 'staff');
        expect(ofStaff.map((task) => task.whyNot)).toEqual(['not_read', 'not_read']);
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
    const archiveId = await plantArchive(a.tenantId);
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
      for (const [procedure, input] of [
        ['audit.list', { tenantId: a.tenantId }],
        ['lifecycle.archiveLink', { archiveId }],
      ] as const) {
        const res = await staff.call(procedure, input, owner.cookie);
        expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(409);
        expect(res.data, procedure).toMatchObject({
          code: 'CONFLICT',
          data: { reason: 'deletion_running' },
        });
        expect(JSON.stringify(res.data), procedure).not.toContain('/api/ops/');
        await withConn('migrator', 'platform', (conn) =>
          conn.query('delete from platform.tenant_operations where id = $1::uuid', [id]),
        );
      }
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
  // `tenantConfig.*`, `upgrades.*` and `experiments.*` opened the tenant with a bare `getTenantDb(id)`, the
  // process role: the staff server sets `admin` when it starts (`apps/admin/server/index.ts`,
  // `hosted.ts`), the tests leave `client`. They still open with whichever it is.
  it.each([
    ['tenantConfig.draftGet', () => ({ tenantId: a.tenantId })],
    ['upgrades.rollback', () => ({ tenantId: a.tenantId })],
    ['upgrades.plan', () => ({ tenantIds: [a.tenantId], target: target() })],
    ['upgrades.apply', () => ({ tenantIds: [a.tenantId], target: target() })],
    ['rollouts.rollback', async () => ({ rolloutId: await doneRollout() })],
    ['experiments.list', () => ({ tenantId: a.tenantId })],
    ['experiments.report', () => ({ tenantId: a.tenantId, testId: newId() })],
    ['experiments.forecast', () => ({ tenantId: a.tenantId, testId: newId() })],
    ['experiments.stop', () => ({ tenantId: a.tenantId, testId: newId(), reason: 'as admin' })],
  ] as const)('%s opens on admin when the process runs as admin', async (procedure, input) => {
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
  });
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

describe('the links to stored files', () => {
  it('each link made is a row of its own, and a file that is not ready or gone leaves none', async () => {
    const operationId = await doneExport();
    const archiveId = await plantArchive(a.tenantId);
    const before = (await accessRows(a.tenantId)).length;
    for (const status of [200, 200]) {
      expect(await call('lifecycle.exportLink', { operationId })).toBe(status);
      expect(await call('lifecycle.archiveLink', { archiveId })).toBe(status);
    }
    expect((await accessRows(a.tenantId)).slice(before).map((row) => row.action)).toEqual([
      'staff_access.export',
      'staff_access.audit_read',
      'staff_access.export',
      'staff_access.audit_read',
    ]);
    await withConn('migrator', 'platform', async (conn) => {
      await conn.query(
        `update platform.tenant_operations set state = 'running' where id = $1::uuid`,
        [operationId],
      );
      await conn.query(
        'update platform.retained_archives set removed_at = now() where id = $1::uuid',
        [archiveId],
      );
    });
    try {
      expect(await call('lifecycle.exportLink', { operationId })).toBe(409);
      expect(await call('lifecycle.archiveLink', { archiveId })).toBe(404);
      expect(await accessRows(a.tenantId)).toHaveLength(before + 4);
    } finally {
      await withConn('migrator', 'platform', (conn) =>
        conn.query(`update platform.tenant_operations set state = 'done' where id = $1::uuid`, [
          operationId,
        ]),
      );
    }
  });

  it('answers no link when the row cannot be written', async () => {
    const operationId = await doneExport();
    const archiveId = await plantArchive(a.tenantId);
    const before = (await accessRows(a.tenantId)).length;
    setStaffTenantAccessForTests({
      write: () => {
        throw new Error('the log row cannot be written (test)');
      },
      opened: (entry) => void opened.push(entry),
    });
    try {
      for (const [procedure, input] of [
        ['lifecycle.exportLink', { operationId }],
        ['lifecycle.archiveLink', { archiveId }],
      ] as const) {
        const res = await staff.call(procedure, input, owner.cookie);
        expect(res.status, procedure).toBe(500);
        expect(JSON.stringify(res.data), procedure).not.toContain('/api/ops/');
      }
    } finally {
      setStaffTenantAccessForTests({ opened: (entry) => void opened.push(entry) });
    }
    expect(await accessRows(a.tenantId)).toHaveLength(before);
  });

  it('links a retained file of a deleted tenant and writes nothing where its log was', async () => {
    const d = await createTestTenant();
    tenants.push(d);
    const archiveId = await plantArchive(d.tenantId);
    expect(await call('lifecycle.archiveLink', { archiveId })).toBe(200);
    expect(await accessRows(d.tenantId)).toHaveLength(1);
    await deleteTenant(d.tenantId);
    const from = opened.length;
    // This process still knows the database of the tenant (`accessRows` reads through it).
    expect(await call('lifecycle.archiveLink', { archiveId })).toBe(200);
    expect(opened.slice(from)).toEqual([]);
    expect(await accessRows(d.tenantId)).toEqual([]);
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
    const exportRows = () =>
      withConn('migrator', 'platform', (conn) =>
        conn.query(
          `select 1 from platform.staff_audit
            where staff_id = $1::uuid and action = 'tenants.export' and target = $2`,
          [owner.staffId, `tenant:${a.tenantId}`],
        ),
      );
    const operations = () =>
      withConn('migrator', 'platform', (conn) =>
        conn.query(`select 1 from platform.tenant_operations where tenant_id = $1::uuid`, [
          a.tenantId,
        ]),
      );
    try {
      const before = (await accessRows(a.tenantId)).length;
      const exportsBefore = (await exportRows()).length;
      const operationsBefore = (await operations()).length;
      const from = opened.length;
      const exported = await call('tenants.export', { tenantId: a.tenantId });
      expect(exported).toBeGreaterThanOrEqual(400);
      const draft = await staff.call(
        'tenantConfig.draftGet',
        { tenantId: a.tenantId },
        owner.cookie,
      );
      expect(draft.status).toBeGreaterThanOrEqual(400);
      const tests = await call('experiments.list', { tenantId: a.tenantId });
      expect(tests).toBeGreaterThanOrEqual(400);
      expect(tried).toBe(3);
      // No database was handed out, so no tenant reader ran; nothing of the rows committed.
      expect(opened.slice(from)).toEqual([]);
      expect(await accessRows(a.tenantId)).toHaveLength(before);
      // Nor the staff row of the export: it is written after the tenant's row.
      expect(await exportRows()).toHaveLength(exportsBefore);
      // Nor an operation the tick would run without a row in the tenant's log.
      expect(await operations()).toHaveLength(operationsBefore);
    } finally {
      setStaffTenantAccessForTests({ opened: (entry) => void opened.push(entry) });
    }
  });

  it('experiments.list leaves no record of a look when the row cannot be written, and the row first when it can', async () => {
    // A tenant nobody of the staff opened: the daily record of the look is still to write.
    const d = await createTestTenant();
    tenants.push(d);
    const LOOK = 'experiments.staff_read';
    const inTenant = async () =>
      (
        await getTenantDb(d.tenantId, 'admin').read((tx) =>
          tx.query<{ action: string }>(
            `select a.action from ${AUDIT_LOG_SOURCE} a
              where a.tenant_id = $1::uuid and a.actor_staff_id = $2::uuid
              order by a.at, a.id`,
            [d.tenantId, owner.staffId],
          ),
        )
      ).map((row) => row.action);
    const inStaffAudit = async () =>
      (
        await withConn('migrator', 'platform', (conn) =>
          conn.query(
            `select 1 from platform.staff_audit
              where staff_id = $1::uuid and action = $2 and target = $3`,
            [owner.staffId, LOOK, `tenant:${d.tenantId}`],
          ),
        )
      ).length;
    expect(await inTenant()).toEqual([]);
    expect(await inStaffAudit()).toBe(0);
    const from = opened.length;
    let tried = 0;
    setStaffTenantAccessForTests({
      write: () => {
        tried += 1;
        throw new Error('the log row cannot be written (test)');
      },
      opened: (entry) => void opened.push(entry),
    });
    try {
      for (const [procedure, input] of [
        ['experiments.list', { tenantId: d.tenantId }],
        ['experiments.get', { tenantId: d.tenantId, testId: newId() }],
        ['experiments.events', { tenantId: d.tenantId, testId: newId() }],
        ['experiments.report', { tenantId: d.tenantId, testId: newId() }],
        ['experiments.forecast', { tenantId: d.tenantId, testId: newId() }],
      ] as const) {
        expect(await call(procedure, input), procedure).toBeGreaterThanOrEqual(500);
      }
    } finally {
      setStaffTenantAccessForTests({ opened: (entry) => void opened.push(entry) });
    }
    expect(tried).toBe(5);
    // Nothing was opened, so nothing of the look was written: no row, no notification, no staff row.
    expect(opened.slice(from)).toEqual([]);
    expect(await inTenant()).toEqual([]);
    expect(await inStaffAudit()).toBe(0);

    expect(await call('experiments.list', { tenantId: d.tenantId })).toBe(200);
    expect(await inTenant()).toEqual(['staff_access.tests_read', LOOK]);
    expect(await inStaffAudit()).toBe(1);
  });
});
