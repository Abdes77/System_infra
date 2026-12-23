// @vitest-environment node
// The amount tests under node; `amount.test.ts` runs the same tests under happy-dom.
import { registerAmountTests } from './amount-run.ts';

registerAmountTests('undefined');
