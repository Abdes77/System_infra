// @vitest-environment node
// The tests of `law-run.ts` in node. `law.test.ts` runs the same tests under happy-dom.
import { registerLawTests } from './law-run.ts';

registerLawTests('undefined');
