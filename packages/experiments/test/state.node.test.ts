// @vitest-environment node
// The tests of `state-run.ts` in node. `state.test.ts` runs the same tests under happy-dom.
import { registerStateTests } from './state-run.ts';

registerStateTests('undefined');
