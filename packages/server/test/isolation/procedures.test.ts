// K1, the tenant API, part 1 (see procedure-cases.ts): the first half of the tenant contract's
// procedures, and the proof that the parts are the whole contract, each procedure once.
import './faults.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  describeProcedures,
  PARTS,
  proceduresOfPart,
  useProcedureWorld,
} from './procedure-cases.ts';
import { tenantProcedures } from './registry.ts';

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
describeProcedures(1);

describe('the parts of the tenant API', () => {
  it('the parts are every procedure of the tenant contract, each once, and each part has its test file', () => {
    const parts = Array.from({ length: PARTS }, (_, i) => proceduresOfPart(i + 1));
    expect(parts.flatMap((p) => p.map((x) => x.path)).sort()).toEqual(
      tenantProcedures.map((p) => p.path).sort(),
    );
    for (const part of parts) expect(part.length).toBeGreaterThan(0);
    // Which part each test file runs, read from the files themselves.
    const files = readdirSync(import.meta.dirname)
      .filter((name) => /^procedures.*\.test\.ts$/.test(name))
      .map((name) => readFileSync(join(import.meta.dirname, name), 'utf8'));
    const ran = files.flatMap((text) =>
      [...text.matchAll(/^describeProcedures\((\d+)\);$/gm)].map((m) => Number(m[1])),
    );
    expect(ran.sort()).toEqual(parts.map((_, i) => i + 1));
    const valid = files.filter((t) => /^describeValidCalls\(\);$/m.test(t));
    expect(valid).toHaveLength(1);
  });
});
