// The tests of `internal-run.ts` in the `browser` project of vitest.config.ts (happy-dom).
// `internal.node.test.ts` runs the same tests in node.
import { registerInternalTests } from './internal-run.ts';

registerInternalTests('object');
