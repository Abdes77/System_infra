// The fixed table in the `browser` project of vitest.config.ts (happy-dom), where a package's
// tests land by default (design part 14, D10). `calc.node.test.ts` runs the same tests in node.
import { registerCalcTests } from './calc-run.ts';

registerCalcTests('object');
