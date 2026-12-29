// @vitest-environment node
// The tests of `letter-claims-run.ts` in node. `letter-claims.test.ts` runs the same tests under
// happy-dom.
import { registerLetterClaimsTests } from './letter-claims-run.ts';

registerLetterClaimsTests('undefined');
