// @vitest-environment node
// The answer tests under node; `answer.test.ts` runs the same tests under happy-dom.
import { registerAnswerTests } from './answer-run.ts';

registerAnswerTests('undefined');
