// T12GS02 (autobuild/SPEC.md Q12.119): every staff request that opens a tenant database leaves one
// row in that tenant's own audit log first, through `staffTenantDb` (`src/tenant-access.ts`).
// - The source guard: no `.ts` file of `src/` names a tenant opener (`getTenantDb`,
//   `snapshotTenantDb`, `purgeTenantData`), nor a function of another package that opens a tenant
//   database itself (`loadConfigInput`, `openQueue`), outside `tenant-access.ts` and the entries
//   below, each a file and the exact expression with its reason; the six moved files name none of
//   the tenant openers at all.
// - Each moved procedure, called through the staff app, leaves its `staff_access.<access>` row in
//   its tenant's log (read through `AUDIT_LOG_SOURCE`) and none in a second tenant's, opened with
//   the role the site had before (the helper's test seam records it).
// - `tenantRestore.*` logs through its own change: `requestRun` and `cancelRun` rows are found.
// - Fail closed: when the row cannot be written, `tenants.export` and `tenantConfig.draftGet`
//   answer an error and no tenant database was handed out, so nothing was read.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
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
  createTestTenant,
  grantTenantFeature,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { staffAuditScope } from '../../src/audit.ts';
import { ensureStaffUser } from '../../src/auth/index.ts';
import { createRollout } from '../../src/fleet/rollouts/index.ts';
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

const HOOK_MS = 60_000;
const SRC = new URL('../../src/', import.meta.url).pathname;
/** The tenant openers of `@erp/db`. */
const DIRECT = /\b(getTenantDb|snapshotTenantDb|purgeTenantData)\b/;
/** Those, and the functions of other packages the staff packages import that open one themselves. */
const OPENER = /\b(getTenantDb|snapshotTenantDb|purgeTenantData|loadConfigInput|openQueue)\b/;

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
    file: 'procedures/delete.ts',
    expression: 'await purgeTenantData(tenantId);',
    kind: 'exempt',
    reason: 'tenants.delete: the log goes with the tenant; platform.staff_audit keeps the record',
  },
  {
    file: 'config/upgrade.ts',
    expression: 'const openTenant: TenantOpener = (tenantId) => getTenantDb(tenantId);',
    kind: 'exempt',
    reason:
      'the default opener of planTenantUpgrade, applyUpgrade and rollbackUpgrade, for tools/seed and the rollout tick (no staff request); upgrades.* and rollouts.rollback pass staffTenantDb',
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
  'procedures/experiments.ts',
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

  it('the six moved files name no tenant opener at all, comments and imports included', () => {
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
  for (const t of tenants) await purgeTenant(t.tenantId);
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
    try {
      const before = (await accessRows(a.tenantId)).length;
      const exportsBefore = (await exportRows()).length;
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
