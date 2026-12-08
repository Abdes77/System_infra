// The fixed table in the `browser` project of vitest.config.ts (happy-dom), where a package's
// tests land by default (design part 14, D10). `convert.node.test.ts` runs the same tests in node.
import { registerConversionTests } from './convert-run.ts';

registerConversionTests('object');
