// `closeTenantToChanges` and its owner function (chain F, repairs 22): the mark of a tenant whose
// deletion is past its line. It waits for the writes under way, it touches one tenant's row, it
// never replaces a state that refuses writes already, and only the admin role may call it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CLOSE_STATEMENT_MS,
  closeTenantToChanges,
  closeTenantUnless,
  TenantNotBeingDeletedError,
  TenantNotClosedError,
  tenantIsOpen,
} from '../../src/purge.ts';
import { databaseIdOf, getTenantDb, openTenantPool } from '../../src/tenant-db.ts';
import { createTestTenant, purgeTenant, withConn } from '../../src/testing.ts';

let a = '';
let b = '';
const setState = (tenantId: string, state: string | null, movedTo: string | null = null) =>
  withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, $2, $3)', [tenantId, state, movedTo]),
  );
const row = (tenantId: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const [found] = await c.query<{ state: string; moved_to: string | null; at: string }>(
      `select state, moved_to, changed_at::text as at from hosting.tenants
        where tenant_id = $1::uuid`,
      [tenantId],
    );
    await c.query('commit');
    return found;
  });

beforeAll(async () => {
  a = (await createTestTenant()).tenantId;
  b = (await createTestTenant()).tenantId;
});
afterAll(async () => {
  for (const id of [a, b]) {
    await setState(id, null);
    await purgeTenant(id);
  }
});

