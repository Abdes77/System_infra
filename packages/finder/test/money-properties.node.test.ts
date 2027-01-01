// @vitest-environment node
// The tests of `money-properties-run.ts` in node. `money-properties.test.ts` runs the same tests under happy-dom.
import { registerMoneyPropertyTests } from './money-properties-run.ts';

registerMoneyPropertyTests('undefined');
