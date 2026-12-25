// @vitest-environment node
// The rollup module is browser-safe (docs/design/part-32.md, 4.2; autobuild/SPEC.md Q32.10):
// `@erp/records/rollup-plan` bundles for the browser, and no file it reaches, directly or through
// another file, lies in `@erp/db`, the record store, SQL or the server.
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { describe, expect, it } from 'vitest';
import * as rollupPlan from '../../src/rollup/index.ts';

const entry = fileURLToPath(new URL('../../src/rollup/index.ts', import.meta.url));
// The metafile's input paths are relative to this folder (the repository root), whatever the
// working directory of the test run, so the path checks below cannot pass by missing a prefix.
const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const forbidden = [
  /(^|\/)packages\/db\//,
  /(^|\/)packages\/records\/src\/store\//,
  /(^|\/)packages\/records\/src\/sql\//,
  /(^|\/)packages\/server(-admin)?\//,
];

describe('@erp/records/rollup-plan in the browser', () => {
  it('bundles with platform browser and reaches no server code', () => {
    const started = Date.now();
    const result = buildSync({
      entryPoints: [entry],
      absWorkingDir: repoRoot,
      bundle: true,
      platform: 'browser',
      format: 'esm',
      metafile: true,
      write: false,
      logLevel: 'silent',
    });
    expect(result.errors).toEqual([]);
    const inputs = Object.keys(result.metafile?.inputs ?? {});
    expect(inputs.some((i) => i.endsWith('packages/records/src/rollup/index.ts'))).toBe(true);
    expect(inputs.some((i) => i.endsWith('packages/records/src/rollup/plan.ts'))).toBe(true);
    expect(inputs.filter((i) => forbidden.some((re) => re.test(i)))).toEqual([]);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('@erp/records/rollup-plan exports', () => {
  it('exports the functions of design 4.2', () => {
    for (const name of [
      'toConstraints',
      'intersect',
      'holds',
      'matchRollup',
      'defHash',
      'scopeFieldsOf',
      'planRollups',
      'constrainedFields',
      'fieldTypeIn',
    ]) {
      expect(typeof (rollupPlan as Record<string, unknown>)[name], name).toBe('function');
    }
  });

  it('exports the constants of design 2.16 with their values', () => {
    expect({
      TOTALS_PLAN_FROM: rollupPlan.TOTALS_PLAN_FROM,
      TOTALS_MAX_DIMS: rollupPlan.TOTALS_MAX_DIMS,
      TOTALS_MAX_MEASURES: rollupPlan.TOTALS_MAX_MEASURES,
      TOTALS_ROLLUPS_PER_TYPE: rollupPlan.TOTALS_ROLLUPS_PER_TYPE,
      TOTALS_ROLLUPS_PER_TENANT: rollupPlan.TOTALS_ROLLUPS_PER_TENANT,
      TOTALS_MAX_AGE_SECONDS: rollupPlan.TOTALS_MAX_AGE_SECONDS,
      TOTALS_SYNC_SECONDS: rollupPlan.TOTALS_SYNC_SECONDS,
      TOTALS_BATCH: rollupPlan.TOTALS_BATCH,
      TOTALS_MIN_SAVING: rollupPlan.TOTALS_MIN_SAVING,
      TOTALS_UNUSED_DAYS: rollupPlan.TOTALS_UNUSED_DAYS,
      TOTALS_REBUILD_AFTER_DAYS: rollupPlan.TOTALS_REBUILD_AFTER_DAYS,
      TOTALS_CHECK_RECORDS: rollupPlan.TOTALS_CHECK_RECORDS,
    }).toEqual({
      TOTALS_PLAN_FROM: 40000,
      TOTALS_MAX_DIMS: 4,
      TOTALS_MAX_MEASURES: 10,
      TOTALS_ROLLUPS_PER_TYPE: 8,
      TOTALS_ROLLUPS_PER_TENANT: 24,
      TOTALS_MAX_AGE_SECONDS: 120,
      TOTALS_SYNC_SECONDS: 15,
      TOTALS_BATCH: 1000,
      TOTALS_MIN_SAVING: 4,
      TOTALS_UNUSED_DAYS: 7,
      TOTALS_REBUILD_AFTER_DAYS: 12,
      TOTALS_CHECK_RECORDS: 2000,
    });
  });
});
