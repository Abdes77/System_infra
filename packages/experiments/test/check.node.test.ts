// @vitest-environment node
// The tests of `check-run.ts` in node. `check.test.ts` runs the same tests under happy-dom.
import { registerCheckTests } from './check-run.ts';

registerCheckTests('undefined');