describe('closeTenantToChanges', () => {
  it('closes an active tenant and one without a row, once, and no other tenant', async () => {
    await setState(b, 'active');
    const before = await row(b);
    for (const state of ['active', null]) {
      await setState(a, state);
      expect(await closeTenantToChanges(a)).toBe(true);
      const closed = await row(a);
      expect(closed?.state).toBe('read_only');
      expect(await closeTenantToChanges(a)).toBe(false);
      expect(await row(a)).toEqual(closed);
    }
    expect(await row(b)).toEqual(before);
    // Reads go on: the deletion still has to keep the audit log.
    expect(await getTenantDb(a, 'admin').read((tx) => tx.query('select 1 as one'))).toHaveLength(1);
  });

  it('leaves every other state as it is, and says that it did not close the tenant', async () => {
    for (const [state, movedTo] of [
      ['moved', 'elsewhere'],
      ['incoming', null],
      ['restored', null],
    ] as const) {
      await setState(a, state, movedTo);
      const before = await row(a);
      await expect(closeTenantToChanges(a)).rejects.toMatchObject({
        code: 'not_closed_for_deletion',
      });
      expect(await row(a)).toEqual(before);
    }
  });

  it('waits for a write under way, not for ever, and marks nothing when it gives up', async () => {
    await setState(a, 'active');
    await withConn('client', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select hosting.enter($1::uuid, 'main', true)`, [a]);
      await expect(closeTenantToChanges(a)).rejects.toMatchObject({ code: '55P03' });
      expect((await row(a))?.state).toBe('active');
      // Another tenant's write holds nothing up.
      expect(await closeTenantToChanges(b)).toBe(true);
      const closing = closeTenantToChanges(a);
      setTimeout(() => void c.query('commit'), 300);
      expect(await closing).toBe(true);
    });
    expect((await row(a))?.state).toBe('read_only');
  }, 20_000);

  it("leaves the session's own lock_timeout: the wait is for this one statement", async () => {
    const pool = await openTenantPool(await databaseIdOf(a, 'admin'), 'admin');
    // More at once than the pool has connections, so that each of them answers.
    const waits = async () => {
      const rows = await Promise.all(
        Array.from({ length: 40 }, () =>
          pool.unsafe(`select current_setting('lock_timeout') as wait, pg_sleep(0.02)`),
        ),
      );
      return new Set(rows.map(([r]) => String(r?.wait)));
    };
    const [own] = await withConn('admin', 'tenant', (c) =>
      c.query<{ wait: string }>(`select current_setting('lock_timeout') as wait`),
    );
    await setState(a, 'active');
    expect(await closeTenantToChanges(a)).toBe(true);
    expect(await waits()).toEqual(new Set([own?.wait]));
  });

  it('is refused to the client role, and to a call without a tenant', async () => {
    await withConn('client', 'tenant', async (c) => {
      await expect(
        c.query('select tenant_fn.close_tenant_writes($1::uuid)', [a]),
      ).rejects.toMatchObject({ code: '42501' });
    });
    await withConn('admin', 'tenant', async (c) => {
      await expect(c.query('select tenant_fn.close_tenant_writes(null)')).rejects.toThrow(
        'invalid_argument',
      );
      await expect(
        c.query(`select hosting.set_state($1::uuid, 'active', null)`, [a]),
      ).rejects.toMatchObject({ code: '42501' });
      // The session's own tenant setting is put back.
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [b]);
      await c.query('select tenant_fn.close_tenant_writes($1::uuid)', [a]);
      const [setting] = await c.query(`select current_setting('app.tenant_id') as id`);
      expect(setting?.id).toBe(b);
      await c.query('rollback');
    });
    await expect(closeTenantToChanges('x')).rejects.toThrow(TypeError);
  });
});

describe('closeTenantUnless', () => {
  /** The error a promise rejects with; fails when it resolves. */
  const failure = (promise: Promise<unknown>): Promise<Error> =>
    promise.then(
      () => {
        throw new Error('expected a rejection');
      },
      (error: Error) => error,
    );

  it('closes when nothing keeps the tenant; true or a throw leaves its row as it was', async () => {
    for (const state of ['active', null]) {
      await setState(a, state);
      const before = await row(a);
      let asked = '';
      let open: boolean | null = null;
      expect(
        await closeTenantUnless(a, async (tx, wasOpen) => {
          open = wasOpen;
          const [seen] = await tx.query<{ id: string }>(
            `select current_setting('app.tenant_id') as id`,
          );
          asked = String(seen?.id);
          return true;
        }),
      ).toBe(false);
      expect([asked, open]).toEqual([a, true]);
      expect(await tenantIsOpen(a)).toBe(true);
      expect(await row(a)).toEqual(before);
      // The tenant is proven to be open, and what failed is told.
      const failed = await failure(
        closeTenantUnless(a, async () => {
          throw new Error('no answer');
        }),
      );
      expect(failed).toBeInstanceOf(TenantNotClosedError);
      expect(failed.cause).toMatchObject({ message: 'no answer' });
      // Nor did the look for the proof leave a row.
      expect(await row(a)).toEqual(before);
      expect(await closeTenantUnless(a, async () => false)).toBe(true);
      expect((await row(a))?.state).toBe('read_only');
      // Closed before: it stays closed, whatever the answer.
      expect(await tenantIsOpen(a)).toBe(false);
      const seen: boolean[] = [];
      expect(
        await closeTenantUnless(a, async (_tx, wasOpen) => {
          seen.push(wasOpen);
          return true;
        }),
      ).toBe(false);
      expect(seen).toEqual([false]);
      expect((await row(a))?.state).toBe('read_only');
    }
  });

  it('asks after the write under way has committed, and only reads', async () => {
    await setState(a, 'active');
    await withConn('client', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select hosting.enter($1::uuid, 'main', true)`, [a]);
      let committed = false;
      const closing = closeTenantUnless(a, async () => committed);
      setTimeout(() => {
        committed = true;
        void c.query('commit');
      }, 300);
      expect(await closing).toBe(false);
    });
    await expect(
      closeTenantUnless(a, async (tx) => {
        await tx.query(`insert into tenant.legal_entities (tenant_id) values ($1::uuid)`, [a]);
        return false;
      }),
    ).rejects.toMatchObject({ name: 'TenantNotClosedError', cause: { code: '25006' } });
    expect((await row(a))?.state).toBe('active');
  }, 20_000);

  it('waits for a write under way 2 seconds, then gives up: not closed, not asked', async () => {
    await setState(a, 'active');
    let asked = 0;
    await withConn('client', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select hosting.enter($1::uuid, 'main', true)`, [a]);
      const began = performance.now();
      const failed = await failure(
        closeTenantUnless(a, async () => {
          asked += 1;
          return false;
        }),
      );
      expect(failed).toBeInstanceOf(TenantNotClosedError);
      expect(failed.cause).toMatchObject({ code: '55P03' });
      expect(performance.now() - began).toBeLessThan(6_000);
      await c.query('rollback');
    });
    expect(asked).toBe(0);
    expect((await row(a))?.state).toBe('active');
  }, 20_000);

  it('bounds each statement of the question, and the time between them, as it holds the lock', async () => {
    await setState(a, 'active');
    let limits: Record<string, string> = {};
    await closeTenantUnless(a, async (tx) => {
      const rows = await tx.query<{ name: string; setting: string }>(
        `select name, setting from pg_settings
          where name in ('statement_timeout', 'idle_in_transaction_session_timeout')`,
      );
      limits = Object.fromEntries(rows.map((r) => [r.name, r.setting]));
      return true;
    });
    expect(limits).toEqual({
      statement_timeout: String(CLOSE_STATEMENT_MS),
      idle_in_transaction_session_timeout: String(CLOSE_STATEMENT_MS),
    });
  });

  it('a failure that may hide a closing is told as it is: the tenant is closed, or was before', async () => {
    // As when the answer of the commit is lost: this one fails, and a closing stands when it looks.
    await setState(a, 'active');
    let other: Promise<boolean> = Promise.resolve(false);
    await expect(
      closeTenantUnless(a, async (tx) => {
        other = closeTenantToChanges(a);
        other.catch(() => {});
        // Until it waits for the lock that this transaction holds: then it comes before the look.
        for (let waits = false; !waits; ) {
          const [seen] = await tx.query<{ waits: boolean }>(
            `select exists (select 1 from pg_catalog.pg_locks l
                             where not l.granted
                               and pg_backend_pid() = any(pg_blocking_pids(l.pid))) as waits`,
          );
          waits = seen?.waits === true;
        }
        throw new Error('the answer was lost');
      }),
    ).rejects.toThrow('the answer was lost');
    expect(await other).toBe(true);
    expect((await row(a))?.state).toBe('read_only');
    const closedBefore = await failure(
      closeTenantUnless(a, async () => {
        throw new Error('no answer');
      }),
    );
    expect(closedBefore).not.toBeInstanceOf(TenantNotClosedError);
    expect(closedBefore.message).toBe('no answer');
    await setState(a, 'active');
  }, 20_000);

  it('throws for a tenant whose data moved to another database', async () => {
    await setState(a, 'moved', 'elsewhere');
    await expect(closeTenantUnless(a, async () => false)).rejects.toThrow(
      TenantNotBeingDeletedError,
    );
    await setState(a, 'active');
    await expect(closeTenantUnless('x', async () => false)).rejects.toThrow(TypeError);
  });
});
