// @vitest-environment node
// The tests of `score-run.ts` in node. `score.test.ts` runs the same tests under happy-dom.
import { registerScoreTests } from './score-run.ts';

registerScoreTests('undefined');
