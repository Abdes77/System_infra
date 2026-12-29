// @vitest-environment node
// The tests of `rule-hash-run.ts` in node. `rule-hash.test.ts` runs the same tests under happy-dom.
import { registerRuleHashTests } from './rule-hash-run.ts';

registerRuleHashTests('undefined');
