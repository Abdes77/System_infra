// The line of a deletion (autobuild/reports/chain-f-lifecycle-1.md, step S2): `mayDelete` asked in
// `check` and again by `beginRemoval` in one transaction with the tenant's lock and the mark
// `cursor.removalStartedAt`; past it the deletion runs to its end. The races are held at the lock by a
// second connection in both orders, never by a sleep. "Untouched" is a stored file and its row still
// there and no mark. Deletions of staff run on the real time; automatic ones around T0, more than a
// year ahead, with the database's time from the seam. Every run is of one operation, by its id.
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closedInvoice, newEntity } from '../../../db/test/documents/support.ts';
import { rowCounts } from '../../../db/test/lifecycle/support.ts';
import '../../src/index.ts';
import { DELETION_STUCK_RULE } from '../../src/lifecycle/alert-rules.ts';
import { createAutoDeletions } from '../../src/lifecycle/auto.ts';
import {
  createDeleteRunner,
  type DeletePhase,
  type DeleteRunnerOptions,
  type DeletionLook,
  mayDelete,
  NOTICE_WAIT_MS,
  removalBegun,
} from '../../src/lifecycle/delete.ts';
import {
  createOperation,
  getOperation,
  type Operation,
  readOperationRow,
} from '../../src/lifecycle/operations.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import { runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { lockTenant } from '../../src/tenant-lock.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import {
  closedAtOf,
  giveBillingUser,
  inTenant,
  newTenant,
  operationRow,
  plantAudit,
  plantInvoice,
  platformCount,
  quietly,
  type RunToEndOptions,
  registered,
  retainedLines,
  runToEnd,
  setAutoDelete,
  setStatus,
  storeTenantFile,
  stubStores,
  unique,
  useFakeInbox,
  waiterFor,
} from './delete-support.ts';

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

// The answer of a commit that is lost on its way: the next transaction commits, then throws.
const answer = vi.hoisted(() => ({ lost: false }));
// The tenants whose own database gives no answer, or an answer that is no count, to a read.
const deaf = vi.hoisted(() => new Map<string, 'down' | 'no count'>());
// What goes wrong for a tenant in the transaction that ends its writes: its count, or the answer of its
// commit (a real one, so the tenant is closed then).
const closing = vi.hoisted(() => new Map<string, 'count fails' | 'answer lost'>());
// The tenant whose platform row cannot be read by `mayDelete`.
const unread = vi.hoisted(() => ({ tenantId: '' }));
// The tenant databases opened, and how many of them inside a transaction of the platform database.
const opened = vi.hoisted(() => ({ transactions: 0, all: 0, inside: 0 }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      opened.all += 1;
      if (opened.transactions > 0) opened.inside += 1;
      const db = real.getTenantDb(...args);
      const how = deaf.get(args[0]);
      if (!how) return db;
      const read = async () => {
        if (how === 'down') throw new Error('the database of the tenant is away');
        return Number.NaN;
      };
      return { ...db, read } as typeof db;
    },
    closeTenantUnless: async (
      ...[tenantId, keep, env]: Parameters<typeof real.closeTenantUnless>
    ): Promise<boolean> => {
      const how = closing.get(tenantId);
      const fails = async (): Promise<boolean> => {
        throw new Error('the count gave no answer');
      };
      const closed = await real.closeTenantUnless(
        tenantId,
        how === 'count fails' ? fails : keep,
        env,
      );
      if (how === 'answer lost') throw new Error('the connection ended before the answer');
      return closed;
    },
    authDb: (...args: Parameters<typeof real.authDb>) => {
      const db = real.authDb(...args);
      return {
        ...db,
        query: (async (text: string, params?: readonly unknown[]) => {
          if (params?.[0] === unread.tenantId && text.includes('as closed_since')) {
            throw new Error('the platform database gave no answer');
          }
          return db.query(text, params);
        }) as typeof db.query,
        transaction: async <T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> => {
          const lost = answer.lost;
          answer.lost = false;
          opened.transactions += 1;
          const out = await db.transaction(fn).finally(() => {
            opened.transactions -= 1;
          });
          if (lost) throw new Error('the connection ended before the answer of the commit');
          return out;
        },
      };
    },
  };
});

useFakeInbox();

const DAY = 86_400_000;
const HOUR = 3_600_000;
const T0 = new Date(Math.floor((Date.now() + 400 * DAY) / DAY) * DAY + 10 * HOUR);
const at = (ms: number): Date => new Date(T0.getTime() + ms);
const PREFIX = unique('t11f_line');
const app = staffApp({ lifecycleTick: false });
const made: string[] = [];
let stores: ReturnType<typeof stubStores>;
let owner: StaffTestSession;

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));

beforeAll(async () => {
  stores = stubStores();
  owner = await signInStaff('owner');
  // `overrides.setFeature` refuses a key without its row, and a new test database has none yet.
  await sql(
    `insert into platform.features (key) values ('lifecycle.auto_delete') on conflict do nothing`,
  );
}, 30_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await sql('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [made]);
  await sql('delete from platform.tenant_restore_runs where tenant_id = any($1::uuid[])', [made]);
  await sql('delete from platform.job_cursors where name like $1', [`${PREFIX}.%`]);
});

interface World {
  id: string;
  subdomain: string;
  op: Operation;
  automatic: boolean;
}

/** A closed tenant with a stored file and a deletion that staff asked for, on the real time. */
async function byStaff(): Promise<World> {
  const t = await newTenant('lns');
  made.push(t.tenantId);
  await storeTenantFile(stores.objects, t.tenantId, 'bytes');
  const op = await createOperation(t.tenantId, 'delete', { requestedBy: owner.staffId });
  return { id: t.tenantId, subdomain: t.subdomain, op, automatic: false };
}

/** The same with an automatic deletion that may delete at T0: closed 40 days, told 8 days ago. */
async function byItself(): Promise<World> {
  const t = await newTenant('lna');
  made.push(t.tenantId);
  await storeTenantFile(stores.objects, t.tenantId, 'bytes');
  await closeAt(t.tenantId, at(-40 * DAY));
  await setAutoDelete(t.tenantId);
  await giveBillingUser(t.tenantId);
  const op = await createOperation(t.tenantId, 'delete', { reason: 'automatic' });
  await sql(
    `update platform.tenant_operations
        set created_at = $2::timestamptz, notice_sent_at = $3::timestamptz,
            not_before = $4::timestamptz
      where id = $1::uuid`,
    [op.id, iso(-10 * DAY), iso(-8 * DAY), iso(-DAY)],
  );
  return { id: t.tenantId, subdomain: t.subdomain, op, automatic: true };
}
const worlds = { staff: byStaff, automatic: byItself };

const iso = (ms: number): string => at(ms).toISOString();
const closeAt = (id: string, time: Date | null) =>
  sql(`update platform.tenants set status = 'closed', closed_at = $2 where id = $1::uuid`, [
    id,
    time?.toISOString() ?? null,
  ]);
/** The tenant closed at `time`, and the request made for that closing. */
const askedFor = async (w: World, time: Date | null) => {
  await closeAt(w.id, time);
  await sql(
    `update platform.tenant_operations
        set cursor = jsonb_build_object('closing', $2::text::jsonb) where id = $1::uuid`,
    [w.op.id, JSON.stringify({ at: time?.toISOString() ?? null, by: w.op.requestedBy })],
  );
};
const keepDays = (id: string, days: number) =>
  sql(
    `insert into platform.tenant_retention (tenant_id, closed_keep_days, reason, updated_by)
     values ($1::uuid, $2, 'asked by the tenant', $3::uuid)
     on conflict (tenant_id) do update set closed_keep_days = excluded.closed_keep_days`,
    [id, days, owner.staffId],
  );
const openRestore = async (id: string, c: SqlRunner | null = null): Promise<string> => {
  const run = newId();
  const text = `insert into platform.tenant_restore_runs
       (id, tenant_id, at, dry_run, reason, requested_by, via)
     values ($1, $2, now(), true, 'line test', $3, 'api')`;
  await (c ? c.query(text, [run, id, owner.staffId]) : sql(text, [run, id, owner.staffId]));
  return run;
};
const endRestore = (run: string) =>
  sql(`update platform.tenant_restore_runs set state = 'cancelled' where id = $1`, [run]);
/** The audit row that `overrides.setFeature` leaves when staff switch the key off, at `time`. */
const switchedOffAt = (id: string, time: Date) =>
  sql(
    `insert into platform.staff_audit (id, at, staff_id, action, target, detail)
     values ($1, $2::timestamptz, $3, 'overrides.setFeature', $4, $5::text::jsonb)`,
    [
      newId(),
      time.toISOString(),
      owner.staffId,
      `tenant:${id}`,
      JSON.stringify({ input: { tenantId: id, key: 'lifecycle.auto_delete', enabled: false } }),
    ],
  );
/** An export of the tenant that is running; answers how to end it. */
const runningExport = async (id: string) => {
  const exp = await createOperation(id, 'export');
  await sql(
    `update platform.tenant_operations
        set state = 'running', lease_until = now() + interval '900 days' where id = $1`,
    [exp.id],
  );
  return () =>
    sql(
      `update platform.tenant_operations set state = 'cancelled', lease_until = null where id = $1`,
      [exp.id],
    );
};

const runnerOf = (options: DeleteRunnerOptions = {}) =>
  createDeleteRunner({ onlyTables: ['file_objects'], cancelSubscriptions: false, ...options });
/** The options of a runner that stops (a throw) the first time `phase` comes next, after `then`. */
const stopAt = (phase: DeletePhase, then?: () => Promise<unknown>): DeleteRunnerOptions => {
  let stopped = false;
  return {
    async afterPhase(next) {
      if (next !== phase || stopped) return;
      stopped = true;
      await then?.();
      throw new Error(`test stop before ${next}`);
    },
  };
};
/** The same right after the mark was committed. */
const stopAfterLine = (then?: () => Promise<unknown>): DeleteRunnerOptions => {
  let stopped = false;
  return {
    async afterLine() {
      if (stopped) return;
      stopped = true;
      await then?.();
      throw new Error('test stop after the line');
    },
  };
};
/** Later than every run before it, on the tick's time line of the world. */
let runs = 0;
const go = (w: World, options: DeleteRunnerOptions = {}, more: Partial<RunToEndOptions> = {}) => {
  runs += 1;
  const from = w.automatic ? T0.getTime() : Date.now();
  return quietly(() =>
    runToEnd(w.op.id, {
      runner: runnerOf(options),
      base: new Date(from + runs * HOUR),
      ...(w.automatic ? { databaseNow: async () => T0 } : {}),
      ...more,
    }),
  );
};

