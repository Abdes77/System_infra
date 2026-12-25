// @vitest-environment node
// The tests of `plan-run.ts` in node. `plan.test.ts` runs the same tests under happy-dom.
import { registerPlanTests } from './plan-run.ts';

registerPlanTests('undefined');
