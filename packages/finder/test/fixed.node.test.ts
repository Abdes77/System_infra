// @vitest-environment node
// The tests of `fixed-run.ts` in node. `fixed.test.ts` runs the same tests under happy-dom.
import { registerFixedTests } from './fixed-run.ts';

registerFixedTests('undefined');
