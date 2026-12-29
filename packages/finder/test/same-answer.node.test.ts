// @vitest-environment node
// The tests of `same-answer-run.ts` in node. `same-answer.test.ts` runs the same tests under
// happy-dom.
import { registerSameAnswerTests } from './same-answer-run.ts';

registerSameAnswerTests('undefined');
