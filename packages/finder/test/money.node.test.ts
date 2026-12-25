// @vitest-environment node
// The tests of `money-run.ts` in node. `money.test.ts` runs the same tests under happy-dom.
import { registerMoneyTests } from './money-run.ts';

registerMoneyTests('undefined');
