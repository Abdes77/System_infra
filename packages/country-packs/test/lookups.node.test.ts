// @vitest-environment node
// The pack lookups in node (design part 14, P4). `lookups.test.ts` runs the same tests under
// happy-dom.
import { registerLookupTests } from './lookups-run.ts';

registerLookupTests('undefined');
