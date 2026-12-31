// The one rule for the test workers of K1 and K2 (k1.vitest.config.ts, k2.vitest.config.ts), and so
// of the K1 self-test. `pnpm test` and `pnpm verify` keep `workersFor` of vitest.config.ts.
import { workersFor } from '../../vitest.config.ts';

/**
 * The workers for a machine of `cpus` CPUs. K1 and K2 run alone, and a worker of theirs waits for
 * PostgreSQL about half its time: with one worker per CPU but one, a third of a 4-CPU machine stood
 * idle. From four CPUs it is one more than the CPUs (4 give 5, GitHub's runner too). Six workers on
 * 4 CPUs brought cases over their own limits and are too many. Below four CPUs nothing was measured,
 * and the rule stays that of vitest.config.ts (2 give 1).
 */
export function kpiWorkersFor(cpus: number): number {
  return cpus < 4 ? workersFor(cpus) : Math.floor(cpus) + 1;
}
