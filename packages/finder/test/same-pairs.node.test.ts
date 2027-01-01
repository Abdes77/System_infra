// @vitest-environment node
// The tests of `same-pairs-run.ts` in node. `same-pairs.test.ts` runs the same tests under happy-dom.
import { registerSamePairsTests } from './same-pairs-run.ts';

registerSamePairsTests('undefined');
