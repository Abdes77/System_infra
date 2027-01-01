// Several deletions at the line at once (`beginRemoval` of `delete.ts`), more than the connections of
// the process: everything inside that transaction goes over it, else each would wait for a second
// connection that the others hold. A file of its own, one case: with that fault the pool of the process
// stays full for ever, so nothing after it could run.
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import '../../src/index.ts';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { newTenant, operationRow, quietly, runToEnd, stubStores } from './delete-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** The connections of `authDb` per role and process. */
const POOL = 4;
const made: { tenantId: string; id: string }[] = [];

beforeAll(() => {
  stubStores();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.tenant_operations where id = any($1::uuid[])', [
      made.map((m) => m.id),
    ]),
  );
});

it('more deletions at the line than the process has connections: all finish', async () => {
  const options = { onlyTables: ['file_objects'], cancelSubscriptions: false };
  for (let i = 0; i < POOL + 2; i++) {
    const { tenantId } = await newTenant('lnp');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: newId() });
    made.push({ tenantId, id });
    const runner = createDeleteRunner({
      ...options,
      afterPhase: (next) => {
        if (next === 'objects') throw new Error('test stop before the line');
      },
    });
    await quietly(() => runToEnd(id, { runner, maxRuns: 1 }));
    expect((await operationRow(id))?.cursor.phase).toBe('objects');
  }
  const ended = await withConn('migrator', 'platform', async (c) => {
    const [own] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
    await c.query('begin');
    await c.query('select 1 from platform.tenants where id = any($1::uuid[]) for update', [
      made.map((m) => m.tenantId),
    ]);
    const later = new Date(Date.now() + 3_600_000);
    const deletions = Promise.all(
      made.map(({ id }) => runToEnd(id, { runner: createDeleteRunner(options), base: later })),
    );
    deletions.catch(() => {});
    // Every connection of the pool is inside a transaction, at the lock.
    await vi.waitFor(
      async () => {
        const waiting = await withConn('migrator', 'platform', (d) =>
          d.query('select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))', [
            own?.pid,
          ]),
        );
        expect(waiting).toHaveLength(POOL);
      },
      { timeout: 4_000, interval: 20 },
    );
    await c.query('commit');
    let limit: NodeJS.Timeout | undefined;
    const stuck = new Promise<'stuck'>((resolve) => {
      limit = setTimeout(() => resolve('stuck'), 12_000);
    });
    return Promise.race([deletions, stuck]).finally(() => clearTimeout(limit));
  });
  expect(ended).toEqual(made.map(() => ({ state: 'done', runs: 1 })));
}, 30_000);
