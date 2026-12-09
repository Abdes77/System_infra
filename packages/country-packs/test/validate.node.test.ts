// @vitest-environment node
// The fixed cases of `validatePack` in node (design part 14, D10). `validate.test.ts` runs the same
// tests under happy-dom.
import { registerValidateTests } from './validate-run.ts';

registerValidateTests('undefined');
