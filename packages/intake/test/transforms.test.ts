// The rules of `applyTransform` in the `browser` project of vitest.config.ts (happy-dom), where a
// package's tests land by default. `transforms.node.test.ts` runs the same tests in node.
import { registerTransformTests } from './transforms-run.ts';

registerTransformTests('object');
