// @vitest-environment node
// The fixed table in node (design part 14, D10). `calc.test.ts` runs the same tests under
// happy-dom.
import { registerCalcTests } from './calc-run.ts';

registerCalcTests('undefined');
