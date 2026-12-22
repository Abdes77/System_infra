// The fixed cases of math.ts and lines.ts in the `browser` project of vitest.config.ts (happy-dom),
// where a package's tests land by default. `basics.node.test.ts` runs the same tests in node.
import { registerBasicsTests } from './basics-run.ts';

registerBasicsTests('object');
