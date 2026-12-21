// The fixed cases of tax.ts and calculate.ts in the `browser` project of vitest.config.ts
// (happy-dom), where a package's tests land by default. `vat.node.test.ts` runs the same tests in node.
import { registerVatTests } from './vat-run.ts';

registerVatTests('object');
