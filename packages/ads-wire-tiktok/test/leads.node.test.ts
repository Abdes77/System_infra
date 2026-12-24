// @vitest-environment node
// The tests of the leads under node; `leads.test.ts` runs the same tests under happy-dom.
import { registerLeadsTests } from './leads-run.ts';

registerLeadsTests('undefined');
