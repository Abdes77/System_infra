// @vitest-environment node
// The sale tax tables in node (design part 14, D10). `sale.test.ts` runs the same tests under
// happy-dom.
import { registerSaleTests } from './sale-run.ts';

registerSaleTests('undefined');
