// @vitest-environment node
// The tests of the hashes under node; `hash.test.ts` runs the same tests under happy-dom.
import { registerHashTests } from './hash-run.ts';

registerHashTests('undefined');
