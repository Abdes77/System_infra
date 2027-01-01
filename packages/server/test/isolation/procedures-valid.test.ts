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

useProcedureWorld();
describeValidCalls();
