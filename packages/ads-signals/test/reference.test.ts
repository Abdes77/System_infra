// @vitest-environment node
// The answers to the first 1,000 generated inputs of each function against the independent reference
// (spec Q41.211). `reference.ts` works them out another way and never imports `src`.
import { expect, it } from 'vitest';
import { FUNCTIONS, generateBlock, PER_BLOCK, SEED } from './generate.ts';
import { call, PACKAGE } from './golden-run.ts';
import { REFERENCE } from './reference.ts';

/** The reference leaves out a z within a millionth of its threshold, and expected leads above 10^5. */
const MAY_LEAVE_OUT: Record<string, number> = { waste: 10, fatigue: 10 };

it.each(FUNCTIONS)('the reference agrees with %s', (fn) => {
  const check = REFERENCE[fn];
  const faults: string[] = [];
  let compared = 0;
  generateBlock(fn, 0).forEach((args, i) => {
    const found = check?.(args, call(PACKAGE, fn, args)) ?? null;
    if (found === null) return;
    compared += 1;
    faults.push(...found.map((fault) => `case ${i}: ${fault}`));
  });
  console.info(
    `${fn}, seed ${SEED}: ${compared} of ${PER_BLOCK} compared, ${faults.length} disagreements`,
  );
  expect(faults).toEqual([]);
  expect(compared).toBeGreaterThanOrEqual(PER_BLOCK - (MAY_LEAVE_OUT[fn] ?? 0));
});
