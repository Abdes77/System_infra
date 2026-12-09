// The fixed cases of `validatePack` in the `browser` project of vitest.config.ts (happy-dom), where
// a package's tests land by default (design part 14, D10). `validate.node.test.ts` runs the same
// tests in node.
import { registerValidateTests } from './validate-run.ts';

registerValidateTests('object');
