// @vitest-environment node
// The rules of `applyTransform` in node. `transforms.test.ts` runs the same tests under happy-dom.
import { registerTransformTests } from './transforms-run.ts';

registerTransformTests('undefined');
