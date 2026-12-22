// @vitest-environment node
// The tests of `rates-run.ts` in node. `rates.test.ts` runs the same tests under happy-dom.
import { registerRatesTests } from './rates-run.ts';

registerRatesTests('undefined');
