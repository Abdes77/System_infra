// K2: the permission matrix (docs/contracts/permissions.md §8, §2.10, §2.11, §2.12; docs/design/
// part-03.md D18). Runs every case of the frozen matrix through the record store on both storage
// settings, and beside it the preview matrix (`preview-matrix.test.ts`: every ordered pair of role
// sets under `intersectPolicies`, with `KF9_FULL=1` set for the run), the workflow principal
// matrix (`workflow-principal-matrix.test.ts`: every case of the frozen matrix as a run as a role
// under `buildServicePolicy`, and the generated cases of `coverIssues`), the key matrix
// (`packages/server/test/api-keys/matrix.test.ts`, design part 9, section 5: every case a single
// role can meet through `/api/v1` with a key of that role, KC3; with `KC3_FULL=1` set for the
// run), the views resolve file
// (`packages/config/test/views-resolve.test.ts`, design part 9, section 5: a view naming a field
// hidden from a user is not given to them, KC7), the webhook payload matrix
// (`packages/server/test/webhooks/payload-matrix.test.ts`, design part 9, section 5: a webhook
// carries no record and no field its endpoint's role may not see, KC3) and every
// `packages/permissions/test/matrix/*.test.ts` (the matrices later parts add beside the frozen
// one), and records the share of passing cases of all of them. The target is 100% of all cases,
// with at least 500 of the frozen matrix, 2000 of the preview matrix, 700 of the workflow principal
// matrix, 370 of the key matrix, 90 of the views resolve file and 150 of the webhook payload matrix; a
// matrix file that failed without a failed case (it did not load, or its hooks failed) counts as one
// failed case.
// With `--gate` the command exits 1 when the target is missed; without it, it exits 0 once measured.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain, record, repoRoot, writeReading } from './lib.mjs';
import { runSuite } from './suite.mjs';

export const K2_SUITE = 'packages/permissions/test/contract/matrix.test.ts';
export const K2_PREVIEW_SUITE = 'packages/permissions/test/preview-matrix.test.ts';
export const K2_SERVICE_SUITE = 'packages/permissions/test/workflow-principal-matrix.test.ts';
/** The key matrix (design part 9, section 5; KC3). */
export const K2_KEYS_SUITE = 'packages/server/test/api-keys/matrix.test.ts';
/** The views resolve file (design part 9, section 5; KC7). */
export const K2_VIEWS_SUITE = 'packages/config/test/views-resolve.test.ts';
/** The webhook payload matrix (design part 9, section 5; KC3). */
export const K2_WEBHOOKS_SUITE = 'packages/server/test/webhooks/payload-matrix.test.ts';
/** The folder of the matrices outside the frozen folder: every `*.test.ts` directly in it. */
export const K2_MATRIX_DIR = 'packages/permissions/test/matrix';
/** The frozen matrix alone. */
export const K2_MIN_CASES = 500;
/** The preview matrix alone; it reaches this only with `KF9_FULL=1`. */
export const K2_PREVIEW_MIN_CASES = 2000;
/** The workflow principal matrix alone (design part 8, section 5). */
export const K2_SERVICE_MIN_CASES = 700;
/** The key matrix alone: the full run rounded down to ten, reached only with `KC3_FULL=1`. */
export const K2_KEYS_MIN_CASES = 370;
/** The views resolve file alone (design part 9, section 5). */
export const K2_VIEWS_MIN_CASES = 90;
/** The webhook payload matrix alone (design part 9, section 5). */
export const K2_WEBHOOKS_MIN_CASES = 150;

// The suites one K2 run measures: the frozen matrix, the preview and the workflow principal
// matrix, the key matrix, the views resolve file, the webhook payload matrix, then the matrix folder
// in name order.
export function k2Suites(root = repoRoot) {
  const dir = join(root, K2_MATRIX_DIR);
  const files = existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.test.ts'))
        .map((e) => e.name)
        .sort()
    : [];
  return [
    K2_SUITE,
    K2_PREVIEW_SUITE,
    K2_SERVICE_SUITE,
    K2_KEYS_SUITE,
    K2_VIEWS_SUITE,
    K2_WEBHOOKS_SUITE,
    ...files.map((name) => `${K2_MATRIX_DIR}/${name}`),
  ];
}

