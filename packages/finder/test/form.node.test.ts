// @vitest-environment node
// The tests of `form-run.ts` in node. `form.test.ts` runs the same tests under happy-dom.
import { registerFormTests } from './form-run.ts';

registerFormTests('undefined');
