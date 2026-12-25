// @vitest-environment node
// The tests of `draw-run.ts` in node. `draw.test.ts` runs the same tests under happy-dom.
import { registerDrawTests } from './draw-run.ts';

registerDrawTests('undefined');
