// @vitest-environment node
// The edge cases in node. `edge.test.ts` runs the same tests under happy-dom.
import { registerEdgeTests } from './edge-run.ts';

registerEdgeTests('undefined');