const mark = async (w: World) => (await operationRow(w.op.id))?.cursor.removalStartedAt ?? null;
/** The file and its row are there, and the deletion did not pass the line. */
async function expectUntouched(w: World) {
  expect(existsSync(join(stores.objectsDir, 't', w.id))).toBe(true);
  expect((await rowCounts('tenant', w.id, ['file_objects'])).file_objects).toBe(1);
  expect(await mark(w)).toBeNull();
  expect(await platformCount('platform.tenants where id = $1::uuid', w.id)).toBe(1);
}
async function expectEnd(w: World, state: string, code: string | null) {
  expect(await operationRow(w.op.id)).toMatchObject({ state, error_code: code });
  if (state === 'done') {
    expect(await platformCount('platform.tenants where id = $1::uuid', w.id)).toBe(0);
    expect(existsSync(join(stores.objectsDir, 't', w.id))).toBe(false);
  } else await expectUntouched(w);
}
/** Brings the deletion to `objects`, right before the line. */
async function toLine(w: World) {
  await go(w, stopAt('objects'), { maxRuns: 1 });
  expect((await operationRow(w.op.id))?.cursor.phase).toBe('objects');
  await expectUntouched(w);
}

const pidOf = async (c: SqlRunner): Promise<number> =>
  (await c.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid as number;
/** Runs `fn` in a transaction of a connection of its own; rolled back on a throw or without a commit. */
const inTransaction = <T>(fn: (c: SqlRunner, pid: number) => Promise<T>): Promise<T> =>
  withConn('migrator', 'platform', async (c) => {
    const pid = await pidOf(c);
    await c.query('begin');
    try {
      return await fn(c, pid);
    } finally {
      await c.query('rollback');
    }
  });

/**
 * `change` under way on another connection, not committed, when the deletion comes to the line: it
 * waits, nothing is removed; then the change commits and the deletion goes on.
 */
async function otherFirst(w: World, change: (c: SqlRunner) => Promise<unknown>) {
  await toLine(w);
  await inTransaction(async (c, pid) => {
    await change(c);
    const deletion = go(w);
    deletion.catch(() => {});
    await waiterFor(pid);
    await expectUntouched(w);
    await c.query('commit');
    await deletion;
  });
}
const lock = (c: SqlRunner, id: string) =>
  c.query('select 1 from platform.tenants where id = $1::uuid for update', [id]);

describe('the line, held at the lock', () => {
  it.each(['staff', 'automatic'] as const)(
    'reopened first: the %s deletion waits, then ends not_closed and removes nothing',
    async (kind) => {
      const w = await worlds[kind]();
      await otherFirst(w, async (c) => {
        await lock(c, w.id);
        await c.query(
          `update platform.tenants set status = 'active', closed_at = null where id = $1::uuid`,
          [w.id],
        );
      });
      await expectEnd(w, 'cancelled', 'not_closed');
    },
  );

  it('its region changed first: the deletion ends other_region at the line and removes nothing (TS7B-F4)', async () => {
    const w = await byStaff();
    await otherFirst(w, async (c) => {
      await lock(c, w.id);
      await c.query(`update platform.tenants set region = 'na' where id = $1::uuid`, [w.id]);
    });
    await expectEnd(w, 'failed', 'other_region');
  });

  it('the deletion first: a reopening waits for it, finds removalBegun and refuses; the tenant goes', async () => {
    const w = await byStaff();
    let answered: () => void = () => {};
    const reopenAnswered = new Promise<void>((resolve) => {
      answered = resolve;
    });
    await inTransaction(async (c, pid) => {
      const deletion = go(w, {
        // c holds the operation's row, so the deletion stops at its mark, the tenant locked.
        async afterPhase(next) {
          if (next === 'objects') {
            await c.query(
              'select 1 from platform.tenant_operations where id = $1::uuid for update',
              [w.op.id],
            );
          }
        },
        afterLine: () => reopenAnswered,
      });
      deletion.catch(() => {});
      try {
        const holder = await waiterFor(pid);
        const reopened = inTransaction(async (d) => {
          await lockTenant(d, w.id);
          return removalBegun(w.id, d);
        });
        reopened.catch(() => {});
        const reopening = await waiterFor(holder);
        expect(reopening).not.toBe(pid);
        await expectUntouched(w);
        await c.query('commit');
        expect(await reopened).toBe(true);
      } finally {
        await c.query('rollback');
        answered();
        await deletion;
      }
    });
    await expectEnd(w, 'done', null);
  });

  /** A staff procedure under way, held at the row of `table`, when the deletion comes to the line. */
  async function procedureFirst(w: World, table: string, path: string, input: object) {
    await toLine(w);
    await inTransaction(async (c, pid) => {
      const held = await c.query(
        `select 1 from platform.${table} where tenant_id = $1::uuid for update`,
        [w.id],
      );
      expect(held).toHaveLength(1);
      const changed = app.call(path, { tenantId: w.id, ...input }, owner.cookie);
      changed.catch(() => {});
      const procedure = await waiterFor(pid);
      const deletion = go(w);
      deletion.catch(() => {});
      await waiterFor(procedure);
      await expectUntouched(w);
      await c.query('commit');
      const answer = await changed;
      expect(answer.status, JSON.stringify(answer.data)).toBe(200);
      await deletion;
    });
  }

  it('the key switched off first, by overrides.setFeature: switched_off', async () => {
    const w = await byItself();
    await procedureFirst(w, 'tenant_overrides', 'overrides.setFeature', {
      key: 'lifecycle.auto_delete',
      enabled: false,
    });
    await expectEnd(w, 'cancelled', 'switched_off');
  });

  it('the retention lengthened first, by lifecycle.setRetention: extended', async () => {
    const w = await byItself();
    await keepDays(w.id, 30);
    await procedureFirst(w, 'tenant_retention', 'lifecycle.setRetention', {
      closedKeepDays: 60,
      reason: 'asked by the tenant',
    });
    await expectEnd(w, 'cancelled', 'extended');
  });

  it('a restore run under way first: restore_open; once it ended a new deletion deletes', async () => {
    const w = await byStaff();
    let run = '';
    await otherFirst(w, async (c) => {
      run = await openRestore(w.id, c);
    });
    await expectEnd(w, 'failed', 'restore_open');
    await endRestore(run);
    const next = {
      ...w,
      op: await createOperation(w.id, 'delete', { requestedBy: owner.staffId }),
    };
    await go(next);
    await expectEnd(next, 'done', null);
  });

  it.each(['staff', 'automatic'] as const)(
    'reopened and closed again first: the %s deletion ends not_closed',
    async (kind) => {
      const w = await worlds[kind]();
      // For the automatic one still before it was made and 30 days ago: only the closing differs.
      const again = w.automatic ? at(-35 * DAY) : new Date(Date.now() + 1_000);
      await otherFirst(w, async (c) => {
        await lock(c, w.id);
        await c.query('update platform.tenants set closed_at = $2 where id = $1::uuid', [
          w.id,
          again.toISOString(),
        ]);
      });
      await expectEnd(w, 'cancelled', 'not_closed');
    },
  );

  it('a holder that lost its lease while it waited stops at the mark, with nothing removed', async () => {
    const w = await byStaff();
    await toLine(w);
    await inTransaction(async (c, pid) => {
      await lock(c, w.id);
      const tick = quietly(() =>
        runLifecycleTick({
          budgetMs: 60_000,
          now: new Date(Date.now() + 500 * HOUR),
          clock: () => 0,
          seams: {
            tenantIds: [w.id],
            runners: { delete: runnerOf() },
            cursorPrefix: PREFIX,
            perTick: [],
            hourly: {},
          },
        }),
      );
      tick.catch(() => {});
      await waiterFor(pid);
      // As the claim of another tick after the lease ended.
      await c.query(
        `update platform.tenant_operations set lease_until = lease_until + interval '1 hour'
          where id = $1::uuid`,
        [w.op.id],
      );
      await c.query('commit');
      expect((await tick).operation).toEqual({ kind: 'delete', outcome: 'lease_lost' });
    });
    expect((await operationRow(w.op.id))?.state).toBe('running');
    await expectUntouched(w);
  });
});

describe('a holder that is no longer the holder', () => {
  const requests: string[] = [];
  const stripe = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { type: 'api_error', message: 'stand-in failure' } }));
  });
  beforeAll(async () => {
    await new Promise<void>((done) => stripe.listen(0, '127.0.0.1', done));
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    vi.stubEnv(
      'STRIPE_MOCK_URL',
      `http://127.0.0.1:${(stripe.address() as { port: number }).port}`,
    );
  });
  afterAll(async () => {
    vi.stubEnv('STRIPE_MOCK_URL', '');
    await new Promise((done) => stripe.close(done));
  });

  it.each([
    ['whose lease was taken', `lease_until = lease_until + interval '1 hour'`, 'running'],
    ['whose operation was cancelled', `state = 'cancelled', error_code = 'x'`, 'cancelled'],
    ['that still holds it', 'attempts = attempts', 'failed'],
  ])(
    '%s during check: Stripe is asked only by the last',
    async (_what, set, state) => {
      const w = await byStaff();
      await sql(
        `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status)
       values ($1, 'standard', $2::uuid, $3, 'active')`,
        [newId(), w.id, unique('sub_')],
      );
      requests.length = 0;
      try {
        const ended = await go(
          w,
          { cancelSubscriptions: true },
          {
            maxRuns: 1,
            // `check` asks the time after its claim, before Stripe.
            databaseNow: async () => {
              await sql(`update platform.tenant_operations set ${set} where id = $1::uuid`, [
                w.op.id,
              ]);
              return new Date();
            },
          },
        );
        expect(ended.state).toBe(state);
      } finally {
        await sql('delete from auth.subscription where reference_id = $1::uuid', [w.id]);
      }
      expect(requests.length > 0).toBe(state === 'failed');
      await expectUntouched(w);
    },
    20_000,
  );
});

