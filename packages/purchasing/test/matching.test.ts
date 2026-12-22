// The fixed cases of match.ts and grni.ts in the `browser` project of vitest.config.ts (happy-dom),
// where a package's tests land by default. `matching.node.test.ts` runs the same tests in node.
import { registerMatchingTests } from './matching-run.ts';

registerMatchingTests('object');
