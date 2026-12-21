// @vitest-environment node
// The fixed cases of math.ts and lines.ts in node. `basics.test.ts` runs the same tests under
// happy-dom.
import { registerBasicsTests } from './basics-run.ts';

registerBasicsTests('undefined');
