// The edge cases in the `browser` project of vitest.config.ts (happy-dom), where a package's tests
// land by default. `edge.node.test.ts` runs the same tests in node.
import { registerEdgeTests } from './edge-run.ts';

registerEdgeTests('object');
