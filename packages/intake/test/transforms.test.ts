// The rules of `applyTransform` in the `browser` project of vitest.config.ts (happy-dom), where a
// package's tests land by default. `transforms.node.test.ts` runs the same tests in node.
import { afterAll, vi } from 'vitest';
import { registerTransformTests } from './transforms-run.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

registerTransformTests('object');
