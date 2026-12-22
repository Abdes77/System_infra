// @vitest-environment node
// The tests of `waste-run.ts` in node. `waste.test.ts` runs the same tests under happy-dom.
import { registerWasteTests } from './waste-run.ts';

registerWasteTests('undefined');
