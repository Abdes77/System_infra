// @vitest-environment node
// The tests of `days-run.ts` in node. `days.test.ts` runs the same tests under happy-dom.
import { registerDaysTests } from './days-run.ts';

registerDaysTests('undefined');
