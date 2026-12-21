// The pack lookups in the `browser` project of vitest.config.ts (happy-dom), where a package's
// tests land by default (design part 14, P4). `lookups.node.test.ts` runs the same tests in node.
import { registerLookupTests } from './lookups-run.ts';

registerLookupTests('object');
