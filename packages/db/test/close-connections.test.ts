// `closeConnections` and `restoreProcessEnv` of `@erp/db/testing`: what the last hook of a test
// file calls that shares its worker and ends with fresh modules (vitest.config.ts).
import { AsyncLocalStorage } from 'node:async_hooks';
import { hasSubscribers, subscribe } from 'node:diagnostics_channel';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getTenantDb, pingDb } from '../src/index.ts';
import {
  closeConnections,
  createTestTenant,
  pollUntil,
  purgeTenant,
  restoreProcessEnv,
  type TestTenant,
  withConn,
} from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

let tenant: TestTenant;
beforeAll(async () => {
  tenant = await createTestTenant();
});
afterAll(async () => {
  await purgeTenant(tenant.tenantId);
});

/** The server processes behind one connection of the tenant pool and one of the platform pool. */
const open = async () => {
  const [row] = await getTenantDb(tenant.tenantId).read((tx) =>
    tx.query<{ pid: number }>('select pg_backend_pid() as pid'),
  );
  await pingDb('client');
  return row?.pid as number;
};
const alive = (pid: number) =>
  withConn('migrator', 'tenant', async (c) => {
    const rows = await c.query('select 1 from pg_stat_activity where pid = $1', [pid]);
    return rows.length === 1;
  });

describe('closeConnections', () => {
  it('closes the connections of every pool of this process; a pool opens a new one on demand', async () => {
    const before = await open();
    expect(await alive(before)).toBe(true);
    await closeConnections();
    // the server ends its process a moment after the socket closed
    expect(await pollUntil(async () => !(await alive(before)))).toBe(true);
    const after = await open();
    expect(after).not.toBe(before);
  });

  it('switches off the storages used since the module was loaded; one used again works', async () => {
    vi.resetModules();
    const { closeConnections: close } = await import('../src/testing.ts');
    const storage = new AsyncLocalStorage<string>();
    storage.enterWith('a file');
    expect(storage.getStore()).toBe('a file');
    await close();
    expect(storage.getStore()).toBeUndefined();
    expect(storage.run('again', () => storage.getStore())).toBe('again');
    storage.disable();
  });

  it("takes the listeners off Node's channel of requests", async () => {
    const channel = 'http.server.request.start';
    subscribe(channel, () => {});
    await closeConnections();
    expect(hasSubscribers(channel)).toBe(false);
  });
});

describe('restoreProcessEnv', () => {
  it('takes away what was added and gives back what was changed or removed', () => {
    const before = { ...process.env, UNDO_A: 'a', UNDO_B: 'b' };
    Object.assign(process.env, { UNDO_A: 'other', UNDO_C: 'c' });
    const removed = 'UNDO_B';
    delete process.env[removed];
    restoreProcessEnv(before);
    expect({ ...process.env }).toEqual(before);
  });
});
