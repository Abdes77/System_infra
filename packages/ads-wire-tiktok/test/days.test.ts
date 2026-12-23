// The day tests under happy-dom; `days.node.test.ts` runs the same tests under node.
import { registerDayTests, registerRunTests } from './days-run.ts';

registerDayTests('object');
registerRunTests('object');
