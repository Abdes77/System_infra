// The pack registry and layer merging in the `browser` project of vitest.config.ts (happy-dom),
// where a package's tests land by default (design part 14, D10). `registry.node.test.ts` runs the
// same tests in node.
import { registerRegistryTests } from './registry-run.ts';

registerRegistryTests('object');
