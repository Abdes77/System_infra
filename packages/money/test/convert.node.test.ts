// @vitest-environment node
// The fixed table in node (design part 14, D10). `convert.test.ts` runs the same tests under
// happy-dom.
import { registerConversionTests } from './convert-run.ts';

registerConversionTests('undefined');
