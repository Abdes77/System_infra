// @vitest-environment node
// The state tests in node (design part 14, D10). `state.test.ts` runs the same tests under
// happy-dom.
import { registerStateTests } from './state-run.ts';

registerStateTests('undefined');
