// ctx.forEachTenant (docs/contracts/tenancy.md §8): every active tenant in id order, and an
// interrupted step continues after the last tenant it finished.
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
});
