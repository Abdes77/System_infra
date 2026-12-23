// The setup file of K1 (tools/kpi/k1.vitest.config.ts), run before every file of the isolation
// suite: the file starts with fresh modules, whatever the file before it in the same process left
// in them (a mock and what took it, a registry, a cache, a test seam), and after its last hook its
// PostgreSQL connections are closed and `process.env` is what it was. Vitest itself drops the
// mocks, the spies and the stubs of a file at its end.
import { Server } from 'node:net';
import { afterAll, vi } from 'vitest';

/** The servers this process listens with (the fakes of outside APIs that the world starts). */
const servers = (): Server[] =>
  (process as unknown as { _getActiveHandles(): unknown[] })
    ._getActiveHandles()
    .filter((handle) => handle instanceof Server);

vi.resetModules();
const serversBefore = new Set(servers());
const envBefore = { ...process.env };
// The file's own copy of the module: it knows the connections opened from here on.
const { closeConnections, restoreProcessEnv } = await import('@erp/db/testing');

// Hooks after a file run in the reverse of their order: this one is the last.
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  // An open server keeps every module of its file in memory: 50 MB a file.
  for (const server of servers()) if (!serversBefore.has(server)) server.close();
  await closeConnections();
  restoreProcessEnv(envBefore);
  vi.resetModules();
}, 30_000);
