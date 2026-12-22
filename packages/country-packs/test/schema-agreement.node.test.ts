// @vitest-environment node
// The agreement of the country-pack schema with `validatePack` in node (design part 14, D10).
// `schema-agreement.test.ts` runs the same tests under happy-dom.
import { registerSchemaTests } from './schema-run.ts';

registerSchemaTests('undefined');
