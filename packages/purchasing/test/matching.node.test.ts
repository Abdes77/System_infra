// @vitest-environment node
// The fixed cases of match.ts and grni.ts in node. `matching.test.ts` runs the same tests under
// happy-dom.
import { registerMatchingTests } from './matching-run.ts';

registerMatchingTests('undefined');