describe('the request, bound to the closing it was made for', () => {
  const ask = (w: { id: string; subdomain: string }) =>
    app.call('tenants.delete', { tenantId: w.id, confirmSubdomain: w.subdomain }, owner.cookie);
  const deletions = (id: string) =>
    sql<{ state: string; requested_by: string | null; cursor: Record<string, unknown> }>(
      `select state, requested_by::text as requested_by, cursor
         from platform.tenant_operations where tenant_id = $1::uuid and kind = 'delete'`,
      [id],
    );
  /** `request` while a reopening of the tenant is not committed yet; it waits for it. */
  const beforeReopening = <T>(id: string, request: () => Promise<T>): Promise<T> =>
    inTransaction(async (c, pid) => {
      await lock(c, id);
      await c.query(
        `update platform.tenants set status = 'active', closed_at = null where id = $1::uuid`,
        [id],
      );
      const asked = request();
      asked.catch(() => {});
      await waiterFor(pid);
      await c.query('commit');
      return asked;
    });

  it('made in the instant before a reopening commits: refused, nothing written', async () => {
    const t = await newTenant('lnr');
    made.push(t.tenantId);
    const w = { id: t.tenantId, subdomain: t.subdomain };
    const res = await beforeReopening(w.id, () => ask(w));
    expect(res.status).toBe(422);
    expect(res.data).toMatchObject({ data: { issues: [{ code: 'not_closed' }] } });
    expect(await deletions(w.id)).toEqual([]);
    expect(await platformCount('platform.tenants where id = $1::uuid', w.id)).toBe(1);

    await setStatus(w.id, 'closed');
    await expect(
      beforeReopening(w.id, () => createOperation(w.id, 'delete')),
    ).rejects.toMatchObject({ code: 'not_closed' });
    expect(await deletions(w.id)).toEqual([]);
  });

  it('a takeover in that instant: refused, the waiting deletion as it was', async () => {
    const w = await byItself();
    const before = await deletions(w.id);
    const res = await beforeReopening(w.id, () => ask(w));
    expect(res.status).toBe(422);
    expect(await deletions(w.id)).toEqual(before);
    await expectUntouched(w);
  });

  it('asked for, not run yet, then reopened and closed again: not_closed, untouched', async () => {
    const w = await byStaff();
    expect((await operationRow(w.op.id))?.cursor).toEqual({
      closing: { at: await closedAtOf(w.id), by: owner.staffId },
    });
    await setStatus(w.id, 'active');
    // Even before the request by the clock: the closing is compared, not the times.
    await closeAt(w.id, new Date(Date.now() - HOUR));
    await go(w);
    await expectEnd(w, 'cancelled', 'not_closed');
  });

  it('a takeover under the new closing carries that one, and deletes', async () => {
    const w = await byItself();
    await setStatus(w.id, 'active');
    await setStatus(w.id, 'closed');
    // Closed after the deletion was made: without the new closing it would end `not_closed`.
    await closeAt(w.id, at(-5 * DAY));
    // A running export keeps the request from running it to its end.
    const endExport = await runningExport(w.id);
    const res = await ask(w);
    expect(res.data).toMatchObject({ deleted: false, operationId: w.op.id });
    expect((await operationRow(w.op.id))?.cursor.closing).toEqual({
      at: await closedAtOf(w.id),
      by: owner.staffId,
    });
    await endExport();
    await go({ ...w, automatic: false });
    await expectEnd(w, 'done', null);
  });

  it('one of an earlier release, without a closing: not_closed when closed since, else deletes', async () => {
    const bare = async () => {
      const w = await byStaff();
      await sql(`update platform.tenant_operations set cursor = '{}' where id = $1::uuid`, [
        w.op.id,
      ]);
      return w;
    };
    const [again, same] = [await bare(), await bare()];
    await closeAt(again.id, new Date(Date.now() + 1_000));
    await go(again);
    await expectEnd(again, 'cancelled', 'not_closed');
    await go(same);
    await expectEnd(same, 'done', null);
  });
});

describe('the lock order of a reopening', () => {
  /**
   * As `tenants.reopen` (track TUI08): the tenant's row, and last the whole table of the operations
   * until its commit. Whoever held a row of that table while it waits for the tenant would close a ring.
   */
  const reopening = <T>(id: string, other: () => Promise<T>): Promise<T> =>
    inTransaction(async (c, pid) => {
      await c.query("set local lock_timeout = '10s'");
      await lock(c, id);
      const waits = other();
      waits.catch(() => {});
      await waiterFor(pid);
      await c.query('lock table platform.tenant_operations in share row exclusive mode');
      await c.query(
        `update platform.tenants set status = 'active', closed_at = null where id = $1::uuid`,
        [id],
      );
      await c.query('commit');
      return waits;
    });

  it('a deletion at the line waits holding nothing of the table: no deadlock', async () => {
    const w = await byStaff();
    await toLine(w);
    // In one run: a deadlock would throw, and a second run would hide it.
    expect((await reopening(w.id, () => go(w))).runs).toBe(1);
    await expectEnd(w, 'cancelled', 'not_closed');
  });

  it('so does a new deletion, and a takeover', async () => {
    const t = await newTenant('lno');
    made.push(t.tenantId);
    await expect(
      reopening(t.tenantId, () => createOperation(t.tenantId, 'delete')),
    ).rejects.toMatchObject({ code: 'not_closed' });
    const w = await byItself();
    const res = await reopening(w.id, () =>
      app.call('tenants.delete', { tenantId: w.id, confirmSubdomain: w.subdomain }, owner.cookie),
    );
    expect(res.status).toBe(422);
  });
});

describe('mayDelete', () => {
  const [week, hour] = [7 * DAY, HOUR];
  type Look = [code: string, until?: number | null];
  type Case = [
    what: string,
    plant: (w: World) => Promise<unknown>,
    automatic: Look,
    staff: Look,
    closing?: { at: string | null },
    now?: Date,
  ];
  const nothing = async () => {};
  const change = (set: string, params: unknown[] = []) => {
    return (w: World) =>
      sql(`update platform.tenant_operations set ${set} where id = $1::uuid`, [w.op.id, ...params]);
  };
  const active = (w: World) =>
    sql(`update platform.tenants set status = 'active' where id = $1::uuid`, [w.id]);
  const paused = change(`progress = '{"paused":"switched_off"}'`);
  const cases: Case[] = [
    ['closed, told and due', nothing, ['ok'], ['ok']],
    ['open again', active, ['not_closed'], ['not_closed']],
    ['another closing', nothing, ['not_closed'], ['not_closed'], { at: iso(-41 * DAY) }],
    ['the same closing', nothing, ['ok'], ['ok'], { at: iso(-40 * DAY) }],
    ['dated since', nothing, ['ok'], ['ok'], { at: null }],
    ['never dated', (w) => closeAt(w.id, null), ['not_closed'], ['ok'], { at: null }],
    // Without a closing of its own it is of an earlier release: staff ask again.
    [
      'closed after it was made',
      (w) => closeAt(w.id, at(-9 * DAY)),
      ['not_closed'],
      ['not_closed'],
    ],
    [
      'closed after it was made, by its own closing',
      (w) => closeAt(w.id, at(-9 * DAY)),
      ['not_closed'],
      ['ok'],
      { at: iso(-9 * DAY) },
    ],
    ['marked paused, key on', paused, ['switched_off', -DAY], ['ok']],
    ['the key off', (w) => setAutoDelete(w.id, false), ['switched_off', -DAY], ['ok']],
    [
      'the key off and on since it was made',
      (w) => switchedOffAt(w.id, at(-9 * DAY)),
      ['switched_off', -DAY],
      ['ok'],
    ],
    ['the key off before', (w) => switchedOffAt(w.id, at(-11 * DAY)), ['ok'], ['ok']],
    ['kept 60 days', (w) => keepDays(w.id, 60), ['extended', null], ['ok']],
    ['kept 45 days', (w) => keepDays(w.id, 45), ['extended', 5 * DAY], ['ok']],
    ['kept until this moment', (w) => keepDays(w.id, 40), ['ok'], ['ok']],
    ['nobody told', change('notice_sent_at = null'), ['not_due', hour], ['ok']],
    [
      'told less than 7 days ago',
      change('notice_sent_at = $2::timestamptz', [iso(1 - week)]),
      ['not_due', 1],
      ['ok'],
    ],
    ['told 7 days ago', change('notice_sent_at = $2::timestamptz', [iso(-week)]), ['ok'], ['ok']],
    [
      'its own day still to come',
      change('not_before = $2::timestamptz', [iso(2 * DAY)]),
      ['not_due', 2 * DAY],
      ['ok'],
    ],
    ['a restore open', (w) => openRestore(w.id), ['restore_open'], ['restore_open']],
    ['no time to compare', nothing, ['extended', null], ['ok'], undefined, new Date(Number.NaN)],
    // The order, two at once.
    [
      'open again with the key off',
      async (w) => {
        await active(w);
        await setAutoDelete(w.id, false);
      },
      ['not_closed'],
      ['not_closed'],
    ],
    [
      'the key off and kept 60 days',
      async (w) => {
        await keepDays(w.id, 60);
        await setAutoDelete(w.id, false);
      },
      ['switched_off', -DAY],
      ['ok'],
    ],
    [
      'kept 60 days and nobody told',
      async (w) => {
        await keepDays(w.id, 60);
        await change('notice_sent_at = null')(w);
      },
      ['extended', null],
      ['ok'],
    ],
    [
      'nobody told and a restore open',
      async (w) => {
        await openRestore(w.id);
        await change('notice_sent_at = null')(w);
      },
      ['not_due', hour],
      ['restore_open'],
    ],
  ];

  const shown = (look: DeletionLook): Look =>
    look.ok ? ['ok'] : [look.code, look.until ? look.until.getTime() - T0.getTime() : null];
  const expected = ([code, until = null]: Look): Look => (code === 'ok' ? ['ok'] : [code, until]);

  it.each(cases)('%s', async (_what, plant, automatic, staff, closing, now = T0) => {
    const w = await byItself();
    await plant(w);
    const op = (await getOperation(w.op.id)) as Operation;
    // Without documents; one of staff has no answer about them and needs none.
    const ask = (o: Operation, posted: boolean | null = null) =>
      mayDelete(authDb('admin'), o, closing ?? null, now, posted);
    expect(shown(await ask(op, false))).toEqual(expected(automatic));
    // The same one taken over by staff, and one staff asked for.
    expect(shown(await ask({ ...op, requestedBy: owner.staffId }))).toEqual(expected(staff));
    expect(shown(await ask({ ...op, reason: null }))).toEqual(expected(staff));
  });

  it('a tenant that is gone', async () => {
    const op = { ...(await byStaff()).op, tenantId: newId() };
    expect(await mayDelete(authDb('admin'), op, null, new Date(), null)).toEqual({
      ok: false,
      code: 'tenant_gone',
      tenant: null,
      until: null,
    });
  });

  it('an automatic one with posted documents is refused for good; without an answer it throws, unless refused first', async () => {
    const w = await byItself();
    const op = (await getOperation(w.op.id)) as Operation;
    const ask = (posted: boolean | null) => mayDelete(authDb('admin'), op, null, T0, posted);
    expect(shown(await ask(true))).toEqual(['posted_documents', null]);
    // Nothing but a clear no lets it go on.
    expect(shown(await ask(0 as unknown as boolean))).toEqual(['posted_documents', null]);
    await expect(ask(null)).rejects.toMatchObject({ code: 'posted_unreadable' });
    await keepDays(w.id, 60);
    expect(shown(await ask(null))).toEqual(['extended', null]);
    expect(shown(await ask(true))).toEqual(['extended', null]);
  });
});

