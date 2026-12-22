// @vitest-environment node
// Condition evaluation and legal mentions in node (design part 14, P3 and P4).
// `conditions.test.ts` runs the same tests under happy-dom.
import { registerConditionTests } from './conditions-run.ts';

registerConditionTests('undefined');
