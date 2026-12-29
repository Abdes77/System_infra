// @vitest-environment node
// The rules of `applyTransform` in node. `transforms.test.ts` runs the same tests under happy-dom.
import { afterAll, vi } from 'vitest';
import { registerTransformTests } from './transforms-run.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

registerTransformTests('undefined');
