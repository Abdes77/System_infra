// The case files against `reference.ts`, in the `browser` project of vitest.config.ts (happy-dom).
// `cases.node.test.ts` runs the same tests in node. No function of `src` is called.
import { CASES as anomaly } from './cases/anomaly.ts';
import { CASES as compareRates } from './cases/compareRates.ts';
import { CASES as fatigue } from './cases/fatigue.ts';
import { CASES as pacing } from './cases/pacing.ts';
import { CASES as rates } from './cases/rates.ts';
import { CASES as smoothedRate } from './cases/smoothedRate.ts';
import { CASES as splitBudget } from './cases/splitBudget.ts';
import { CASES as totals } from './cases/totals.ts';
import { CASES as waste } from './cases/waste.ts';
import { registerCaseFiles } from './cases-run.ts';

registerCaseFiles(
  { totals, rates, smoothedRate, pacing, waste, anomaly, fatigue, compareRates, splitBudget },
  'object',
);
