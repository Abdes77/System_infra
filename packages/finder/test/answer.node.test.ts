// @vitest-environment node
// The tests of `answer-run.ts` in node. `answer.test.ts` runs the same tests under happy-dom.
import { registerAnswerTests } from './answer-run.ts';

registerAnswerTests('undefined');
