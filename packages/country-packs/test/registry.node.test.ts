// @vitest-environment node
// The pack registry and layer merging in node (design part 14, D10). `registry.test.ts` runs the
// same tests under happy-dom.
import { registerRegistryTests } from './registry-run.ts';

registerRegistryTests('undefined');
