// @vitest-environment node
// The tests of `same-run.ts` in node. `same.test.ts` runs the same tests under happy-dom.
import { registerSameTests } from './same-run.ts';

registerSameTests('undefined');
