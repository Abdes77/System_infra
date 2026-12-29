// @vitest-environment node
// The tests of `guard-run.ts` in node. `guard.test.ts` runs the same tests under happy-dom.
import { registerGuardTests } from './guard-run.ts';

registerGuardTests('undefined');
