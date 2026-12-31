// @vitest-environment node
// The tests of the leads under node; `leads.test.ts` runs the same tests under happy-dom.
import { afterAll, vi } from 'vitest';
import { registerLeadsTests } from './leads-run.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

registerLeadsTests('undefined');
