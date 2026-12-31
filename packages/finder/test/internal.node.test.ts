// @vitest-environment node
// The tests of `internal-run.ts` in node. `internal.test.ts` runs the same tests under happy-dom.
import { registerInternalTests } from './internal-run.ts';

registerInternalTests('undefined');
