// K1, the tenant API: the valid calls as A of the procedures with ids, in registry order (see
// procedure-cases.ts).
import './faults.ts';
import { vi } from 'vitest';
import { describeValidCalls, useProcedureWorld } from './procedure-cases.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);
// The row staff stop the assistant with is one for all test files, and others change it.
vi.mock('../../src/assistant/mode.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/assistant/mode.ts')>()),
  assistantMode: async () => 'on',
}));

useProcedureWorld();
describeValidCalls();
