// @vitest-environment node
// The rules of `detectColumns` in node. `detect.test.ts` runs the same tests under happy-dom.
import { registerDetectTests } from './detect-run.ts';

registerDetectTests('undefined');
