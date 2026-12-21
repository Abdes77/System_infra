// The plan tests in the `browser` project of vitest.config.ts (happy-dom), where a package's tests
// land by default (design part 14, D10). `plan.node.test.ts` runs the same tests in node.
import { registerPlanTests } from './plan-run.ts';

registerPlanTests('object');
