// @vitest-environment node
// The tests of `letter-run.ts` in node. `letter.test.ts` runs the same tests under happy-dom.
import { registerLetterTests } from './letter-run.ts';

registerLetterTests('undefined');
