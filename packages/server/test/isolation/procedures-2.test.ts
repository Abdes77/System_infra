// K1, the tenant API, part 2 (see procedure-cases.ts): the second half of the tenant contract's
// procedures.
import './faults.ts';
import { vi } from 'vitest';
import { describeProcedures, useProcedureWorld } from './procedure-cases.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

useProcedureWorld();
describeProcedures(2);
