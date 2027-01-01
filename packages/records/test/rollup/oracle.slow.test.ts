// TS9BS07 (spec Q32.34, TS9B-KT2): at least 5,000 generated totals answered from stored totals, each
// compared with the live answer of the same caller. A slow test: collected only with
// `ERP_SLOW_TESTS=1` (vitest.config.ts); `pnpm test:rollups` runs it in both record layouts.
import { expect, it } from 'vitest';
import { ANSWERED, COMPUTED, missingIn, runOracle, told } from './oracle-support.ts';
import { testTenants } from './support.ts';

const tenantDb = testTenants();

it('oracle-5000: at least 5,000 answers from stored totals over generated records, roles and questions, none different from the live answer', async () => {
  const tally = await runOracle(tenantDb, {
    seeds: [901, 902, 903, 904, 905, 906],
    records: 150,
    rounds: 5,
    questions: 250,
  });
  // process.stdout.write, not console.log: the runner hides console output of passing tests, and
  // the measurement of TS9B-KT2 reads the first line.
  process.stdout.write(
    `TS9B-KT2: ${tally.comparisons} comparisons, ${tally.differences.length} differences, ${tally.live} live\n` +
      `TS9B-KT2 coverage: ${tally.refused} refused alike, ${tally.notEmpty} not empty, ` +
      `${tally.grouped} of several groups, ${tally.twoKeys} of two keys, ${tally.currencies} of several currencies; ` +
      `stored ${JSON.stringify(tally.stored)}; live ${JSON.stringify(tally.computed)}\n`,
  );
  expect(tally.differences.length, told(tally)).toBe(0);
  expect(tally.comparisons).toBeGreaterThanOrEqual(5000);
  for (const name of ANSWERED) expect(tally.stored[name] ?? 0, name).toBeGreaterThan(100);
  expect(missingIn(tally.computed, COMPUTED)).toEqual([]);
  expect(tally.refused).toBeGreaterThan(200);
  expect(tally.notEmpty).toBeGreaterThan(tally.comparisons / 2);
  expect(tally.grouped).toBeGreaterThan(1000);
  expect(tally.twoKeys).toBeGreaterThan(1000);
  expect(tally.currencies).toBeGreaterThan(500);
}, 300_000);
