// The setup file of K1 (tools/kpi/k1.vitest.config.ts), run before every file of the isolation
// suite: the file starts with fresh modules, whatever the file before it in the same process left
// in them (a mock and what took it, a registry, a cache, a test seam), and after its last hook its
// PostgreSQL connections are closed and `process.env` is what it was. Vitest itself drops the
// mocks and the spies of a file at its end. It imports nothing of the product: a module loaded here
// would be loaded before the file's own mocks.
import { AsyncLocalStorage } from 'node:async_hooks';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { Server, type Socket } from 'node:net';
import { afterAll, vi } from 'vitest';

/** The servers this process listens with (the fakes of outside APIs that the world starts). */
const servers = (): Server[] =>
  (process as unknown as { _getActiveHandles(): unknown[] })
    ._getActiveHandles()
    .filter((handle) => handle instanceof Server);

vi.resetModules();
const serversBefore = new Set(servers());
const envBefore = { ...process.env };

/** The client sockets this process opened since this file began, while they are open. */
const sockets = new Set<Socket>();
const noteSocket = (message: unknown): void => {
  const { socket } = message as { socket: Socket };
  sockets.add(socket);
  socket.once('close', () => sockets.delete(socket));
};
subscribe('net.client.socket', noteSocket);

/**
 * The storages of `AsyncLocalStorage` that came into use since this file began, noted as `closeConnections`
 * of `@erp/db/testing` notes them: Node 22 keeps each one used once in a list, and every promise of the
 * process walks that list. Left on, those of every file before made each file slower than the last one
 * and kept its modules in memory.
 */
const usedStorages = new Set<AsyncLocalStorage<unknown>>();
const storages = AsyncLocalStorage.prototype as unknown as {
  enabled?: boolean;
  _enable?: () => void;
};
const { _enable: enableStorage } = storages;
if (enableStorage)
  storages._enable = function (this: typeof storages & AsyncLocalStorage<unknown>): void {
    if (!this.enabled) usedStorages.add(this);
    enableStorage.call(this);
  };

/** Closes the PostgreSQL connections of the file: their pools go with its modules, idle or not. */
async function closeDatabaseSockets(): Promise<void> {
  const ports = new Set(
    Object.entries(envBefore)
      .filter(([name, value]) => name.includes('DATABASE_URL') && value)
      .map(([, value]) => Number(new URL(value as string).port || 5432)),
  );
  const open = [...sockets].filter((s) => s.remotePort !== undefined && ports.has(s.remotePort));
  await Promise.all(
    open.map(
      (socket) =>
        new Promise<void>((resolve) => {
          socket.once('close', () => resolve());
          socket.destroy();
        }),
    ),
  );
}

// Hooks after a file run in the reverse of their order: this one is the last.
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  // An open server keeps every module of its file in memory: 50 MB a file.
  for (const server of servers()) if (!serversBefore.has(server)) server.close();
  unsubscribe('net.client.socket', noteSocket);
  await closeDatabaseSockets();
  if (enableStorage) storages._enable = enableStorage;
  // One that is used again (of a package that stays loaded) switches itself on.
  for (const storage of usedStorages) storage.disable();
  for (const name of Object.keys(process.env)) if (!(name in envBefore)) delete process.env[name];
  Object.assign(process.env, envBefore);
  vi.resetModules();
}, 30_000);
