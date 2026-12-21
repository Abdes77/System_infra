// The sale tax tables in the `browser` project of vitest.config.ts (happy-dom), where a package's
// tests land by default (design part 14, D10). `sale.node.test.ts` runs the same tests in node.
import { registerSaleTests } from './sale-run.ts';

registerSaleTests('object');
