// @vitest-environment node
// The day tests under node; `days.test.ts` runs the same tests under happy-dom.
import { registerDayTests } from './days-run.ts';

registerDayTests('undefined');
