// @vitest-environment node
// The tests of `share-run.ts` in node. `share.test.ts` runs the same tests under happy-dom.
import { registerShareTests } from './share-run.ts';

registerShareTests('undefined');