// The reading of one run: the share of passing cases in percent, rounded to two decimals.
// `frozen`, `preview`, `service`, `keys`, `views` and `webhooks` are the cases each of the six named
// suites ran; `folder` the cases of the matrix folder.
export function k2Reading({
  total,
  passed,
  failed,
  frozen = 0,
  preview = 0,
  service = 0,
  keys = 0,
  views = 0,
  webhooks = 0,
  folder = 0,
}) {
  const value = total > 0 ? Math.round((passed / total) * 10000) / 100 : 0;
  return {
    value,
    pass:
      frozen >= K2_MIN_CASES &&
      preview >= K2_PREVIEW_MIN_CASES &&
      service >= K2_SERVICE_MIN_CASES &&
      keys >= K2_KEYS_MIN_CASES &&
      views >= K2_VIEWS_MIN_CASES &&
      webhooks >= K2_WEBHOOKS_MIN_CASES &&
      total > 0 &&
      passed === total,
    detail: `${passed} of ${total} matrix cases pass, ${failed} fail (frozen matrix ${frozen}, preview matrix ${preview}, workflow principal matrix ${service}, key matrix ${keys}, views resolve ${views}, webhook payloads ${webhooks}, matrix folder ${folder})`,
  };
}

/** The cases each suite ran, from the files of a Vitest JSON report. */
export function casesPerSuite(report) {
  const files = report.testResults ?? [];
  const count = (match) =>
    files
      .filter((file) => match(String(file.name ?? '')))
      .reduce((n, file) => n + (file.assertionResults ?? []).length, 0);
  return {
    frozen: count((name) => name.endsWith(K2_SUITE)),
    preview: count((name) => name.endsWith(K2_PREVIEW_SUITE)),
    service: count((name) => name.endsWith(K2_SERVICE_SUITE)),
    keys: count((name) => name.endsWith(K2_KEYS_SUITE)),
    views: count((name) => name.endsWith(K2_VIEWS_SUITE)),
    webhooks: count((name) => name.endsWith(K2_WEBHOOKS_SUITE)),
    folder: count((name) => name.includes(`${K2_MATRIX_DIR}/`)),
  };
}

// The files of a Vitest JSON report that failed with no failed case: a file that did not load
// (an import or the building of its cases threw) or whose hooks failed. Such a file reports none
// of its cases, so without this a broken matrix file would leave a run of the others at 100%.
export function brokenFiles(report) {
  return (report?.testResults ?? []).filter(
    (file) =>
      file.status === 'failed' &&
      !(file.assertionResults ?? []).some((test) => test.status === 'failed'),
  ).length;
}

/** The Vitest configuration of the run: one process per worker, fresh modules per file. */
export const K2_CONFIG = 'tools/kpi/k2.vitest.config.ts';

// All suites in one Vitest run, contract tests included, the preview matrix and the key matrix in
// full.
function fullRun(paths, outFile) {
  const args = ['exec', 'vitest', 'run', `--config=${K2_CONFIG}`, ...paths];
  spawnSync('pnpm', [...args, '--reporter=json', `--outputFile=${outFile}`], {
    cwd: repoRoot,
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, ERP_CONTRACT: '1', KF9_FULL: '1', KC3_FULL: '1' },
  });
}

// `run` is the seam of `runSuite`: it receives the paths and the report file to write. A failing
// case of any suite fails the reading, and so does a suite that failed without a case (counted as
// one failed case each).
export function measureK2({ run = fullRun, root } = {}) {
  let counts = { frozen: 0, preview: 0, service: 0, keys: 0, views: 0, webhooks: 0, folder: 0 };
  let broken = 0;
  const counted = (paths, outFile) => {
    run(paths, outFile);
    if (existsSync(outFile)) {
      const report = JSON.parse(readFileSync(outFile, 'utf8'));
      counts = casesPerSuite(report);
      broken = brokenFiles(report);
    }
  };
  const summary = runSuite(k2Suites(root), { run: counted });
  if (counts.frozen < K2_MIN_CASES) {
    throw new Error(
      `K2: the frozen matrix ran ${counts.frozen} cases, at least ${K2_MIN_CASES} required`,
    );
  }
  return k2Reading({
    total: summary.total + broken,
    passed: summary.passed,
    failed: summary.failed + broken,
    ...counts,
  });
}

if (isMain(import.meta.url)) {
  try {
    const { entry, exitCode } = record('K2', measureK2());
    console.log(`K2: ${entry.value}% (${entry.detail})`);
    process.exitCode = exitCode;
  } catch (e) {
    // No reading could be taken (no report, or too few cases): record that and fail.
    writeReading('K2', { value: null, pass: false, detail: String(e?.message ?? e) });
    console.error(`K2: not measured: ${e?.message ?? e}`);
    process.exit(1);
  }
}
