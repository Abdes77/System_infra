// The rules of `detectColumns` in the `browser` project of vitest.config.ts (happy-dom), where a
// package's tests land by default. `detect.node.test.ts` runs the same tests in node.
import { registerDetectTests } from './detect-run.ts';

registerDetectTests('object');
