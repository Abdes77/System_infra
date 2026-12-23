// @vitest-environment node
// The tests of `anomaly-run.ts` in node. `anomaly.test.ts` runs the same tests under happy-dom.
import { registerAnomalyTests } from './anomaly-run.ts';

registerAnomalyTests('undefined');
