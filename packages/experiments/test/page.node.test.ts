// @vitest-environment node
// The tests of `page-run.ts` in node. `page.test.ts` runs the same tests under happy-dom.
import { registerPageTests } from './page-run.ts';

registerPageTests('undefined');