describe('posted financial documents', () => {
  const hourly = (w: World, now = T0) =>
    createAutoDeletions()({
      now,
      left: () => 60_000,
      cursorPrefix: PREFIX,
      tenantIds: [w.id],
      databaseNow: async () => now,
    });
  const invoices = async (id: string) => (await rowCounts('tenant', id, ['rt_invoice'])).rt_invoice;
  /** The ids of the documents in the `documents` files of the deletion's last pass. */
  const documentsKept = async (w: World, pass = '') => {
    const out: unknown[] = [];
    for (const f of await registered(w.id)) {
      if (f.kind !== 'documents' || !f.object_key.endsWith(`-${w.op.id}${pass}.jsonl.gz`)) continue;
      for (const line of await retainedLines(f.object_key)) {
        if ('document' in line) out.push((line.document as { id: string }).id);
      }
    }
    return out.sort();
  };

  it.each(['posted', 'reversed'] as const)(
    'a %s invoice: cancelled at the first look, before Stripe is asked, and not made again until closed anew',
    async (state) => {
      const w = await byItself();
      await plantInvoice(w.id, state);
      // A subscription and no key for Stripe: asking it would end or throw.
      await sql(
        `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status)
         values ($1, 'standard', $2::uuid, $3, 'active')`,
        [newId(), w.id, unique('sub_')],
      );
      await go(w, { cancelSubscriptions: true });
      await sql('delete from auth.subscription where reference_id = $1::uuid', [w.id]);
      await expectEnd(w, 'cancelled', 'posted_documents');
      expect((await operationRow(w.op.id))?.progress).toEqual({});
      expect(await invoices(w.id)).toBe(1);
      for (const now of [T0, at(60 * DAY)]) {
        const { detail } = await hourly(w, now);
        expect(detail).toMatchObject({ created: 0, noticesSent: 0 });
        expect(detail).not.toHaveProperty('withheld');
      }
      // Closed anew: asked again, with the same answer.
      await closeAt(w.id, at(DAY));
      expect((await hourly(w, at(60 * DAY))).detail).toMatchObject({ created: 0, withheld: 1 });
    },
  );

  it('only a draft, and a posted invoice of another tenant, hold nothing off', async () => {
    const [w, other] = [await byItself(), await byStaff()];
    await plantInvoice(w.id, 'draft');
    await plantInvoice(other.id, 'posted');
    await go(w);
    await expectEnd(w, 'done', null);
    expect(await invoices(other.id)).toBe(1);
  });

  // Step S5a: such a deletion went on without keeping them until then; now it keeps them first.
  it('staff delete a tenant with a posted invoice, asked for or taken over: it stands in the ops store', async () => {
    const [asked, waiting] = [await byStaff(), await byItself()];
    const planted = new Map<string, string>();
    for (const w of [asked, waiting]) {
      planted.set(w.id, (await plantInvoice(w.id, 'posted')).invoice);
    }
    await sql('update platform.tenant_operations set requested_by = $2::uuid where id = $1::uuid', [
      waiting.op.id,
      owner.staffId,
    ]);
    for (const w of [asked, waiting]) {
      await go(w);
      await expectEnd(w, 'done', null);
      expect(await invoices(w.id)).toBe(0);
      expect(await documentsKept(w)).toEqual([planted.get(w.id)]);
    }
  });

  describe('`tenants.delete` asks staff about them', () => {
    const ask = (w: World, more: object = {}) =>
      app.call(
        'tenants.delete',
        { tenantId: w.id, confirmSubdomain: w.subdomain, ...more },
        owner.cookie,
      );
    const tenantOnly = async (label: string): Promise<World> => {
      const t = await newTenant(label);
      made.push(t.tenantId);
      await storeTenantFile(stores.objects, t.tenantId, 'bytes');
      return { id: t.tenantId, subdomain: t.subdomain, op: {} as Operation, automatic: false };
    };
    const operationsOf = (id: string) =>
      platformCount('platform.tenant_operations where tenant_id = $1::uuid', id);

    it('says how many and does nothing until that number is confirmed; then the audit row has it', async () => {
      const w = await tenantOnly('lnq');
      await plantInvoice(w.id, 'posted');
      await plantInvoice(w.id, 'reversed');
      await plantInvoice(w.id, 'draft');
      for (const more of [{}, { confirmPostedDocuments: 0 }, { confirmPostedDocuments: 3 }]) {
        const res = await ask(w, more);
        expect(res.status).toBe(409);
        expect(res.data).toMatchObject({ data: { reason: 'posted_documents', fields: ['2'] } });
      }
      expect(await operationsOf(w.id)).toBe(0);
      expect(await invoices(w.id)).toBe(3);
      const res = await ask(w, { confirmPostedDocuments: 2 });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const { operationId, deleted } = res.data as { operationId: string; deleted: boolean };
      if (!deleted) {
        await go({ ...w, op: (await getOperation(operationId)) as Operation });
      }
      expect(await platformCount('platform.tenants where id = $1::uuid', w.id)).toBe(0);
      const audits = await sql<{ n: number }>(
        `select (detail->>'postedDocuments')::int as n from platform.staff_audit
          where action = 'tenants.delete' and target = $1 and detail->>'operationId' = $2`,
        [`tenant:${w.id}`, operationId],
      );
      expect(audits).toEqual([{ n: 2 }]);
    }, 60_000);

    it.each(['down', 'no count'] as const)(
      'no answer (%s) refuses too, whatever is confirmed, and leaves a waiting deletion as it is',
      async (how) => {
        const w = await byItself();
        const before = await operationRow(w.op.id);
        deaf.set(w.id, how);
        try {
          for (const more of [{}, { confirmPostedDocuments: 0 }, { confirmPostedDocuments: 1 }]) {
            const res = await quietly(() => ask(w, more));
            expect(res.status).toBe(409);
            expect(res.data).toMatchObject({ data: { reason: 'posted_unreadable' } });
          }
        } finally {
          deaf.delete(w.id);
        }
        expect(await operationRow(w.op.id)).toEqual(before);
        await expectUntouched(w);
      },
    );

    it('a tenant without any, or with a draft only, is not asked about', async () => {
      const w = await tenantOnly('lnw');
      await plantInvoice(w.id, 'draft');
      const res = await ask(w);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    }, 60_000);
  });

  it("a deletion of staff does not open the tenant's database for the question, so it may be away", async () => {
    const w = await byStaff();
    opened.all = 0;
    deaf.set(w.id, 'down');
    try {
      await go(w, stopAt('retain'), { maxRuns: 1 });
    } finally {
      deaf.delete(w.id);
    }
    expect((await operationRow(w.op.id))?.cursor.phase).toBe('retain');
    expect(opened.all).toBe(0);
  });

  describe('posted between the last look and the end of the writes', () => {
    /** The tenant's state in its database; null before the first write. */
    const hosted = (id: string) =>
      inTenant(id, async (q) => {
        const [row] = await q('select state from hosting.tenants where tenant_id = $1', [id]);
        return row ? String(row.state) : null;
      });
    /** A write of the app role, as `hosting.enter` lets it in; the invoice posted before `commit`. */
    const postAsApp = (id: string, commit: () => Promise<void>) =>
      withConn('client', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select hosting.enter($1::uuid, 'main', true)`, [id]);
        await closedInvoice(c, id, await newEntity(c, id));
        await commit();
        await c.query('commit');
      });

    it.each(['committed', 'under way'] as const)(
      '%s: it ends posted_documents and leaves the tenant as it was',
      async (how) => {
        const w = await byItself();
        let writer: Promise<unknown> = Promise.resolve();
        const { state } = await go(w, {
          afterLine: async () => {
            expect(await mark(w)).not.toBeNull();
            await new Promise<void>((posted, failed) => {
              writer = postAsApp(w.id, async () => {
                if (how === 'under way') {
                  posted();
                  await new Promise((r) => setTimeout(r, 400));
                }
              });
              writer.then(() => posted(), failed);
            });
          },
        });
        await writer;
        expect(state).toBe('cancelled');
        await expectEnd(w, 'cancelled', 'posted_documents');
        expect((await operationRow(w.op.id))?.progress).not.toHaveProperty('removalStartedAt');
        // It ended right there, and did not write the documents anew as one of staff would.
        expect((await operationRow(w.op.id))?.cursor).toMatchObject({ documents: { pass: 1 } });
        expect(await invoices(w.id)).toBe(1);
        // Open for writes, in the database's own state and by a write; free to be reopened.
        expect(await hosted(w.id)).not.toBe('read_only');
        await postAsApp(w.id, async () => {});
        expect(await invoices(w.id)).toBe(2);
        expect(await removalBegun(w.id, authDb('admin'))).toBe(false);
        // No entry on the list of deletions, and no certificate.
        const listed = (await opsStore()?.listDeletions()) ?? [];
        expect(listed.filter((d) => d.tenantId === w.id)).toEqual([]);
        expect(
          await platformCount('platform.deletion_certificates where tenant_id = $1::uuid', w.id),
        ).toBe(0);
        expect((await hourly(w)).detail).toMatchObject({ created: 0, noticesSent: 0 });
      },
    );

    it('a process that died after its line asks too when it goes on', async () => {
      const w = await byItself();
      await go(
        w,
        stopAfterLine(() => plantInvoice(w.id, 'posted')),
        { maxRuns: 1 },
      );
      expect(await mark(w)).not.toBeNull();
      await go(w);
      await expectEnd(w, 'cancelled', 'posted_documents');
      expect(await hosted(w.id)).not.toBe('read_only');
    });

    /** A write of the app role that stays under way, its invoice posted or not, until `end`. */
    const underWay = async (id: string, post: boolean) => {
      let release: () => void = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let writer: Promise<void> = Promise.resolve();
      await new Promise<void>((entered, failed) => {
        writer = withConn('client', 'tenant', async (c) => {
          await c.query('begin');
          await c.query(`select hosting.enter($1::uuid, 'main', true)`, [id]);
          if (post) await closedInvoice(c, id, await newEntity(c, id));
          entered();
          await released;
          await c.query('commit');
        });
        writer.catch(failed);
      });
      return async () => {
        release();
        await writer;
      };
    };
    /** A write of the tenant that is over: its database holds the tenant's row from then on. */
    const wroteBefore = (id: string) =>
      withConn('client', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select hosting.enter($1::uuid, 'main', true)`, [id]);
        await c.query('commit');
      });

    it.each([
      ['posts an invoice', true],
      ['posts nothing', false],
    ])(
      'a write that holds on for more than 2 seconds and %s: nothing is closed, the mark goes, and the next try asks anew',
      async (_what, post) => {
        const w = await byItself();
        await wroteBefore(w.id);
        let end = async () => {};
        try {
          const { state } = await go(
            w,
            {
              afterLine: async () => {
                expect(await mark(w)).not.toBeNull();
                end = await underWay(w.id, post);
              },
            },
            { maxRuns: 1 },
          );
          expect(state).toBe('running');
          expect((await operationRow(w.op.id))?.error_code).toBe('PostgresError');
          await expectUntouched(w);
          expect(await hosted(w.id)).toBe('active');
          expect(await removalBegun(w.id, authDb('admin'))).toBe(false);
        } finally {
          await end();
        }
        await go(w);
        if (post) {
          await expectEnd(w, 'cancelled', 'posted_documents');
          expect(await hosted(w.id)).toBe('active');
          expect(await invoices(w.id)).toBe(1);
        } else await expectEnd(w, 'done', null);
      },
      30_000,
    );

    it('such a write at every one of the five tries: failed, open, without a mark, so free to be reopened', async () => {
      const w = await byItself();
      await wroteBefore(w.id);
      let end = async () => {};
      let tries = 0;
      try {
        await go(w, {
          afterLine: async () => {
            tries += 1;
            if (tries === 1) end = await underWay(w.id, false);
          },
        });
      } finally {
        await end();
      }
      expect(tries).toBe(5);
      await expectEnd(w, 'failed', 'PostgresError');
      expect((await operationRow(w.op.id))?.progress).not.toHaveProperty('removalStartedAt');
      expect(await hosted(w.id)).toBe('active');
      expect(await removalBegun(w.id, authDb('admin'))).toBe(false);
    }, 60_000);

    it('a count that fails there: nothing goes, the mark is taken back, and it goes on once there is an answer', async () => {
      const w = await byItself();
      await wroteBefore(w.id);
      closing.set(w.id, 'count fails');
      try {
        expect((await go(w, {}, { maxRuns: 2 })).state).toBe('running');
      } finally {
        closing.delete(w.id);
      }
      expect((await operationRow(w.op.id))?.error_code).toBe('Error');
      await expectUntouched(w);
      expect(await hosted(w.id)).toBe('active');
      await go(w);
      await expectEnd(w, 'done', null);
    });

    it('the answer of its commit lost: the mark stays, nothing goes, and the next try goes on', async () => {
      const w = await byItself();
      closing.set(w.id, 'answer lost');
      try {
        expect((await go(w, {}, { maxRuns: 1 })).state).toBe('running');
      } finally {
        closing.delete(w.id);
      }
      expect(await mark(w)).not.toBeNull();
      expect(await hosted(w.id)).toBe('read_only');
      expect(await removalBegun(w.id, authDb('admin'))).toBe(true);
      expect((await rowCounts('tenant', w.id, ['file_objects'])).file_objects).toBe(1);
      expect(existsSync(join(stores.objectsDir, 't', w.id))).toBe(true);
      await go(w);
      await expectEnd(w, 'done', null);
    });

    it('lost at every try: failed with its mark and nothing removed', async () => {
      const w = await byItself();
      closing.set(w.id, 'answer lost');
      try {
        expect((await go(w)).state).toBe('failed');
      } finally {
        closing.delete(w.id);
      }
      expect(await mark(w)).not.toBeNull();
      expect(await removalBegun(w.id, authDb('admin'))).toBe(true);
      expect((await rowCounts('tenant', w.id, ['file_objects'])).file_objects).toBe(1);
      expect(existsSync(join(stores.objectsDir, 't', w.id))).toBe(true);
    });

    it('one that had counted its files, so began to remove them, asks no more and runs to its end', async () => {
      const w = await byItself();
      await go(w, stopAfterLine(), { maxRuns: 1 });
      await sql(
        `update platform.tenant_operations
            set cursor = cursor || '{"filesRemoved": 1}'::jsonb where id = $1::uuid`,
        [w.op.id],
      );
      // By the database's owner: an app role could not any more.
      await plantInvoice(w.id, 'posted');
      await go(w);
      await expectEnd(w, 'done', null);
    });

    it('a runner that slept past its lease does not close a tenant whose deletion failed since', async () => {
      const w = await byItself();
      await wroteBefore(w.id);
      let wake: () => void = () => {};
      const woken = new Promise<void>((resolve) => {
        wake = resolve;
      });
      let asleep: () => void = () => {};
      const sleeping = new Promise<void>((resolve) => {
        asleep = resolve;
      });
      const first = go(
        w,
        {
          afterLine: async () => {
            asleep();
            await woken;
          },
        },
        { maxRuns: 1 },
      );
      first.catch(() => {});
      try {
        await Promise.race([sleeping, first]);
        expect(await mark(w)).not.toBeNull();
        // Another runner after the lease: its closing fails until the deletion ends, without a mark.
        closing.set(w.id, 'count fails');
        expect((await go(w)).state).toBe('failed');
        await expectEnd(w, 'failed', 'Error');
      } finally {
        closing.delete(w.id);
        wake();
        await first;
      }
      await expectEnd(w, 'failed', 'Error');
      expect(await hosted(w.id)).toBe('active');
      expect(await removalBegun(w.id, authDb('admin'))).toBe(false);
      await postAsApp(w.id, async () => {});
      expect(await invoices(w.id)).toBe(1);
    }, 30_000);

    it("the deletion's own row held by somebody else: the closing lets the tenant go after its limit", async () => {
      const w = await byItself();
      await wroteBefore(w.id);
      await inTransaction(async (c, pid) => {
        let atLine: () => void = () => {};
        const reached = new Promise<void>((resolve) => {
          atLine = resolve;
        });
        const deletion = go(
          w,
          {
            afterLine: async () => {
              await c.query(
                'select 1 from platform.tenant_operations where id = $1::uuid for update',
                [w.op.id],
              );
              atLine();
            },
          },
          { maxRuns: 1 },
        );
        deletion.catch(() => {});
        await Promise.race([reached, deletion]);
        // The save inside the closing waits for the row; the tenant's lock is let go all the same.
        await waiterFor(pid);
        const began = performance.now();
        await wroteBefore(w.id);
        expect(performance.now() - began).toBeLessThan(6_000);
        await c.query('commit');
        expect((await deletion).state).toBe('running');
      });
      await expectUntouched(w);
      expect(await hosted(w.id)).toBe('active');
      await go(w);
      await expectEnd(w, 'done', null);
    }, 40_000);

    // Step S5a: it went on and removed such an invoice; now it takes the mark back and keeps it.
    it('a deletion of staff keeps it in a second writing, goes on, and closes the tenant', async () => {
      const w = await byStaff();
      let invoice = '';
      const marks: unknown[] = [];
      await go(w, {
        afterLine: async () => {
          marks.push(await mark(w));
          invoice ||= (await plantInvoice(w.id, 'posted')).invoice;
        },
        afterPhase: async (next) => {
          if (next === 'documents') marks.push(await mark(w), await hosted(w.id));
        },
      });
      await expectEnd(w, 'done', null);
      expect(await hosted(w.id)).toBe('read_only');
      expect(await documentsKept(w)).toEqual([]);
      expect(await documentsKept(w, '-pass2')).toEqual([invoice]);
      // The first writing, the line, back without mark and closing, the line again.
      expect(marks).toHaveLength(6);
      expect(marks[0]).toBeNull();
      expect(marks[2]).toEqual(expect.any(String));
      expect(marks[3]).toBeNull();
      expect(marks[4]).not.toBe('read_only');
      expect(marks[5]).toEqual(expect.any(String));
    });
  });

  it("the tenant's database is asked at every look, never inside a transaction of the platform", async () => {
    const w = await byItself();
    await toLine(w);
    opened.all = 0;
    opened.inside = 0;
    await go(w, stopAfterLine(), { maxRuns: 1 });
    expect(await mark(w)).not.toBeNull();
    expect(opened).toEqual({ transactions: 0, all: 1, inside: 0 });
    await go(w);
    await expectEnd(w, 'done', null);
  });

  // Step S5a (T15Dmerge8-M1): these two failed after five tries, and the account got a second notice.
  it.each(['down', 'no count'] as const)(
    'no answer when it is due (%s): the same deletion waits an hour, without an end, and goes on',
    async (how) => {
      const w = await byItself();
      const told = (await operationRow(w.op.id))?.notice_sent_at;
      deaf.set(w.id, how);
      try {
        // An hour apart by the database too: it judges when the deletion may look again.
        for (let tries = 0; tries < 7; tries += 1) {
          const now = at(tries * NOTICE_WAIT_MS);
          expect((await go(w, {}, { databaseNow: async () => now })).state).toBe('queued');
          expect(await operationRow(w.op.id)).toMatchObject({
            state: 'queued',
            error_code: null,
            not_before: new Date(now.getTime() + NOTICE_WAIT_MS),
          });
        }
        // Nothing new is made or told; after a day staff are.
        expect((await hourly(w)).detail).toMatchObject({ created: 0, noticesSent: 0 });
        const stuck = async (now: Date) =>
          (await DELETION_STUCK_RULE.evaluate({ now, tenantIds: [w.id] })).map((c) => c.subjectId);
        // Due since yesterday (told 8 days ago): named at that day and one more.
        expect(await stuck(at(-1))).toEqual([]);
        expect(await stuck(T0)).toEqual([w.id]);
      } finally {
        deaf.delete(w.id);
      }
      expect((await operationRow(w.op.id))?.notice_sent_at).toEqual(told);
      await expectUntouched(w);
      await go(w, {}, { databaseNow: async () => at(7 * NOTICE_WAIT_MS) });
      await expectEnd(w, 'done', null);
    },
  );

  it.each([
    ['documents', 'down'],
    ['objects', 'down'],
    ['objects', 'no count'],
  ] as const)(
    'no answer in phase %s (%s): nothing goes, it is tried again, and goes on once there is one',
    async (phase, how) => {
      const w = await byItself();
      await go(w, stopAt(phase), { maxRuns: 1 });
      deaf.set(w.id, how);
      try {
        expect((await go(w, {}, { maxRuns: 2 })).state).toBe('running');
      } finally {
        deaf.delete(w.id);
      }
      expect(await operationRow(w.op.id)).toMatchObject({
        state: 'running',
        error_code: 'posted_unreadable',
      });
      await expectUntouched(w);
      await go(w);
      await expectEnd(w, 'done', null);
    },
  );

  it('another failure when it is due is no wait: it is tried again, and noted', async () => {
    const w = await byItself();
    unread.tenantId = w.id;
    try {
      expect((await go(w, {}, { maxRuns: 2 })).state).toBe('running');
    } finally {
      unread.tenantId = '';
    }
    expect(await operationRow(w.op.id)).toMatchObject({
      error_code: 'Error',
      not_before: at(-DAY),
    });
    await go(w);
    await expectEnd(w, 'done', null);
  });

  it('never an answer at the line: it ends failed, with its code and nothing removed, and is made anew a day later', async () => {
    const w = await byItself();
    await toLine(w);
    deaf.set(w.id, 'down');
    try {
      await go(w);
      await expectEnd(w, 'failed', 'posted_unreadable');
    } finally {
      deaf.delete(w.id);
    }
    const [ended] = await sql<{ finished_at: Date }>(
      'select finished_at from platform.tenant_operations where id = $1::uuid',
      [w.op.id],
    );
    const later = new Date((ended?.finished_at.getTime() ?? 0) + DAY + 1);
    expect((await hourly(w, T0)).detail).toMatchObject({ created: 0 });
    expect((await hourly(w, later)).detail).toMatchObject({ created: 1, noticesSent: 1 });
  });
});

