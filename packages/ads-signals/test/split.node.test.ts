// @vitest-environment node
// The tests of `split-run.ts` in node. `split.test.ts` runs the same tests under happy-dom.
import { registerSplitTests } from './split-run.ts';

registerSplitTests('undefined');
