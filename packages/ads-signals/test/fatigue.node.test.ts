// @vitest-environment node
// The tests of `fatigue-run.ts` in node. `fatigue.test.ts` runs the same tests under happy-dom.
import { registerFatigueTests } from './fatigue-run.ts';

registerFatigueTests('undefined');
