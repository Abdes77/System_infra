// @vitest-environment node
// The tests of `address-run.ts` in node. `address.test.ts` runs the same tests under happy-dom.
import { registerAddressTests } from './address-run.ts';

registerAddressTests('undefined');
