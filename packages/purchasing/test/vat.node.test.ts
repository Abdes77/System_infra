// @vitest-environment node
// The fixed cases of tax.ts and calculate.ts in node. `vat.test.ts` runs the same tests under
// happy-dom.
import { registerVatTests } from './vat-run.ts';

registerVatTests('undefined');
