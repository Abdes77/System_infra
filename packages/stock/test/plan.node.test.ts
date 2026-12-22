// @vitest-environment node
// The plan tests in node (design part 14, D10). `plan.test.ts` runs the same tests under
// happy-dom.
import { registerPlanTests } from './plan-run.ts';

registerPlanTests('undefined');