describe('the first look, in check', () => {
  it('a running deletion with the mark is put back to wait with the key on, then replaced', async () => {
    const w = await byItself();
    // Marked while it was queued, claimed since.
    await sql(
      `update platform.tenant_operations
          set state = 'running', progress = '{"paused":"switched_off"}' where id = $1::uuid`,
      [w.op.id],
    );
    expect((await go(w)).state).toBe('queued');
    const row = await operationRow(w.op.id);
    expect(row).toMatchObject({ not_before: at(-DAY), progress: { paused: 'switched_off' } });
    await expectUntouched(w);
    // It stays there, and the hourly part replaces it.
    expect((await go(w)).state).toBe('queued');
    const report = await createAutoDeletions()({
      now: T0,
      left: () => 60_000,
      cursorPrefix: PREFIX,
      tenantIds: [w.id],
      databaseNow: async () => T0,
    });
    expect(report.detail).toMatchObject({ replaced: 1, created: 1, noticesSent: 1 });
    await expectEnd(w, 'cancelled', 'switched_off');
  });

  it('the key off, not marked yet: marked and put back to wait, and Stripe is not asked', async () => {
    const w = await byItself();
    await setAutoDelete(w.id, false);
    // A subscription and no key for Stripe: asking it would end or throw.
    await sql(
      `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status)
       values ($1, 'standard', $2::uuid, $3, 'active')`,
      [newId(), w.id, unique('sub_')],
    );
    await sql(`update platform.tenant_operations set state = 'running' where id = $1::uuid`, [
      w.op.id,
    ]);
    const { state } = await go(w, { cancelSubscriptions: true });
    await sql('delete from auth.subscription where reference_id = $1::uuid', [w.id]);
    expect(state).toBe('queued');
    expect(await operationRow(w.op.id)).toMatchObject({
      error_code: null,
      not_before: at(-DAY),
      progress: { phase: 'check', paused: 'switched_off' },
    });
    await expectUntouched(w);
  });

  it('judges the day and the notice by the database, 8 days behind this process', async () => {
    const w = await byItself();
    await askedFor(w, at(-365 * DAY));
    await sql(
      `update platform.tenant_operations set notice_sent_at = $2::timestamptz where id = $1::uuid`,
      [w.op.id, iso(0)],
    );
    expect((await go(w, {}, { base: at(8 * DAY) })).state).toBe('queued');
    expect(await operationRow(w.op.id)).toMatchObject({
      not_before: at(7 * DAY),
      cursor: { phase: 'check' },
    });
    // Kept with the wait: it goes behind the others in the order of the claims.
    const [row] = await sql<{ kept: boolean }>(
      'select checkpoint_at is not null as kept from platform.tenant_operations where id = $1::uuid',
      [w.op.id],
    );
    expect(row?.kept).toBe(true);
  });

  it('staff take over one that waited under an earlier closing: their request deletes', async () => {
    const w = await byItself();
    const endExport = await runningExport(w.id);
    expect((await go(w)).state).toBe('queued');
    expect((await operationRow(w.op.id))?.cursor.closing).toEqual({ at: iso(-40 * DAY), by: null });
    await endExport();
    await setStatus(w.id, 'active');
    await setStatus(w.id, 'closed');
    const res = await app.call(
      'tenants.delete',
      { tenantId: w.id, confirmSubdomain: w.subdomain },
      owner.cookie,
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ operationId: w.op.id });
    if (!(res.data as { deleted: boolean }).deleted) await go({ ...w, automatic: false });
    await expectEnd(w, 'done', null);
  });

  it('a deletion of staff that waited for an export while the tenant was reopened and closed again: not_closed', async () => {
    const w = await byStaff();
    const endExport = await runningExport(w.id);
    expect((await go(w)).state).toBe('queued');
    await setStatus(w.id, 'active');
    await closeAt(w.id, new Date(Date.now() + 1_000));
    await endExport();
    await go(w);
    await expectEnd(w, 'cancelled', 'not_closed');
  });

  it('a closing dated while the deletion waited is no new closing; the certificate has the date', async () => {
    const w = await byStaff();
    await askedFor(w, null);
    const endExport = await runningExport(w.id);
    expect((await go(w)).state).toBe('queued');
    const dated = new Date();
    await closeAt(w.id, dated);
    await endExport();
    await go(w);
    await expectEnd(w, 'done', null);
    const [cert] = await sql<{ closed_at: Date }>(
      'select closed_at from platform.deletion_certificates where tenant_id = $1::uuid',
      [w.id],
    );
    expect(cert?.closed_at).toEqual(dated);
  });

  it('lifecycle.setRetention moves a paused one, which stays paused, or ends it extended', async () => {
    // On the real time: the procedure reads the clock of the database.
    const ago = (days: number) => new Date(Date.now() - days * DAY);
    const w = await byItself();
    await closeAt(w.id, ago(40));
    await sql(
      `update platform.tenant_operations
          set created_at = $2::timestamptz, notice_sent_at = $3::timestamptz,
              progress = '{"paused":"switched_off"}'
        where id = $1::uuid`,
      [w.op.id, ago(10).toISOString(), ago(8).toISOString()],
    );
    const keep = async (closedKeepDays: number) => {
      const res = await app.call(
        'lifecycle.setRetention',
        { tenantId: w.id, closedKeepDays, reason: 'asked by the tenant' },
        owner.cookie,
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return operationRow(w.op.id);
    };
    const closing = Date.parse((await closedAtOf(w.id)) as string);
    expect(await keep(45)).toMatchObject({
      state: 'queued',
      not_before: new Date(closing + 45 * DAY),
      progress: { paused: 'switched_off' },
    });
    expect(await keep(60)).toMatchObject({ state: 'cancelled', error_code: 'extended' });
  });

  it('a paused one that staff cancel is held until the tenant is closed again', async () => {
    const w = await byItself();
    await setAutoDelete(w.id, false);
    const hourly = () =>
      createAutoDeletions()({
        now: T0,
        left: () => 60_000,
        cursorPrefix: PREFIX,
        tenantIds: [w.id],
        databaseNow: async () => T0,
      });
    expect((await hourly()).detail).toMatchObject({ paused: 1 });
    const res = await app.call(
      'lifecycle.cancel',
      { operationId: w.op.id, reason: 'asked by the tenant' },
      owner.cookie,
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    await expectEnd(w, 'cancelled', 'staff');
    await setAutoDelete(w.id);
    expect((await hourly()).detail).toMatchObject({ created: 0 });
  });
});

describe('between the two looks', () => {
  const changes: [string, (w: World) => Promise<unknown>, string, string][] = [
    ['the key off', (w) => setAutoDelete(w.id, false), 'cancelled', 'switched_off'],
    ['the key off and on', (w) => switchedOffAt(w.id, at(-HOUR)), 'cancelled', 'switched_off'],
    ['kept 60 days', (w) => keepDays(w.id, 60), 'cancelled', 'extended'],
    ['kept 45 days', (w) => keepDays(w.id, 45), 'cancelled', 'extended'],
    ['an invoice posted', (w) => plantInvoice(w.id, 'posted'), 'cancelled', 'posted_documents'],
    ['a restore open', (w) => openRestore(w.id), 'failed', 'restore_open'],
  ];
  it.each(
    changes.flatMap(([what, plant, state, code]) =>
      (['retain', 'documents', 'objects'] as const).map(
        (phase) => [what, phase, plant, state, code] as const,
      ),
    ),
  )('%s before phase %s stops an automatic deletion', async (_what, phase, plant, state, code) => {
    const w = await byItself();
    await plantAudit(w.id, [{ table: 'audit_log_v2', id: newId(), at: '2025-03-05T10:00:00Z' }]);
    await go(
      w,
      stopAt(phase, () => plant(w)),
    );
    await expectEnd(w, state, code);
    // `retain` and `documents` look before they write: no file for a deletion that ends.
    const kinds = new Set((await registered(w.id)).map((f) => f.kind));
    expect([...kinds]).toEqual(phase === 'retain' ? [] : ['audit']);
  });

  it('a notice that is not 7 days old by the database stops it at the line', async () => {
    const w = await byItself();
    await toLine(w);
    await sql(
      `update platform.tenant_operations set notice_sent_at = $2::timestamptz where id = $1::uuid`,
      [w.op.id, iso(0)],
    );
    await go(w, {}, { base: at(8 * DAY) });
    await expectEnd(w, 'cancelled', 'not_due');
  });
});

describe('past the line', () => {
  const everything = async (w: World) => {
    await setAutoDelete(w.id, false);
    await keepDays(w.id, 60);
    await openRestore(w.id);
    await setStatus(w.id, 'active');
  };
  it.each([
    ['right after the mark', (then: () => Promise<unknown>) => stopAfterLine(then)],
    ['before purge', (then: () => Promise<unknown>) => stopAt('purge', then)],
    ['before the platform rows', (then: () => Promise<unknown>) => stopAt('platform', then)],
  ])('%s nothing stops it: reopened, key off, kept longer, a restore open', async (_what, stop) => {
    const w = await byItself();
    await go(
      w,
      stop(() => everything(w)),
    );
    await expectEnd(w, 'done', null);
  });

  it('keeps its mark through every later save', async () => {
    const w = await byStaff();
    const marks: unknown[] = [];
    await go(w, {
      afterLine: async () => void marks.push(await mark(w)),
      afterPhase: async (next) => {
        if (next === 'purge' || next === 'platform') marks.push(await mark(w));
      },
    });
    expect(marks[0]).toEqual(expect.any(String));
    expect(marks).toEqual([marks[0], marks[0], marks[0]]);
    await expectEnd(w, 'done', null);
  });

  it('the answer of its commit lost: the next claim goes on, and nothing is done twice', async () => {
    const w = await byStaff();
    await plantAudit(w.id, [{ table: 'audit_log_v2', id: newId(), at: '2025-03-05T10:00:00Z' }]);
    const line = vi.fn();
    const options: DeleteRunnerOptions = {
      afterLine: line,
      afterPhase: async (next) => {
        if (next === 'objects') answer.lost = true;
      },
    };
    await go(w, options, { maxRuns: 1 });
    expect(answer.lost).toBe(false);
    // Marked, and not a file removed: the holder did not learn that it may.
    expect(await mark(w)).toEqual(expect.any(String));
    expect((await operationRow(w.op.id))?.state).toBe('running');
    expect(existsSync(join(stores.objectsDir, 't', w.id))).toBe(true);
    const kept = await registered(w.id);
    // It is past the line all the same.
    await setStatus(w.id, 'active');
    await go(w, options);
    await expectEnd(w, 'done', null);
    expect(line).not.toHaveBeenCalled();
    const certificates = await sql<{ files_removed: string; retained: { key: string }[] }>(
      'select files_removed, retained from platform.deletion_certificates where tenant_id = $1::uuid',
      [w.id],
    );
    expect(certificates).toHaveLength(1);
    expect(Number(certificates[0]?.files_removed)).toBe(1);
    const keys = certificates[0]?.retained.map((r) => r.key) ?? [];
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(expect.arrayContaining(kept.map((r) => r.object_key)));
  });

  it('one that failed there keeps removalBegun; the next asks in full', async () => {
    const w = await byStaff();
    const begun = () => removalBegun(w.id, authDb('admin'));
    expect(await begun()).toBe(false);
    await go(w, stopAfterLine(), { maxRuns: 1 });
    expect(await mark(w)).not.toBeNull();
    // Staff read it in the progress, too.
    expect((await operationRow(w.op.id))?.progress.removalStartedAt).toBe(await mark(w));
    expect(await begun()).toBe(true);
    await sql(
      `update platform.tenant_operations
          set state = 'failed', error_code = 'other', lease_until = null where id = $1::uuid`,
      [w.op.id],
    );
    expect(await begun()).toBe(true);
    const run = await openRestore(w.id);
    const next = async () => ({
      ...w,
      op: await createOperation(w.id, 'delete', { requestedBy: owner.staffId }),
    });
    const refused = await next();
    await go(refused);
    await expectEnd(refused, 'failed', 'restore_open');
    expect(await begun()).toBe(true);
    await endRestore(run);
    const last = await next();
    await go(last);
    await expectEnd(last, 'done', null);
  });

  // `cursor.closing` and the mark are missing: written by the release before them.
  const old = [
    ['retain', {}, 'cancelled'],
    ['objects', {}, 'cancelled'],
    ['objects', { filesRemoved: 0 }, 'done'],
    ['purge', {}, 'done'],
    ['platform', {}, 'done'],
  ] as const;
  it.each(
    old.flatMap(([phase, more, state]) =>
      (['reopened', 'closed again'] as const).map((how) => [phase, more, how, state] as const),
    ),
  )('one that ran at the release, in %s %j, %s: %s', async (phase, more, how, state) => {
    const w = await byStaff();
    const cursor = {
      phase,
      tenant: {
        name: 'Old',
        subdomain: w.subdomain,
        databaseId: (
          await sql<{ id: string }>(
            'select database_id as id from platform.tenants where id = $1::uuid',
            [w.id],
          )
        )[0]?.id,
        closedAt: await closedAtOf(w.id),
      },
      retainBefore: new Date(Date.now() - 60_000).toISOString(),
      keepYears: 7,
      retain: { source: 0, after: null, file: null },
      retained: [],
      filesRemoved: null,
      purge: {
        tables: ['file_objects', 'audit_log', 'audit_log_v2'],
        index: 0,
        tail: { source: 0, after: null, file: null },
        tailDone: false,
      },
      rows: {},
      ...more,
    };
    await sql(
      `update platform.tenant_operations set state = 'running', cursor = $2::text::jsonb
        where id = $1::uuid`,
      [w.op.id, JSON.stringify(cursor)],
    );
    if (how === 'reopened') await setStatus(w.id, 'active');
    else await closeAt(w.id, new Date(Date.now() + 1_000));
    expect(await removalBegun(w.id, authDb('admin'))).toBe(state === 'done');
    await go(w);
    if (state === 'cancelled') await expectEnd(w, 'cancelled', 'not_closed');
    else {
      expect(await operationRow(w.op.id)).toMatchObject({ state: 'done' });
      expect(await platformCount('platform.tenants where id = $1::uuid', w.id)).toBe(0);
    }
  });

  it('removalBegun: each sign of it, of its own not cancelled deletions only', async () => {
    const plant = async (kind: string, state: string, cursor: object | null) => {
      const id = newId();
      made.push(id);
      await sql(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, not_before, cursor)
         values ($1, $2, $3, $4, now() + interval '900 days', $5::text::jsonb)`,
        [newId(), id, kind, state, cursor === null ? null : JSON.stringify(cursor)],
      );
      return removalBegun(id, authDb('admin'));
    };
    const none = { phase: 'objects', removalStartedAt: null, filesRemoved: null };
    const marked = { ...none, removalStartedAt: T0.toISOString() };
    expect(await plant('delete', 'failed', marked)).toBe(true);
    expect(await plant('delete', 'failed', { ...none, phase: 'purge' })).toBe(true);
    expect(await plant('delete', 'failed', { ...none, phase: 'platform' })).toBe(true);
    expect(await plant('delete', 'failed', { ...none, filesRemoved: 0 })).toBe(true);
    expect(await plant('delete', 'running', marked)).toBe(true);
    expect(await plant('delete', 'failed', none)).toBe(false);
    expect(await plant('delete', 'failed', {})).toBe(false);
    expect(await plant('delete', 'cancelled', marked)).toBe(false);
    expect(await plant('export', 'failed', marked)).toBe(false);
    expect(await removalBegun(newId(), authDb('admin'))).toBe(false);
  });
});

// A deletion that has begun waits `queued` while its tenant moves between databases (TS6DS06c), the
// state in which the hourly part looks for deletions to hold or to withdraw.
describe('an automatic deletion that waits for a move of its tenant', () => {
  const hourly = (w: World) =>
    createAutoDeletions()({
      now: T0,
      left: () => 60_000,
      cursorPrefix: PREFIX,
      tenantIds: [w.id],
      databaseNow: async () => T0,
    });

  /** The operations of the tenant whose cleanup the next tick runs. */
  async function cleanedByTick(w: World): Promise<string[]> {
    const cleaned: string[] = [];
    const runner = { ...runnerOf(), cleanup: async (op: Operation) => void cleaned.push(op.id) };
    await runLifecycleTick({
      budgetMs: 60_000,
      now: at(HOUR),
      clock: () => 0,
      seams: {
        tenantIds: [w.id],
        runners: { delete: runner },
        cursorPrefix: PREFIX,
        perTick: [],
        hourly: {},
      },
    });
    return cleaned;
  }

  /**
   * Runs `w` until `phase` comes next, where a move of the tenant opens; answers how to end it.
   * `goesOn`: the same slice goes on into `phase`, so nothing but the line itself sees the move.
   */
  async function waitingBefore(
    w: World,
    phase: DeletePhase,
    goesOn = false,
  ): Promise<() => Promise<unknown>> {
    const id = newId();
    const database = `ln${id.replaceAll('-', '').slice(-16)}`;
    const open = async () => {
      await sql(
        `insert into platform.databases (id, region, state, accepts_new)
         values ($1, 'eu', 'retired', false)`,
        [database],
      );
      await sql(
        `insert into platform.tenant_moves
           (id, tenant_id, from_database_id, to_database_id, state, window_at, reason)
         values ($1::uuid, $2::uuid, 'main', $3, 'copying', now(), 'line test')`,
        [id, w.id, database],
      );
    };
    if (goesOn) {
      const options: DeleteRunnerOptions = {
        async afterPhase(next) {
          if (next === phase) await open();
        },
      };
      expect((await go(w, options, { maxRuns: 1 })).state).toBe('queued');
    } else {
      await go(w, stopAt(phase, open), { maxRuns: 1 });
      expect((await go(w)).state).toBe('queued');
    }
    expect(await operationRow(w.op.id)).toMatchObject({
      cursor: { phase },
      progress: { waiting: 'move_open' },
    });
    return async () => {
      await sql('delete from platform.tenant_moves where id = $1::uuid', [id]);
      await sql('delete from platform.databases where id = $1', [database]);
    };
  }

  // No move is made for a closed tenant, but the line does not count on it: past it the tenant's
  // database is shut for good, and a move that is given up would open it again.
  it.each(['staff', 'automatic'] as const)(
    'one of %s does not come to the line while a move is open',
    async (who) => {
      const w = await worlds[who]();
      const endMove = await waitingBefore(w, 'objects', true);
      await expectUntouched(w);
      expect(await removalBegun(w.id, authDb('admin'))).toBe(false);
      await endMove();
      // The wait of an hour is over by the database's clock too.
      const later = at((runs + 2) * HOUR);
      expect((await go(w, {}, { databaseNow: async () => later })).state).toBe('done');
      await expectEnd(w, 'done', null);
    },
  );

  // The tick ends a wait by the clock of its process; the looks judge `not_before` by the database's.
  it('whose wait is over by this clock and not yet by the database: it waits on, and is not ended not_due', async () => {
    const w = await byItself();
    const endMove = await waitingBefore(w, 'retain');
    await endMove();
    const due = new Date((await readOperationRow(w.op.id))?.not_before ?? '');
    expect(due.getTime()).toBeGreaterThan(T0.getTime());
    const behind = new Date(due.getTime() - 1_000);
    expect((await go(w, {}, { databaseNow: async () => behind })).state).toBe('queued');
    expect(await operationRow(w.op.id)).toMatchObject({
      error_code: null,
      cursor: { phase: 'retain' },
      progress: { waiting: 'move_open' },
    });
    expect(new Date((await readOperationRow(w.op.id))?.not_before ?? '')).toEqual(due);
    await expectUntouched(w);
    expect((await go(w, {}, { databaseNow: async () => due })).state).toBe('done');
    await expectEnd(w, 'done', null);
  });

  it('past the line it runs to its end, though its key was switched off meanwhile', async () => {
    const w = await byItself();
    const endMove = await waitingBefore(w, 'purge');
    expect(await mark(w)).not.toBeNull();
    await setAutoDelete(w.id, false);
    expect((await hourly(w)).detail).not.toHaveProperty('paused', 1);
    expect((await operationRow(w.op.id))?.progress).not.toHaveProperty('paused');
    await endMove();
    expect((await go(w)).state).toBe('done');
    await expectEnd(w, 'done', null);
  });

  // Nothing is removed before the line, whatever the deletion waits for (TS6DS11b).
  it.each([
    ['retain', false],
    ['documents', false],
    ['objects', true],
  ] as const)(
    'before the line, in %s, staff open the tenant and end the deletion, and the tick cleans up',
    async (phase, goesOn) => {
      const w = await byStaff();
      const endMove = await waitingBefore(w, phase, goesOn);
      const opened = await app.call('audit.list', { tenantId: w.id }, owner.cookie);
      expect(opened.status, JSON.stringify(opened.data)).toBe(200);
      const input = { operationId: w.op.id, reason: 'the tenant comes back' };
      const res = await app.call('lifecycle.cancel', input, owner.cookie);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      await expectEnd(w, 'cancelled', 'staff');
      expect((await readOperationRow(w.op.id))?.lease_until).not.toBeNull();
      expect(await cleanedByTick(w)).toEqual([w.op.id]);
      await endMove();
    },
  );

  it('past it nobody ends it, and the tenant stays shut', async () => {
    const w = await byStaff();
    const endMove = await waitingBefore(w, 'purge');
    const opened = await app.call('audit.list', { tenantId: w.id }, owner.cookie);
    expect(opened.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'deletion_running' } });
    const input = { operationId: w.op.id, reason: 'the tenant comes back' };
    const res = await app.call('lifecycle.cancel', input, owner.cookie);
    expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'not_cancellable' } });
    await endMove();
    expect((await go(w)).state).toBe('done');
    await expectEnd(w, 'done', null);
  });

  it('a row that staff leave in its log before the line is in a file that is kept', async () => {
    const w = await byStaff();
    const endMove = await waitingBefore(w, 'documents');
    const opened = await app.call('audit.list', { tenantId: w.id }, owner.cookie);
    expect(opened.status, JSON.stringify(opened.data)).toBe(200);
    await endMove();
    expect((await go(w)).state).toBe('done');
    await expectEnd(w, 'done', null);
    const actions: unknown[] = [];
    for (const f of await registered(w.id)) {
      if (f.kind !== 'audit') continue;
      actions.push(...(await retainedLines(f.object_key)).map((line) => line.action));
    }
    expect(actions.filter((action) => action === 'staff_access.audit_read')).toHaveLength(1);
  });

  it.each([
    ['retain', 'cancelled', 'extended'],
    ['purge', 'queued', null],
  ] as const)('a longer retention for one that waits in %s: %s', async (phase, state, code) => {
    const w = await byItself();
    const endMove = await waitingBefore(w, phase);
    const input = { tenantId: w.id, closedKeepDays: 3_650, reason: 'asked by the tenant' };
    const res = await app.call('lifecycle.setRetention', input, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await operationRow(w.op.id)).toMatchObject({ state, error_code: code });
    if (code !== null) expect(await cleanedByTick(w)).toEqual([w.op.id]);
    await endMove();
  });

  it('that ends for a posted document has not asked the move to end', async () => {
    const w = await byItself();
    await plantInvoice(w.id, 'posted');
    const id = newId();
    const database = `ln${id.replaceAll('-', '').slice(-16)}`;
    await sql(
      `insert into platform.databases (id, region, state, accepts_new)
       values ($1, 'eu', 'retired', false)`,
      [database],
    );
    await sql(
      `insert into platform.tenant_moves
         (id, tenant_id, from_database_id, to_database_id, state, window_at, reason)
       values ($1::uuid, $2::uuid, 'main', $3, 'scheduled', now(), 'line test')`,
      [id, w.id, database],
    );
    expect((await go(w)).state).toBe('cancelled');
    await expectEnd(w, 'cancelled', 'posted_documents');
    expect(
      await sql('select state, cursor from platform.tenant_moves where id = $1::uuid', [id]),
    ).toEqual([{ state: 'scheduled', cursor: {} }]);
    await sql('delete from platform.tenant_moves where id = $1::uuid', [id]);
    await sql('delete from platform.databases where id = $1', [database]);
  });

  it('before the line its own look ends it when its key was switched off', async () => {
    const w = await byItself();
    const endMove = await waitingBefore(w, 'retain');
    await setAutoDelete(w.id, false);
    await hourly(w);
    expect((await operationRow(w.op.id))?.state).toBe('queued');
    await endMove();
    // The wait of an hour is over by the database's clock too.
    const later = at((runs + 2) * HOUR);
    await go(w, {}, { databaseNow: async () => later });
    await expectEnd(w, 'cancelled', 'switched_off');
  });

  it('of a reopened tenant is withdrawn at once and owes its cleanup, which the tick runs', async () => {
    const w = await byItself();
    const endMove = await waitingBefore(w, 'retain');
    await setStatus(w.id, 'active');
    expect((await hourly(w)).detail).toMatchObject({ cancelled: 1 });
    expect((await readOperationRow(w.op.id))?.lease_until).not.toBeNull();
    await expectEnd(w, 'cancelled', 'not_closed');
    const cleaned: string[] = [];
    const runner = { ...runnerOf(), cleanup: async (op: Operation) => void cleaned.push(op.id) };
    await runLifecycleTick({
      budgetMs: 60_000,
      now: at(HOUR),
      clock: () => 0,
      seams: {
        tenantIds: [w.id],
        runners: { delete: runner },
        cursorPrefix: PREFIX,
        perTick: [],
        hourly: {},
      },
    });
    expect(cleaned).toEqual([w.op.id]);
    expect((await readOperationRow(w.op.id))?.lease_until).toBeNull();
    await endMove();
  });
});

// One that waits for refunds stands past its `check` without having begun (TWS9-F1), so the switch
// of its tenant still marks it; the new deletion that takes its place leaves it its cleanup.
describe('a paused automatic deletion past its check', () => {
  it('is replaced with a lease, so that the tick runs its cleanup', async () => {
    const w = await byItself();
    await go(w, stopAt('retain'), { maxRuns: 1 });
    expect((await operationRow(w.op.id))?.cursor.phase).toBe('retain');
    // It waits there for a refund, and was marked while its key was off; the key is on again.
    await sql(
      `update platform.tenant_operations
          set state = 'queued', lease_until = null, progress = '{"paused":"switched_off"}',
              cursor = cursor || $2::text::jsonb
        where id = $1::uuid`,
      [
        w.op.id,
        JSON.stringify({ waiting: { for: 'refunds', refunds: 1, since: at(-DAY).toISOString() } }),
      ],
    );
    const report = await createAutoDeletions()({
      now: T0,
      left: () => 60_000,
      cursorPrefix: PREFIX,
      tenantIds: [w.id],
      databaseNow: async () => T0,
    });
    expect(report.detail).toMatchObject({ replaced: 1, created: 1 });
    await expectEnd(w, 'cancelled', 'switched_off');
    expect((await readOperationRow(w.op.id))?.lease_until).not.toBeNull();
    const cleaned: string[] = [];
    const runner = { ...runnerOf(), cleanup: async (op: Operation) => void cleaned.push(op.id) };
    await runLifecycleTick({
      budgetMs: 60_000,
      now: at(HOUR),
      clock: () => 0,
      seams: {
        tenantIds: [w.id],
        runners: { delete: runner },
        cursorPrefix: PREFIX,
        perTick: [],
        hourly: {},
      },
    });
    expect(cleaned).toEqual([w.op.id]);
    expect((await readOperationRow(w.op.id))?.lease_until).toBeNull();
  });
});
