// The agreement of the country-pack schema with `validatePack` in the `browser` project of
// vitest.config.ts (happy-dom), where a package's tests land by default (design part 14, D10).
// `schema-agreement.node.test.ts` runs the same tests in node.
import { registerSchemaTests } from './schema-run.ts';

registerSchemaTests('object');
