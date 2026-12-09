// ctx.forEachTenant (docs/contracts/tenancy.md §8): every active tenant in id order, and an
// interrupted step continues after the last tenant it finished; with `{ all: true }` every tenant
// of `platform.tenants` whatever its status (T02BS07).
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { OnlineStep } from '../../src/contract.ts';
import { runOnline } from '../../src/online.ts';
import { createTestTenant, withConn } from '../../src/testing.ts';

// Bookkeeping lives in a scratch schema of the platform database of the run (one or three
// databases), so the real `meta` schema is never touched.
let meta: string | undefined;
afterEach(async () => {
  const schema = meta;
  meta = undefined;
  if (schema)
    await withConn('migrator', 'platform', (c) =>
      c.query(`drop schema if exists ${schema} cascade`),
    );
});

describe('ctx.forEachTenant', () => {
  it('visits every tenant in id order and resumes after the last finished one', async () => {
    meta = `meta_t_${randomBytes(4).toString('hex')}`;
    const mine = (await Promise.all([1, 2, 3, 4].map(() => createTestTenant()))).map(
      (t) => t.tenantId,
    );
    mine.sort();
    const visited: string[] = [];
    let crash = true;
    const step: OnlineStep = {
      id: '0001_each_tenant',
      async run(ctx) {
        await ctx.forEachTenant(async (db, tenantId) => {
          expect(db.tenantId).toBe(tenantId);
          if (!mine.includes(tenantId)) return; // tenants of other tests
          if (crash && tenantId === mine[2]) throw new Error('interrupted');
          visited.push(tenantId);
        });
      },
    };
    const options = { env: process.env, schema: meta, steps: [step], log: () => {} };
    await expect(runOnline(options)).rejects.toThrow('interrupted');
    expect(visited).toEqual(mine.slice(0, 2));

    crash = false;
    await runOnline(options);
    // The third tenant did not finish before the interruption, so it is visited now; the first
    // two are not visited again.
    expect(visited).toEqual(mine);
  });

  it('with { all: true } visits every tenant whatever its status, in id order, and resumes too', async () => {
    meta = `meta_t_${randomBytes(4).toString('hex')}`;
    const active = await createTestTenant();
    const closed = await Promise.all([1, 2, 3].map(() => createTestTenant({ status: 'closed' })));
    const mine = [active, ...closed].map((t) => t.tenantId).sort();
    const closedIds = closed.map((t) => t.tenantId);
    const every: string[] = [];
    const activeOnly: string[] = [];
    let visits = 0;
    let crash = true;
    const step: OnlineStep = {
      id: '0001_every_tenant',
      async run(ctx) {
        await ctx.forEachTenant(
          async (db, tenantId) => {
            expect(db.tenantId).toBe(tenantId);
            visits += 1;
            if (!mine.includes(tenantId)) return; // tenants of other tests
            if (crash && tenantId === mine[2]) throw new Error('interrupted');
            every.push(tenantId);
          },
          { all: true },
        );
        await ctx.forEachTenant(async (_db, tenantId) => {
          if (mine.includes(tenantId)) activeOnly.push(tenantId);
        });
      },
    };
    const options = { env: process.env, schema: meta, steps: [step], log: () => {} };
    await expect(runOnline(options)).rejects.toThrow('interrupted');
    expect(every).toEqual(mine.slice(0, 2));
    const before = visits;

    crash = false;
    await runOnline(options);
    // Closed tenants are visited, in id order, continuing after the last finished tenant; the
    // walk without the option still takes the active tenant only.
    expect(every).toEqual(mine);
    expect(every.filter((id) => closedIds.includes(id))).toHaveLength(3);
    expect(activeOnly).toEqual([active.tenantId]);
    expect(visits).toBeGreaterThan(before);
  }, 120_000);
});
