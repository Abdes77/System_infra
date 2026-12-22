// @vitest-environment node
// The tests of `compare-run.ts` in node. `compare.test.ts` runs the same tests under happy-dom.
import { registerCompareTests } from './compare-run.ts';

registerCompareTests('undefined');
