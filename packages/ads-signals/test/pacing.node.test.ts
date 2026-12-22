// @vitest-environment node
// The tests of `pacing-run.ts` in node. `pacing.test.ts` runs the same tests under happy-dom.
import { registerPacingTests } from './pacing-run.ts';

registerPacingTests('undefined');
