// Shared helpers of the KPI commands. Every function that touches a file takes the repository
// root as an optional last argument (the tests of `tools/kpi/test` pass a temporary folder).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const targets = {
  K1: '0 leaks over >= 40 cases',
  K2: '100% of >= 500 cases',
  K3: 'list p95 <= 300 ms, grouped total <= 1000 ms',
  K4: '0 failed of >= 5000; 0 jobs lost or run twice',
  K5: 'signup <= 60 s, provisioning <= 5 s',
  K6: 'navigation p95 <= 150 ms, shell <= 350 kB gzip',
  K7: '100% of fixtures',
};

export const kpiIds = Object.keys(targets);

// The readings of `pnpm kpi:move` (tools/kpi/move.mjs). Not among `targets`: that is the list of the
// product's own KPIs, each of which `kpi.json` must hold (validate.mjs, tools/checks/report.mjs).
export const moveTargets = {
  KDB5: '0 differing rows, 0 lost or wrong writes; other tenants unchanged but for their own writes',
  KDB6: 'read-only window <= 300 s for 1,000,000 records (fewer: max(60, 300 x n / 1,000,000) s)',
  KDB7: '0 failed of >= 5000 requests of other tenants; 0 failed reads of the moving one, writes refused only in the window',
};

// Both log tables of a database (the flag `logs` of `lifecycle.settings` decides which one a save
// writes; a fresh database, such as a KPI command's own, writes the new ones; track T11A): the audit
// rows of the new table and the rows of the old table without a twin in it, and the outbox rows of
// both. As `AUDIT_LOG_SOURCE` and `OUTBOX_SOURCE` of `logs.ts` in @erp/db, which the tools cannot
// import. For `from ${AUDIT_ALL} a` and `from ${OUTBOX_ALL} o`.
const AUDIT_COLUMNS =
  'tenant_id, id, at, actor_user_id, actor_staff_id, action, object_kind, object_id, detail, request_id';
const OUTBOX_COLUMNS =
  'tenant_id, id, topic, payload, created_at, available_at, attempts, processed_at';
export const AUDIT_ALL = `(select ${AUDIT_COLUMNS} from tenant.audit_log_v2
  union all
  select ${AUDIT_COLUMNS} from tenant.audit_log o
   where not exists (select from tenant.audit_log_v2 t where t.tenant_id = o.tenant_id and t.id = o.id))`;
export const OUTBOX_ALL = `(select ${OUTBOX_COLUMNS} from tenant.outbox_v2
  union all
  select ${OUTBOX_COLUMNS} from tenant.outbox)`;

const kpiPath = (root) => join(root, 'autobuild', 'kpi.json');

// The file as an object keyed by KPI id; a missing file reads as no readings.
export function readKpi(root = repoRoot) {
  const file = kpiPath(root);
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * Merges one reading into autobuild/kpi.json and keeps the other entries.
 * @param {string} id
 * @param {{ value: unknown, target?: unknown, pass: boolean, detail?: string, notBuilt?: string }} reading
 * @param {string} [root]
 */
export function writeReading(id, { value, target, pass, detail, notBuilt }, root = repoRoot) {
  const entry = { value, target: target ?? targets[id], pass };
  if (detail !== undefined) entry.detail = detail;
  if (notBuilt !== undefined) entry.notBuilt = notBuilt;
  const all = readKpi(root);
  all[id] = entry;
  const file = kpiPath(root);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
  return entry;
}

// The verdict of a reading: "pass" (a value that meets the target), "missed" (a value that does
// not) or "none" (no value, or no reading at all). A missed KPI is never a pass.
export function kpiVerdict(entry) {
  if (!entry || entry.value === null || entry.value === undefined) return 'none';
  return entry.pass === true ? 'pass' : 'missed';
}

// 1 when the arguments hold `--gate` and the reading is not a pass, else 0.
export function gateExit(entry, argv = process.argv) {
  return argv.includes('--gate') && kpiVerdict(entry) !== 'pass' ? 1 : 0;
}

// Writes the reading and says what the command should exit with; it does not touch `process`.
export function record(kpi, reading, argv = process.argv, root = repoRoot) {
  const entry = writeReading(kpi, reading, root);
  return { entry, verdict: kpiVerdict(entry), exitCode: gateExit(entry, argv) };
}

// The reading of a KPI whose measurement is not written yet.
export function notMeasured(id, root = repoRoot) {
  return writeReading(id, { value: null, pass: false, detail: 'not measured yet' }, root);
}

// The state files of every run: the run in progress (autobuild/state.json) and each finished
// run, which is kept under autobuild/archive/<run>/state.json.
function stateFiles(root) {
  const dir = join(root, 'autobuild');
  const files = [join(dir, 'state.json')];
  const archive = join(dir, 'archive');
  if (existsSync(archive)) {
    for (const run of readdirSync(archive).sort()) files.push(join(archive, run, 'state.json'));
  }
  return files.filter((file) => existsSync(file));
}

// True when the step, or a rescue replacement (the id followed by lowercase letters, such as
// S025a for S025), is done in the state of the run in progress or of a finished run. A missing
// or unreadable file is not built.
export function isBuilt(stepId, root = repoRoot) {
  return stateFiles(root).some((file) => {
    let state;
    try {
      state = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      return false;
    }
    return Object.entries(state?.steps ?? {}).some(
      ([id, step]) =>
        step?.status === 'done' &&
        (id === stepId || (id.startsWith(stepId) && /^[a-z]+$/.test(id.slice(stepId.length)))),
    );
  });
}

// True when this file is the entry point of the process (not an import).
export function isMain(metaUrl) {
  return process.argv[1] !== undefined && metaUrl === pathToFileURL(process.argv[1]).href;
}
