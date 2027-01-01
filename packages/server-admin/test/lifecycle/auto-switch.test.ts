// The switch of the automatic deletion (feature key `lifecycle.auto_delete`), its clock and who can
// be told (autobuild/reports/chain-f-lifecycle-1.md, step S1). Tenants are closed relative to a base
// time T0 more than a year ahead, so a part another file runs on the real time never finds them
// due; the database's time is the seam `databaseNow`. The cases of a wrong clock leave the seam out
// where the real clock of the database must decide.
import { type AuthDb, authDb, pausedDeletionSql } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { readFakeInboxSince, sendEmail } from '@erp/server/adapters';
import { plausibleAddress } from '@erp/server/emails';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { usableAddressSql } from '../../src/auth/tenant-data.ts';
import { createAutoDeletions } from '../../src/lifecycle/auto.ts';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import { sendDeletionNotices } from '../../src/lifecycle/notice.ts';
import {
  cancelOperation,
  createOperation,
  type LifecycleRunner,
  lifecycleOperationGuard,
} from '../../src/lifecycle/operations.ts';
import { runLifecycleTick, runOperationInline } from '../../src/lifecycle/tick.ts';
import { tableRolePermissions } from '../../src/staff-roles.ts';
import { adminTestApp } from '../../src/testing.ts';
import {
  giveBillingUser,
  plantInvoice,
  setAutoDelete,
  stubStores,
  unique,
  useFakeInbox,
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

// What the part hands to the error reports: the real throttle would keep the second of a kind back.
const reports = vi.hoisted(() => ({ sent: [] as Error[] }));
vi.mock('@erp/jobs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erp/jobs')>()),
  throttledReport: (_report: unknown, _key: string, error: Error) => void reports.sent.push(error),
}));

// The tenants whose own database gives no answer to a read.
const deaf = vi.hoisted(() => new Set<string>());
// Those whose database never answers, or cannot be reached.
const silent = vi.hoisted(() => new Map<string, 'hangs' | 'refuses'>());
// What happens once while a tenant's database is asked; and the tenants asked, in order.
const during = vi.hoisted(() => new Map<string, () => Promise<void>>());
const asked = vi.hoisted(() => [] as string[]);
// Those for whom a count of rows takes longer than the hourly part waits.
const slowToCount = vi.hoisted(() => new Set<string>());
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      const db = real.getTenantDb(...args);
      const [id] = args;
      const read = async (...how: Parameters<typeof db.read>) => {
        asked.push(id);
        const first = during.get(id);
        during.delete(id);
        await first?.();
        if (deaf.has(id)) throw new Error('the database of the tenant is away');
        if (silent.get(id) === 'hangs') return new Promise<never>(() => {});
        if (silent.get(id) === 'refuses') {
          throw Object.assign(new Error('connect ECONNREFUSED'), {
            code: 'ECONNREFUSED',
            syscall: 'connect',
          });
        }
        if (!slowToCount.has(id)) return db.read(...how);
        return db.read((tx) => {
          const query = async (text: string, params?: readonly unknown[]) => {
            if (/count\(/.test(text)) await new Promise((r) => setTimeout(r, 6_000));
            return tx.query(text, params);
          };
          return how[0]({ ...tx, query: query as typeof tx.query });
        });
      };
      return { ...db, read } as typeof db;
    },
  };
});

useFakeInbox();

const DAY = 86_400_000;
const HOUR = 3_600_000;
const MINUTE = 60_000;
const T0 = new Date(Math.floor((Date.now() + 400 * DAY) / DAY) * DAY + 10 * HOUR);
const at = (ms: number): Date => new Date(T0.getTime() + ms);
const KEY = 'lifecycle.auto_delete';
const PREFIX = unique('t11f_switch');
/** A second database of the registry, without a credential: nothing ever connects to it. */
const AWAY = unique('t11faway');
const tenants: string[] = [];
const fillers: string[] = [];

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));

afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await sql('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [
    [...tenants, ...fillers],
  ]);
  await sql('delete from platform.tenant_overrides where tenant_id = any($1::uuid[])', [fillers]);
  await sql('delete from platform.tenant_billing where tenant_id = any($1::uuid[])', [fillers]);
  await sql('delete from platform.tenants where id = any($1::uuid[])', [fillers]);
  await sql('delete from platform.job_cursors where name like $1', [`${PREFIX}.%`]);
  // The tenants of this file that stand on the database of its own go to `main` before it goes.
  await sql(`update platform.tenants set database_id = 'main' where database_id = $1`, [AWAY]);
  await sql('delete from platform.databases where id = $1', [AWAY]);
});

/** Puts tenants on another database of the registry; AWAY is made when it is first used. */
async function move(ids: string[], databaseId: string): Promise<void> {
  if (databaseId === AWAY) {
    await sql(
      `insert into platform.databases (id, region, kind, host, state, accepts_new)
       values ($1, 'eu', 'shared', 'local', 'active', false) on conflict (id) do nothing`,
      [AWAY],
    );
  }
  await sql('update platform.tenants set database_id = $2 where id = any($1::uuid[])', [
    ids,
    databaseId,
  ]);
}

/** A tenant closed at `closedAt`, with the key on and a person to tell unless `opts` says so. */
async function closed(
  closedAt: Date | null,
  opts: { key?: boolean | null; billing?: boolean; planKey?: string } = {},
): Promise<{ id: string; email: string }> {
  const made = await createTestTenant({
    status: 'closed',
    ...(opts.planKey ? { planKey: opts.planKey } : {}),
  });
  tenants.push(made.tenantId);
  await sql('update platform.tenants set closed_at = $2::timestamptz where id = $1::uuid', [
    made.tenantId,
    closedAt?.toISOString() ?? null,
  ]);
  if (opts.key !== null) await setAutoDelete(made.tenantId, opts.key ?? true);
  const email = opts.billing === false ? '' : await giveBillingUser(made.tenantId);
  return { id: made.tenantId, email };
}

type Op = {
  id: string;
  state: string;
  error_code: string | null;
  not_before: string;
  notice_sent_at: string | null;
  attempts: number;
  progress: Record<string, unknown>;
};
const iso = (column: string) =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ${column}`;
const ops = (tenantId: string) =>
  sql<Op>(
    `select id::text as id, state, error_code, ${iso('not_before')}, ${iso('notice_sent_at')},
            attempts, progress
       from platform.tenant_operations where tenant_id = $1::uuid and kind = 'delete'
      order by created_at, id`,
    [tenantId],
  );
const only = async (tenantId: string): Promise<Op> => {
  const all = await ops(tenantId);
  expect(all).toHaveLength(1);
  return all[0] as Op;
};
const exists = async (id: string): Promise<boolean> =>
  (await sql('select 1 as one from platform.tenants where id = $1::uuid', [id])).length === 1;
const mails = async (email: string, since: number) => await readFakeInboxSince(email, since);

/** One run of the hourly part at `now`; the database's time is the same unless given. */
const run = (now: Date, ids: string[], dbNow: Date | 'real' = now, send?: typeof sendEmail) =>
  createAutoDeletions(send ? { send } : {})({
    now,
    left: () => 60_000,
    cursorPrefix: PREFIX,
    tenantIds: ids,
    ...(dbNow === 'real' ? {} : { databaseNow: async () => dbNow }),
  });

/** A runner that notes what it was given and ends at once. */
function noting() {
  const ran: string[] = [];
  const runner: LifecycleRunner = {
    run: async (op) => {
      ran.push(op.id);
      return { done: {} };
    },
    cleanup: async () => {},
  };
  return { ran, runner };
}
const inline = (id: string, tenantId: string, now: Date, runner: LifecycleRunner) =>
  runOperationInline(id, 60_000, {
    now,
    clock: () => 0,
    seams: { tenantIds: [tenantId], runners: { delete: runner }, databaseNow: async () => now },
  });

describe('the key lifecycle.auto_delete', () => {
  it('off: no deletion is made and nobody is mailed; a tenant beside it with the key on is', async () => {
    const off = await closed(at(-100 * DAY), { key: null });
    const on = await closed(at(-100 * DAY));
    const since = Date.now();
    const report = await run(T0, [off.id, on.id]);
    expect(report.detail).toMatchObject({ created: 1, noticesSent: 1 });
    expect(await ops(off.id)).toEqual([]);
    expect(await mails(off.email, since)).toEqual([]);
    expect(await ops(on.id)).toHaveLength(1);
  });

  it('counts only as an override of the tenant itself: a plan that holds it deletes nobody', async () => {
    const plan = unique('t11fswitch');
    await sql('insert into platform.plans (key, name) values ($1, $1)', [plan]);
    await sql(
      `insert into platform.features (key) values ('lifecycle.auto_delete') on conflict do nothing`,
    );
    await sql(
      `insert into platform.plan_features (plan_key, feature_key) values ($1, 'lifecycle.auto_delete')`,
      [plan],
    );
    const held = await closed(at(-100 * DAY), { key: null, planKey: plan });
    const refused = await closed(at(-100 * DAY), { key: false, planKey: plan });
    const own = await closed(at(-100 * DAY), { key: true, planKey: plan });
    // One of a tenant that has the key by its plan only does not start either.
    const waiting = await closed(at(-100 * DAY), { key: true, planKey: plan });
    await run(T0, [held.id, refused.id, own.id, waiting.id]);
    await sql('delete from platform.tenant_overrides where tenant_id = $1::uuid', [waiting.id]);
    await run(at(HOUR), [held.id, waiting.id]);
    // No plan of the shared test database keeps the key.
    await sql('delete from platform.plan_features where plan_key = $1', [plan]);
    expect(await ops(held.id)).toEqual([]);
    expect(await mails(held.email, 0)).toEqual([]);
    expect(await ops(refused.id)).toEqual([]);
    expect(await ops(own.id)).toHaveLength(1);
    expect((await only(waiting.id)).progress).toHaveProperty('paused');
  });

  it('never makes a deletion of an account that is not closed, however long it has been shut', async () => {
    const t = await closed(null);
    await sql(`update platform.tenants set status = 'active' where id = $1::uuid`, [t.id]);
    await sql(
      `update platform.tenant_billing set past_due_since = $2::timestamptz where tenant_id = $1::uuid`,
      [t.id, at(-500 * DAY).toISOString()],
    );
    const report = await run(T0, [t.id]);
    expect(report.detail).toMatchObject({ closedAtSet: 0, created: 0 });
    expect(await ops(t.id)).toEqual([]);
  });

  it('switched off: the waiting deletion is marked paused and stays queued; staff ones are not', async () => {
    const t = await closed(at(-85 * DAY));
    const byStaff = await closed(at(-85 * DAY), { key: null });
    const takenOver = await closed(at(-85 * DAY));
    await run(T0, [t.id, takenOver.id]);
    const before = await only(t.id);
    const staff = await createOperation(byStaff.id, 'delete', {
      requestedBy: newId(),
      reason: 'automatic',
      notBefore: at(DAY),
    });
    await sql(
      'update platform.tenant_operations set requested_by = $2::uuid where tenant_id = $1::uuid',
      [takenOver.id, newId()],
    );
    await setAutoDelete(t.id, false);
    await setAutoDelete(takenOver.id, false);
    const report = await run(at(HOUR), [t.id, byStaff.id, takenOver.id]);
    expect(report.detail).toMatchObject({ paused: 1, cancelled: 0, created: 0, noticesSent: 0 });
    expect(await only(t.id)).toEqual({ ...before, progress: { paused: 'switched_off' } });
    expect((await only(byStaff.id)).progress).toEqual({});
    expect((await only(takenOver.id)).progress).toEqual({});
    // Marked once.
    expect((await run(at(2 * HOUR), [t.id])).detail).toMatchObject({ paused: 0 });
    await cancelOperation(staff.id, 'staff');
  });

  it('switched off: a waiting deletion that nobody was told about yet is not announced', async () => {
    const t = await closed(at(-85 * DAY));
    const since = Date.now();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = (async () => {
      throw new Error('provider down');
    }) as unknown as typeof sendEmail;
    await run(T0, [t.id], T0, failing);
    vi.mocked(console.error).mockRestore();
    await setAutoDelete(t.id, false);
    // Before the hourly part marked it, and after.
    const ctx = { now: at(HOUR), left: () => 60_000, tenantIds: [t.id] };
    expect(await sendDeletionNotices(ctx)).toMatchObject({ sent: 0 });
    await run(at(HOUR), [t.id]);
    // Marked and on again: a paused one is not announced either, its successor is.
    await setAutoDelete(t.id);
    expect(await sendDeletionNotices(ctx)).toMatchObject({ sent: 0 });
    expect(await mails(t.email, since)).toEqual([]);
  });

  it('on again: a new deletion with a new notice and 7 full days replaces the paused one', async () => {
    const t = await closed(at(-85 * DAY));
    const since = Date.now();
    await run(T0, [t.id]);
    await setAutoDelete(t.id, false);
    await run(at(HOUR), [t.id]);
    await setAutoDelete(t.id);
    // The old day has long passed.
    const back = at(20 * DAY);
    const report = await run(back, [t.id]);
    expect(report.detail).toMatchObject({ replaced: 1, created: 1, noticesSent: 1 });
    const [old, fresh] = await ops(t.id);
    expect(old).toMatchObject({ state: 'cancelled', error_code: 'switched_off' });
    expect(fresh).toMatchObject({
      state: 'queued',
      not_before: new Date(back.getTime() + 7 * DAY).toISOString(),
      notice_sent_at: back.toISOString(),
      progress: {},
    });
    const sent = await mails(t.email, since);
    expect(sent).toHaveLength(2);
    expect(
      sent.filter((m) =>
        m.subject?.includes(
          at(27 * DAY)
            .toISOString()
            .slice(0, 10),
        ),
      ),
    ).toHaveLength(1);
  });

  describe('switched by staff through overrides.setFeature, on the real time', () => {
    const app = adminTestApp({
      session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
      rolePermissions: tableRolePermissions(),
    });
    const setFeature = async (tenantId: string, enabled: boolean | null, key = KEY) => {
      await sql('insert into platform.features (key) values ($1) on conflict do nothing', [key]);
      const res = await app.call('overrides.setFeature', { tenantId, key, enabled });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    };
    /** An account closed long ago, its deletion made and announced now. */
    const announced = async () => {
      const t = await closed(new Date(Date.now() - 100 * DAY));
      await run(new Date(), [t.id], 'real');
      const op = await only(t.id);
      expect(op.notice_sent_at).not.toBeNull();
      return { ...t, op };
    };
    /** Whether the tick takes the operation 8 days from now, when its old day has passed. */
    const claimed = async (t: { id: string }, op: { id: string }) => {
      const { ran, runner } = noting();
      await inline(op.id, t.id, new Date(Date.now() + 8 * DAY), runner);
      return ran.length === 1;
    };

    it.each([
      ['off', false],
      ['taken away', null],
    ])(
      '%s and on again within the hour: not claimed at once, then a new notice and 7 full days, once',
      async (_what, off) => {
        const since = Date.now();
        const t = await announced();
        // As staff may type the id.
        await setFeature(t.id.toUpperCase(), off);
        await setFeature(t.id, true);
        // Before any hourly part looked.
        expect(await claimed(t, t.op)).toBe(false);
        expect(await only(t.id)).toEqual(t.op);

        const back = Date.now();
        expect((await run(new Date(), [t.id], 'real')).detail).toMatchObject({
          paused: 1,
          replaced: 1,
          created: 1,
          noticesSent: 1,
        });
        const [old, fresh] = await ops(t.id);
        expect(old).toMatchObject({ id: t.op.id, state: 'cancelled', error_code: 'switched_off' });
        expect(Date.parse(fresh?.not_before as string)).toBeGreaterThanOrEqual(back + 7 * DAY);
        expect(await mails(t.email, since)).toHaveLength(2);

        // The old switch does not reach the new one.
        expect((await run(new Date(), [t.id], 'real')).detail).toMatchObject({
          paused: 0,
          replaced: 0,
          created: 0,
        });
        expect(await ops(t.id)).toEqual([old, fresh]);
        expect(await claimed(t, fresh as Op)).toBe(true);
      },
    );

    it('is found by the tenant of the input, whatever other field the input carries', async () => {
      const t = await announced();
      await sql('insert into platform.features (key) values ($1) on conflict do nothing', [KEY]);
      // `rolloutId` takes the target of the audit row.
      const input = { tenantId: t.id, key: KEY, enabled: false, rolloutId: newId() };
      expect((await app.call('overrides.setFeature', input)).status).toBe(200);
      const [row] = await sql<{ target: string }>(
        `select target from platform.staff_audit
          where action = 'overrides.setFeature' and detail->'input'->>'tenantId' = $1`,
        [t.id],
      );
      expect(row?.target).toBe(`rollout:${input.rolloutId}`);
      await setFeature(t.id, true);
      expect(await claimed(t, t.op)).toBe(false);
      expect((await run(new Date(), [t.id], 'real')).detail).toMatchObject({ replaced: 1 });
    });

    it("another tenant's switch, another key and switching it on change nothing", async () => {
      const t = await announced();
      const other = await announced();
      await setFeature(other.id, false);
      await setFeature(t.id, false, 'core');
      await setFeature(t.id, null, 'builder');
      await setFeature(t.id, true);
      expect((await run(new Date(), [t.id], 'real')).detail).toMatchObject({ paused: 0 });
      expect(await only(t.id)).toEqual(t.op);
      expect(await claimed(t, t.op)).toBe(true);
    });
  });

  it('is not replaced without an ops store: the paused one stays until a new one can be made', async () => {
    const t = await closed(at(-85 * DAY));
    await run(T0, [t.id]);
    await setAutoDelete(t.id, false);
    await run(at(HOUR), [t.id]);
    await setAutoDelete(t.id);
    await createAutoDeletions({ store: () => null })({
      now: at(2 * HOUR),
      left: () => 60_000,
      cursorPrefix: PREFIX,
      tenantIds: [t.id],
      databaseNow: async () => at(2 * HOUR),
    });
    expect((await only(t.id)).state).toBe('queued');
  });

  it.each(['switched_off', 'not_due', 'extended', 'not_closed'])(
    'a deletion that ended %s holds nothing: the next run makes a new one',
    async (code) => {
      const t = await closed(at(-85 * DAY));
      await run(T0, [t.id]);
      await cancelOperation((await only(t.id)).id, code);
      await run(at(HOUR), [t.id]);
      expect((await ops(t.id)).map((o) => o.state)).toEqual(['cancelled', 'queued']);
    },
  );
});

describe('the claim of the tick', () => {
  it('leaves a waiting automatic deletion alone while its key is off, and a paused one also with the key on', async () => {
    const t = await closed(at(-100 * DAY));
    await run(T0, [t.id]);
    const { id } = await only(t.id);
    const due = at(8 * DAY);
    const { ran, runner } = noting();
    const tick = () =>
      runLifecycleTick({
        budgetMs: 10_000,
        now: due,
        seams: {
          cursorPrefix: PREFIX,
          tenantIds: [t.id],
          runners: { delete: runner },
          hourly: {},
          perTick: [],
        },
      });

    await setAutoDelete(t.id, false);
    expect((await tick()).operation).toBeNull();
    expect(await inline(id, t.id, due, runner)).toBe('queued');
    await run(due, [t.id]);
    await setAutoDelete(t.id);
    expect((await only(t.id)).progress).toEqual({ paused: 'switched_off' });
    expect((await tick()).operation).toBeNull();
    expect(await inline(id, t.id, due, runner)).toBe('queued');
    expect(ran).toEqual([]);
    expect((await only(t.id)).attempts).toBe(0);
  });

  it('takes a running one whatever its key and mark, and one staff took over', async () => {
    const running = await closed(at(-100 * DAY));
    const taken = await closed(at(-100 * DAY));
    await run(T0, [running.id, taken.id]);
    for (const t of [running, taken]) await setAutoDelete(t.id, false);
    await run(at(HOUR), [running.id, taken.id]);
    await sql(
      `update platform.tenant_operations set state = 'running' where tenant_id = $1::uuid`,
      [running.id],
    );
    await sql(
      'update platform.tenant_operations set requested_by = $2::uuid where tenant_id = $1::uuid',
      [taken.id, newId()],
    );
    const { ran, runner } = noting();
    const ids: string[] = [];
    for (const t of [running, taken]) {
      const { id } = await only(t.id);
      ids.push(id);
      expect(await inline(id, t.id, at(8 * DAY), runner)).toBe('done');
    }
    expect(ran).toEqual(ids);
  });

  it('still takes a deletion with no reason and an export while the key is off', async () => {
    const t = await closed(at(-100 * DAY), { key: null });
    const { ran, runner } = noting();
    const plain = await createOperation(t.id, 'delete');
    const exported = await createOperation(t.id, 'export');
    expect(await inline(plain.id, t.id, T0, runner)).toBe('done');
    const state = await runOperationInline(exported.id, 60_000, {
      now: T0,
      clock: () => 0,
      seams: { tenantIds: [t.id], runners: { export: runner } },
    });
    expect(state).toBe('done');
    expect(ran).toEqual([plain.id, exported.id]);
  });
});

describe('one definition of paused', () => {
  it('is a queued automatic deletion nobody took over, with the mark; it blocks no restore', async () => {
    const cases: [string, string | null, string | null, string, boolean][] = [
      ['queued', null, 'automatic', '{"paused":"switched_off"}', true],
      ['queued', null, 'automatic', '{"paused":null}', true],
      ['queued', null, 'automatic', '{}', false],
      ['running', null, 'automatic', '{"paused":"switched_off"}', false],
      ['queued', newId(), 'automatic', '{"paused":"switched_off"}', false],
      ['queued', null, null, '{"paused":"switched_off"}', false],
      ['queued', null, 'asked', '{"paused":"switched_off"}', false],
    ];
    for (const [state, by, reason, progress, paused] of cases) {
      const tenantId = newId();
      tenants.push(tenantId);
      await sql(
        `insert into platform.tenant_operations
           (id, tenant_id, kind, state, requested_by, reason, progress)
         values ($1::uuid, $2::uuid, 'delete', $3, $4::uuid, $5, $6::text::jsonb)`,
        [newId(), tenantId, state, by, reason, progress],
      );
      const what = `${state} ${by ? 'staff' : 'nobody'} ${reason} ${progress}`;
      const [row] = await sql<{ paused: boolean }>(
        `select ${pausedDeletionSql('o')} as paused from platform.tenant_operations o
          where o.tenant_id = $1::uuid`,
        [tenantId],
      );
      expect(row?.paused, what).toBe(paused);
      expect(
        await lifecycleOperationGuard({ tenantId, livePlatform: authDb('admin') as never }),
        what,
      ).toBe(paused ? null : 'lifecycle_operation_open');
    }
  });
});

describe('a clock that is wrong', () => {
  it('8 days ahead or behind the real database: nothing is made, mailed or dated', async () => {
    const real = Date.now();
    const due = await closed(new Date(real - 85 * DAY));
    const soon = await closed(new Date(real - 76 * DAY));
    const undated = await closed(null);
    const since = Date.now();
    const ids = [due.id, soon.id, undated.id];
    for (const wrong of [8 * DAY, -8 * DAY]) {
      const report = await run(new Date(real + wrong), ids, 'real');
      expect(report.detail).toMatchObject({ skipped: 'clock', closedAtSet: 0 });
    }
    for (const t of [due, soon, undated]) {
      expect(await ops(t.id)).toEqual([]);
      expect(await mails(t.email, since)).toEqual([]);
    }
    const [row] = await sql<{ closed_at: string | null }>(
      'select closed_at from platform.tenants where id = $1::uuid',
      [undated.id],
    );
    expect(row?.closed_at).toBeNull();

    // On the right time the one that is due is made.
    const right = await run(new Date(), ids, 'real');
    expect(right.detail).toMatchObject({ created: 1, closedAtSet: 1 });
    expect(await ops(due.id)).toHaveLength(1);
  });

  it('5 minutes apart is still the same time, a millisecond more is not, either way', async () => {
    const t = await closed(at(-85 * DAY));
    for (const apart of [5 * MINUTE + 1, -5 * MINUTE - 1]) {
      expect((await run(T0, [t.id], at(apart))).detail).toMatchObject({ skipped: 'clock' });
    }
    expect((await run(T0, [t.id], new Date(Number.NaN))).detail).toMatchObject({
      skipped: 'clock',
    });
    expect(await ops(t.id)).toEqual([]);
    expect((await run(T0, [t.id], at(-5 * MINUTE))).detail).toMatchObject({ created: 1 });
    const u = await closed(at(-85 * DAY));
    expect((await run(T0, [u.id], at(5 * MINUTE))).detail).toMatchObject({ created: 1 });
  });

  it('a wrong clock still withdraws: a switched-off one is marked, one of a reopened tenant ends', async () => {
    const off = await closed(at(-85 * DAY));
    const reopened = await closed(at(-85 * DAY));
    const paused = await closed(at(-85 * DAY));
    await run(T0, [off.id, reopened.id, paused.id]);
    await setAutoDelete(paused.id, false);
    await run(at(HOUR), [paused.id]);
    await setAutoDelete(paused.id);
    await setAutoDelete(off.id, false);
    await sql(`update platform.tenants set status = 'active' where id = $1::uuid`, [reopened.id]);
    const report = await run(at(30 * DAY), [off.id, reopened.id, paused.id], at(2 * HOUR));
    expect(report.detail).toEqual({
      closedAtSet: 0,
      cancelled: 1,
      paused: 1,
      skipped: 'clock',
    });
    expect((await only(off.id)).progress).toEqual({ paused: 'switched_off' });
    expect(await only(reopened.id)).toMatchObject({ state: 'cancelled', error_code: 'not_closed' });
    // Not replaced on a wrong time.
    expect((await only(paused.id)).state).toBe('queued');
  });

  it('the tick hands its databaseNow to the hourly part', async () => {
    const t = await closed(at(-85 * DAY));
    const tick = (databaseNow?: () => Promise<Date>) =>
      runLifecycleTick({
        budgetMs: 10_000,
        now: T0,
        seams: {
          cursorPrefix: unique(`${PREFIX}.`),
          tenantIds: [t.id],
          runners: {},
          perTick: [],
          hourly: { autoDeletions: createAutoDeletions() },
          ...(databaseNow ? { databaseNow } : {}),
        },
      });
    // Without the seam the tick asks the database, which is 400 days behind T0.
    expect((await tick()).hourly.autoDeletions?.detail).toMatchObject({ skipped: 'clock' });
    expect((await tick(async () => T0)).hourly.autoDeletions?.detail).toMatchObject({ created: 1 });
  });
});

describe('nobody told, nothing deleted', () => {
  const setEmail = (tenantId: string, email: string) =>
    sql(
      `update auth."user" set email = $2
        where id = (select billing_user_id from platform.tenant_billing where tenant_id = $1::uuid)`,
      [tenantId, email],
    );

  it('makes no deletion of an account without a usable address, looks again, and gives 7 full days once there is one', async () => {
    const nobody = await closed(at(-100 * DAY), { billing: false });
    const unusable = await closed(at(-100 * DAY));
    await setEmail(unusable.id, unique('no address '));
    for (const h of [0, 1, 200]) {
      const report = await run(at(h * HOUR), [nobody.id, unusable.id]);
      expect(report.detail).toMatchObject({ created: 0, noticesSent: 0, noBillingUser: 2 });
    }
    expect(await ops(nobody.id)).toEqual([]);
    expect(await ops(unusable.id)).toEqual([]);

    const since = Date.now();
    const email = await giveBillingUser(nobody.id);
    const later = at(300 * HOUR);
    expect((await run(later, [nobody.id, unusable.id])).detail).toMatchObject({
      created: 1,
      noticesSent: 1,
      noBillingUser: 1,
    });
    expect(await only(nobody.id)).toMatchObject({
      notice_sent_at: later.toISOString(),
      not_before: new Date(later.getTime() + 7 * DAY).toISOString(),
    });
    expect(await mails(email, since)).toHaveLength(1);
  });

  it('never deletes on a deletion that exists without a sent notice, also with the old progress.notice; an address starts its 7 days', async () => {
    stubStores();
    const t = await closed(at(-100 * DAY));
    const address = t.email;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = (async () => {
      throw new Error('provider down');
    }) as unknown as typeof sendEmail;
    await run(T0, [t.id], T0, failing);
    vi.mocked(console.error).mockRestore();
    const { id } = await only(t.id);
    // The address goes, and the row carries what the release before this one wrote.
    await setEmail(t.id, unique('gone '));
    await sql(
      `update platform.tenant_operations set progress = '{"notice":"no_billing_user"}' where id = $1::uuid`,
      [id],
    );
    const runner = createDeleteRunner({
      cancelSubscriptions: false,
      onlyTables: ['file_objects'],
    });
    for (const d of [8, 40]) {
      await run(at(d * DAY), [t.id]);
      expect(await inline(id, t.id, at(d * DAY), runner)).toBe('queued');
      expect(await exists(t.id)).toBe(true);
    }

    const since = Date.now();
    await setEmail(t.id, address);
    const told = at(50 * DAY);
    expect((await run(told, [t.id])).detail).toMatchObject({ noticesSent: 1 });
    const dueAt = new Date(told.getTime() + 7 * DAY);
    expect(await only(t.id)).toMatchObject({
      id,
      notice_sent_at: told.toISOString(),
      not_before: dueAt.toISOString(),
      progress: {},
    });
    expect(await mails(address, since)).toHaveLength(1);
    expect(await inline(id, t.id, new Date(dueAt.getTime() - 1), runner)).toBe('queued');
    expect(await inline(id, t.id, dueAt, runner)).toBe('done');
    expect(await exists(t.id)).toBe(false);
  });

  it('knows a usable address in SQL exactly as plausibleAddress does', async () => {
    const spaces = '\t\n\u000b\f\r \u00a0\u1680\u2000\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';
    const samples = [
      'a@b',
      'jan.de-vries+x@example.test',
      'jos\u00e9@ex\u00e4mple.test',
      '\ud83d\ude00@example.test',
      '',
      '@',
      'a@',
      '@b',
      'a',
      'a@b@c',
      '<a@b>',
      'a@b>',
      `${'a'.repeat(252)}@b`,
      `${'a'.repeat(253)}@b`,
      ...[...`${spaces}\u0001\u001f\u007f\u0085\u009f\u200b\u180e<>`].flatMap((c) => [
        `a${c}b@c`,
        `a@b${c}`,
        `${c}a@b`,
      ]),
    ];
    const rows = await sql<{ usable: boolean }>(
      `select ${usableAddressSql('x.email')} as usable
         from unnest($1::text[]) with ordinality as x (email, n) order by x.n`,
      [samples],
    );
    expect(samples.map((s, i) => [JSON.stringify(s), rows[i]?.usable])).toEqual(
      samples.map((s) => [JSON.stringify(s), plausibleAddress(s)]),
    );
    const [none] = await sql<{ usable: boolean }>(
      `select ${usableAddressSql('null::text')} as usable`,
    );
    expect(none?.usable).toBe(false);
  });
});

describe('the 7 days of the notice', () => {
  /** The part at `now`, the database's time at `dbNow`, which each send moves on by 3 seconds. */
  const announce = async (now: Date, dbNow: Date) => {
    const t = await closed(new Date(now.getTime() - 100 * DAY));
    const since = Date.now();
    let time = dbNow.getTime();
    await createAutoDeletions({
      send: async (...args: Parameters<typeof sendEmail>) => {
        time += 3_000;
        return sendEmail(...args);
      },
    })({
      now,
      left: () => 60_000,
      cursorPrefix: PREFIX,
      tenantIds: [t.id],
      databaseNow: async () => new Date(time),
    });
    const op = await only(t.id);
    const [mail] = await mails(t.email, since);
    return { op, subject: mail?.subject ?? '', sent: time };
  };

  it('begin when the mail has gone, on the clock of the database', async () => {
    // This process is 4 minutes behind.
    const { op, subject, sent } = await announce(T0, at(4 * MINUTE));
    expect(op.notice_sent_at).toBe(new Date(sent).toISOString());
    expect(op.not_before).toBe(new Date(sent + 7 * DAY).toISOString());
    expect(subject).toContain(op.not_before.slice(0, 10));
  });

  it('sent across midnight: the mail names the day after, from which it is deleted', async () => {
    const midnight = at(14 * HOUR);
    const { op, subject, sent } = await announce(
      // Nearly 5 minutes behind: by this process no send could reach the next day.
      new Date(midnight.getTime() - 5 * MINUTE - 500),
      new Date(midnight.getTime() - 1_000),
    );
    expect(Date.parse(op.not_before)).toBeGreaterThanOrEqual(sent + 7 * DAY);
    const day = new Date(midnight.getTime() + 7 * DAY).toISOString().slice(0, 10);
    expect(op.not_before.slice(0, 10)).toBe(day);
    expect(subject).toContain(day);
  });
});

describe('without a mail provider', () => {
  it('makes and sends nothing, and leaves a paused one and a waiting one alone', async () => {
    const t = await closed(at(-100 * DAY));
    const waiting = await closed(at(-100 * DAY));
    const failing = (async () => {
      throw new Error('provider down');
    }) as unknown as typeof sendEmail;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await run(T0, [waiting.id], T0, failing);
    vi.mocked(console.error).mockRestore();
    const since = Date.now();
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('FAKE_INBOX_DIR', '');
    reports.sent.length = 0;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const report = await run(at(HOUR), [t.id, waiting.id]);
    const logged = error.mock.calls.flat().map(String).join('\n');
    error.mockRestore();
    expect(report).toEqual({
      ran: true,
      units: 0,
      detail: { closedAtSet: 0, cancelled: 0, skipped: 'no_mail' },
    });
    const ctx = { now: at(HOUR), left: () => 60_000, tenantIds: [waiting.id] };
    expect(await sendDeletionNotices(ctx)).toMatchObject({ sent: 0 });
    vi.unstubAllEnvs();
    expect(await ops(t.id)).toEqual([]);
    expect((await only(waiting.id)).notice_sent_at).toBeNull();
    expect(await mails(t.email, since)).toEqual([]);
    // Said aloud, to the logs and to the error reports: no alert speaks of it.
    expect(logged).toContain('lifecycle: auto_deletion.skipped no_mail');
    expect(reports.sent.map((e) => e.message)).toContain(
      'lifecycle: automatic deletions wait, no_mail',
    );
    // With one again both are told.
    expect((await run(at(2 * HOUR), [t.id, waiting.id])).detail).toMatchObject({ noticesSent: 2 });
  });
});

describe('a skipped hour, said aloud', () => {
  /** What the part says for `id` without a mail provider or a store. */
  const said = async (why: 'no_mail' | 'no_store', id: string) => {
    if (why === 'no_mail') {
      vi.stubEnv('RESEND_API_KEY', '');
      vi.stubEnv('FAKE_INBOX_DIR', '');
    }
    reports.sent.length = 0;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const report = await createAutoDeletions(why === 'no_store' ? { store: () => null } : {})({
      now: at(HOUR),
      left: () => 60_000,
      cursorPrefix: PREFIX,
      tenantIds: [id],
      databaseNow: async () => at(HOUR),
    });
    const lines = error.mock.calls.flat().map(String);
    error.mockRestore();
    vi.unstubAllEnvs();
    expect(report.detail).toMatchObject({ skipped: why });
    return [...lines, ...reports.sent.map((e) => e.message)];
  };

  it.each(['no_mail', 'no_store'] as const)(
    '%s: only while an account with the key waits for a deletion or its notice',
    async (why) => {
      const aloud = [
        `lifecycle: auto_deletion.skipped ${why}`,
        `lifecycle: automatic deletions wait, ${why}`,
      ];
      const waits = await closed(at(-100 * DAY));
      expect(await said(why, waits.id)).toEqual(aloud);
      // One made, its notice still owed.
      const unsent = await closed(at(-100 * DAY));
      await run(T0, [unsent.id]);
      expect(await said(why, unsent.id)).toEqual([]);
      await sql(
        'update platform.tenant_operations set notice_sent_at = null where tenant_id = $1::uuid',
        [unsent.id],
      );
      expect(await said(why, unsent.id)).toEqual(aloud);
      // Without the key, and with days left.
      expect(await said(why, (await closed(at(-400 * DAY), { key: null })).id)).toEqual([]);
      expect(await said(why, (await closed(at(-5 * DAY))).id)).toEqual([]);
    },
  );
});

describe('one account among others', () => {
  /** The part on a connection whose transactions first go through `before` (in the order made). */
  const through = (before: (n: number) => Promise<void>, ids: string[], now = T0) => {
    const real = authDb('admin');
    let n = 0;
    const db: AuthDb = {
      ...real,
      query: (text, params) => real.query(text, params),
      transaction: async (fn) => {
        n += 1;
        await before(n);
        return real.transaction(fn);
      },
    };
    return createAutoDeletions({ db })({
      now,
      left: () => 60_000,
      cursorPrefix: PREFIX,
      tenantIds: ids,
      databaseNow: async () => now,
    });
  };

  it("whose deletion cannot be made stops neither the others' nor the notices", async () => {
    const [bad, good] = [await closed(at(-110 * DAY)), await closed(at(-100 * DAY))];
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const report = await through(
      async (n) => {
        if (n === 1) throw new Error('lock timeout');
      },
      [bad.id, good.id],
    );
    const logged = error.mock.calls.flat().map(String).join('\n');
    error.mockRestore();
    expect(report.detail).toMatchObject({ createFailed: 1, created: 1, noticesSent: 1 });
    expect(logged).toContain(`auto_deletion.create_failed tenant ${bad.id}`);
    expect(await ops(bad.id)).toEqual([]);
    expect((await only(good.id)).notice_sent_at).not.toBeNull();
    expect((await run(at(HOUR), [bad.id])).detail).toMatchObject({ created: 1 });
  });

  it.each(['key', 'address'])(
    'that loses its %s between the query and the insert gets no deletion, and keeps a paused one',
    async (what) => {
      const t = await closed(at(-100 * DAY));
      const paused = await closed(at(-100 * DAY));
      await run(T0, [paused.id]);
      await setAutoDelete(paused.id, false);
      await run(at(HOUR), [paused.id]);
      await setAutoDelete(paused.id);
      const report = await through(
        async () => {
          for (const { id } of [t, paused]) {
            if (what === 'key') await setAutoDelete(id, false);
            else await sql('delete from platform.tenant_billing where tenant_id = $1::uuid', [id]);
          }
        },
        [t.id, paused.id],
        at(2 * HOUR),
      );
      expect(report.detail).toMatchObject({ created: 0, replaced: 0 });
      expect(await ops(t.id)).toEqual([]);
      expect(await only(paused.id)).toMatchObject({
        state: 'queued',
        progress: { paused: 'switched_off' },
      });
    },
  );
});

describe('an account with a posted financial document', () => {
  /** A waiting deletion of `t` whose notice did not go out yet. */
  const unannounced = async (t: { id: string }) => {
    const failing = (async () => {
      throw new Error('provider down');
    }) as unknown as typeof sendEmail;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await run(T0, [t.id], T0, failing);
    error.mockRestore();
    expect(await only(t.id)).toMatchObject({ state: 'queued', notice_sent_at: null });
  };

  it('gets no deletion and no notice, but a hold; its neighbours with a draft or nothing get theirs', async () => {
    const [posted, reversed] = [await closed(at(-110 * DAY)), await closed(at(-110 * DAY))];
    const [draft, none] = [await closed(at(-100 * DAY)), await closed(at(-100 * DAY))];
    await plantInvoice(posted.id, 'posted');
    await plantInvoice(reversed.id, 'reversed');
    await plantInvoice(draft.id, 'draft');
    const all = [posted, reversed, draft, none].map((t) => t.id);
    const since = Date.now();
    const report = await run(T0, all);
    expect(report.detail).toMatchObject({ created: 2, withheld: 2, noticesSent: 2 });
    for (const t of [posted, reversed]) {
      expect(await only(t.id)).toMatchObject({
        state: 'cancelled',
        error_code: 'posted_documents',
        notice_sent_at: null,
      });
      expect(await mails(t.email, since)).toEqual([]);
    }
    for (const t of [draft, none]) {
      expect(await only(t.id)).toMatchObject({ state: 'queued', error_code: null });
      expect(await mails(t.email, since)).toHaveLength(1);
    }
    // Held: not asked, not made and not counted again.
    const again = await run(at(30 * DAY), all);
    expect(again.detail).toMatchObject({ created: 0, noticesSent: 0 });
    expect(again.detail).not.toHaveProperty('withheld');
    await only(posted.id);
  });

  it('a paused deletion of it ends, and the hold takes its place', async () => {
    const t = await closed(at(-100 * DAY));
    await run(T0, [t.id]);
    await setAutoDelete(t.id, false);
    await run(at(HOUR), [t.id]);
    await setAutoDelete(t.id);
    await plantInvoice(t.id, 'posted');
    const since = Date.now();
    expect((await run(at(2 * HOUR), [t.id])).detail).toMatchObject({
      replaced: 1,
      created: 0,
      withheld: 1,
      noticesSent: 0,
    });
    expect((await ops(t.id)).map((o) => [o.state, o.error_code])).toEqual([
      ['cancelled', 'switched_off'],
      ['cancelled', 'posted_documents'],
    ]);
    expect(await mails(t.email, since)).toEqual([]);
  });

  it('is not told of a deletion that waits for its notice: that one ends with the hold', async () => {
    const [t, taken] = [await closed(at(-100 * DAY)), await closed(at(-100 * DAY))];
    for (const x of [t, taken]) {
      await unannounced(x);
      await plantInvoice(x.id, 'posted');
    }
    await sql(
      'update platform.tenant_operations set requested_by = $2::uuid where tenant_id = $1::uuid',
      [taken.id, newId()],
    );
    const since = Date.now();
    const report = await run(at(HOUR), [t.id, taken.id]);
    expect(report.detail).toMatchObject({ created: 0, withheld: 1, noticesSent: 0 });
    expect(await only(t.id)).toMatchObject({ state: 'cancelled', error_code: 'posted_documents' });
    expect(await mails(t.email, since)).toEqual([]);
    // Staff's own is left as it is.
    expect((await only(taken.id)).state).toBe('queued');
  });

  it.each([
    ['taken over by staff', 'requested_by = $2::uuid'],
    ['claimed by a tick', `state = 'running', reason = coalesce(reason, $2)`],
  ])(
    'is %s while its database is asked: the notice leaves that deletion as it is',
    async (_what, set) => {
      const t = await closed(at(-100 * DAY));
      await unannounced(t);
      await plantInvoice(t.id, 'posted');
      during.set(t.id, async () => {
        await sql(`update platform.tenant_operations set ${set} where tenant_id = $1::uuid`, [
          t.id,
          newId(),
        ]);
      });
      const since = Date.now();
      const report = await run(at(HOUR), [t.id]);
      expect(during.size).toBe(0);
      expect(report.detail).toMatchObject({ created: 0, noticesSent: 0 });
      expect(report.detail).not.toHaveProperty('withheld');
      const op = await only(t.id);
      expect(['queued', 'running']).toContain(op.state);
      expect(op).toMatchObject({ error_code: null, notice_sent_at: null });
      expect(await mails(t.email, since)).toEqual([]);
    },
  );

  describe('on a database that fails', () => {
    /** Tenants closed earlier than every other one here. */
    const early = async (count: number) => {
      const made: { id: string; email: string }[] = [];
      for (let i = 0; i < count; i += 1) made.push(await closed(at((i - 120) * DAY)));
      return made;
    };

    it.each(['hangs', 'refuses'] as const)(
      'that %s: asked once in the run, and the tenants of the others get their deletion and their notice',
      async (how) => {
        const others = await early(3);
        const waiting = await closed(at(-119 * DAY));
        await unannounced(waiting);
        const good = await closed(at(-100 * DAY));
        const theirs = [...others.map((t) => t.id), waiting.id];
        await move(theirs, AWAY);
        for (const id of theirs) silent.set(id, how);
        asked.length = 0;
        reports.sent.length = 0;
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        // A small budget in real time: enough for one question that hangs, not for two.
        const began = performance.now();
        const report = await createAutoDeletions()({
          now: at(HOUR),
          left: () => 12_000 - (performance.now() - began),
          cursorPrefix: PREFIX,
          tenantIds: [...theirs, good.id],
          databaseNow: async () => at(HOUR),
        }).finally(() => silent.clear());
        const logged = error.mock.calls.flat().map(String).join('\n');
        error.mockRestore();
        // Staff read in the error report which database it is.
        expect(reports.sent.map((e) => e.message)).toContain(
          `lifecycle: an automatic deletion could not be made (database ${AWAY})`,
        );
        expect(report.detail).toMatchObject({
          created: 1,
          createFailed: 1,
          databaseSkipped: 2,
          noticesSent: 1,
          noticesFailed: 1,
        });
        expect(report.detail).not.toHaveProperty('stopped');
        expect(asked.filter((id) => theirs.includes(id))).toEqual([others[0]?.id]);
        expect(logged).toContain(`posted_documents.database_failed ${AWAY}`);
        expect((await only(good.id)).notice_sent_at).not.toBeNull();
        for (const t of others) expect(await ops(t.id)).toEqual([]);
        // It waits behind the others, as after a question without an answer.
        expect(await only(waiting.id)).toMatchObject({
          state: 'queued',
          notice_sent_at: null,
          progress: { noticeTriedAt: at(HOUR).toISOString() },
        });
        // Nothing is remembered in the next run: with an answer all of them are made and told.
        await move(theirs, 'main');
        expect((await run(at(2 * HOUR), theirs)).detail).toMatchObject({
          created: 3,
          noticesSent: 4,
        });
      },
      30_000,
    );
  });

  it('a question cut short near the end of the run says nothing of its database', async () => {
    const slow = await closed(at(-110 * DAY));
    const good = await closed(at(-100 * DAY));
    silent.set(slow.id, 'hangs');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    // Half of it is kept for the notices: the question has 1.5 seconds.
    const report = await createAutoDeletions()({
      now: T0,
      left: () => 3_000,
      cursorPrefix: PREFIX,
      tenantIds: [slow.id, good.id],
      databaseNow: async () => T0,
    }).finally(() => silent.clear());
    const logged = error.mock.calls.flat().map(String).join('\n');
    error.mockRestore();
    expect(report.detail).toMatchObject({ createFailed: 1, created: 1, noticesSent: 1 });
    expect(report.detail).not.toHaveProperty('databaseSkipped');
    expect(logged).not.toContain('database_failed');
  }, 20_000);

  it('so many invoices that a count is slow: it is held, and the others of its database get theirs, hour by hour', async () => {
    const slow = await closed(at(-120 * DAY));
    await plantInvoice(slow.id, 'posted');
    const hours = [await closed(at(-110 * DAY))];
    // Nothing posted yet: this one is asked again each hour, for its notice.
    const waiting = await closed(at(-115 * DAY));
    await unannounced(waiting);
    slowToCount.add(slow.id).add(waiting.id);
    const report = await run(at(HOUR), [slow.id, waiting.id, ...hours.map((t) => t.id)]);
    hours.push(await closed(at(-105 * DAY)));
    const next = await run(at(2 * HOUR), [slow.id, waiting.id, ...hours.map((t) => t.id)]);
    slowToCount.clear();
    expect(report.detail).toMatchObject({ withheld: 1, created: 1, noticesSent: 2 });
    expect(next.detail).toMatchObject({ created: 1, noticesSent: 1 });
    for (const { detail } of [report, next]) {
      expect(detail).not.toHaveProperty('createFailed');
      expect(detail).not.toHaveProperty('databaseSkipped');
    }
    expect((await only(slow.id)).error_code).toBe('posted_documents');
    for (const t of [waiting, ...hours]) {
      expect((await only(t.id)).notice_sent_at).not.toBeNull();
    }
  }, 60_000);

  it('whose questions take the time of the run: the notices keep theirs', async () => {
    const made = [await closed(at(-110 * DAY)), await closed(at(-105 * DAY))];
    const later = await closed(at(-100 * DAY));
    let left = 20_000;
    // How long the question of each takes, by the clock of the tick.
    const takes = (t: { id: string } | undefined, ms: number) =>
      during.set(t?.id as string, async () => {
        left -= ms;
      });
    takes(made[0], 14_000);
    takes(made[1], 2_000);
    takes(later, 2_000);
    const report = await createAutoDeletions()({
      now: T0,
      left: () => left,
      cursorPrefix: PREFIX,
      tenantIds: [...made.map((t) => t.id), later.id],
      databaseNow: async () => T0,
    });
    during.clear();
    expect(report.detail).toMatchObject({ created: 2, noticesSent: 2, stopped: 'budget' });
    expect(await ops(later.id)).toEqual([]);
    expect((await run(at(HOUR), [later.id])).detail).toMatchObject({ created: 1, noticesSent: 1 });
  });

  it('whose database gives no answer: nothing is made and nobody told this hour, the others go on', async () => {
    const [bad, waiting] = [await closed(at(-110 * DAY)), await closed(at(-110 * DAY))];
    const good = await closed(at(-100 * DAY));
    await unannounced(waiting);
    const since = Date.now();
    deaf.add(bad.id).add(waiting.id);
    reports.sent.length = 0;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const report = await run(at(HOUR), [bad.id, waiting.id, good.id]);
    const logged = error.mock.calls.flat().map(String).join('\n');
    error.mockRestore();
    deaf.clear();
    expect(report.detail).toMatchObject({
      createFailed: 1,
      created: 1,
      noticesSent: 1,
      noticesFailed: 1,
    });
    expect(report.detail).not.toHaveProperty('withheld');
    expect(logged).toContain(`auto_deletion.create_failed tenant ${bad.id}`);
    expect(logged).toContain(`posted_documents.unreadable tenant ${waiting.id}`);
    expect(reports.sent.map((e) => e.message)).toContain(
      'lifecycle: an automatic deletion could not be made (database main)',
    );
    expect(await ops(bad.id)).toEqual([]);
    expect(await only(waiting.id)).toMatchObject({
      state: 'queued',
      notice_sent_at: null,
      progress: { noticeTriedAt: at(HOUR).toISOString() },
    });
    for (const t of [bad, waiting]) expect(await mails(t.email, since)).toEqual([]);
    // With an answer again both are made and told.
    expect((await run(at(2 * HOUR), [bad.id, waiting.id])).detail).toMatchObject({
      created: 1,
      noticesSent: 2,
    });
  });

  it('a tick without time left asks and makes nothing more, and says so', async () => {
    const t = await closed(at(-100 * DAY));
    const report = await createAutoDeletions()({
      now: T0,
      left: () => 999,
      cursorPrefix: PREFIX,
      tenantIds: [t.id],
      databaseNow: async () => T0,
    });
    expect(report.detail).toMatchObject({ created: 0, stopped: 'budget' });
    expect(await ops(t.id)).toEqual([]);
  });
});

describe('the limits of the queries', () => {
  /** `count` closed tenants that sort before every other, without an address; with the key or not. */
  async function plant(count: number, key: boolean): Promise<string[]> {
    const ids = Array.from({ length: count }, () => newId());
    fillers.push(...ids);
    await createTestTenant();
    await sql(
      `insert into platform.tenants
         (id, name, subdomain, status, region, database_id, plan_key, closed_at)
       select x.id, 'filler', 'f' || substr(replace(x.id::text, '-', ''), 3), 'closed', d.region,
              d.id, 'testing', $2::timestamptz
         from unnest($1::uuid[]) as x (id), platform.databases d where d.id = 'main'`,
      [ids, at(-900 * DAY).toISOString()],
    );
    if (key) {
      await sql(
        `insert into platform.tenant_overrides (tenant_id, features)
         select x.id, '{"lifecycle.auto_delete": true}' from unnest($1::uuid[]) as x (id)`,
        [ids],
      );
    }
    return ids;
  }
  const plantOps = (ids: string[]) =>
    sql(
      `insert into platform.tenant_operations
         (id, tenant_id, kind, state, reason, not_before, created_at)
       select x.id, x.tenant, 'delete', 'queued', 'automatic', $3::timestamptz, $3::timestamptz
         from unnest($1::uuid[], $2::uuid[]) as x (id, tenant)`,
      [ids.map(() => newId()), ids, at(-DAY).toISOString()],
    );

  it.each([
    ['without the key', false],
    ['with nobody to tell', true],
  ])('accounts %s hide no other, in the making and in the notices', async (_what, key) => {
    const t = await closed(at(-85 * DAY));
    const crowd = await plant(500, key);
    const report = await run(T0, [...crowd, t.id]);
    expect(report.detail).toMatchObject({ created: 1, noticesSent: 1 });
    expect(await ops(t.id)).toHaveLength(1);

    const u = await closed(at(-85 * DAY));
    const since = Date.now();
    await plantOps([...crowd.slice(0, 100), u.id]);
    // The last of them by age.
    await sql(
      `update platform.tenant_operations set created_at = $2::timestamptz where tenant_id = $1::uuid`,
      [u.id, T0.toISOString()],
    );
    const notices = await sendDeletionNotices({
      now: at(HOUR),
      left: () => 60_000,
      tenantIds: [...crowd, u.id],
    });
    expect(notices).toMatchObject({ sent: 1 });
    expect(await mails(u.email, since)).toHaveLength(1);
  });

  it('500 accounts with a posted invoice hide the 501st for one hour at most', async () => {
    const crowd = await plant(500, true);
    const t = await closed(at(-85 * DAY));
    await sql(
      `insert into platform.tenant_billing (tenant_id, billing_user_id)
       select x.id, b.billing_user_id
         from unnest($1::uuid[]) as x (id), platform.tenant_billing b where b.tenant_id = $2::uuid`,
      [crowd, t.id],
    );
    for (let i = 0; i < crowd.length; i += 10) {
      await Promise.all(crowd.slice(i, i + 10).map((id) => plantInvoice(id, 'posted')));
    }
    const since = Date.now();
    const all = [...crowd, t.id];
    expect((await run(T0, all)).detail).toMatchObject({ withheld: 500, created: 0 });
    expect((await run(at(HOUR), all)).detail).toMatchObject({ created: 1, noticesSent: 1 });
    expect((await only(t.id)).state).toBe('queued');
    // One person pays for all of them: one mail, for the last.
    expect(await mails(t.email, since)).toHaveLength(1);
  }, 120_000);

  it('500 accounts due on a database that is away do not hide one of another database', async () => {
    const crowd = await plant(500, true);
    const t = await closed(at(-85 * DAY));
    await sql(
      `insert into platform.tenant_billing (tenant_id, billing_user_id)
       select x.id, b.billing_user_id
         from unnest($1::uuid[]) as x (id), platform.tenant_billing b where b.tenant_id = $2::uuid`,
      [crowd, t.id],
    );
    await move(crowd, AWAY);
    for (const id of crowd) silent.set(id, 'refuses');
    asked.length = 0;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const report = await run(T0, [...crowd, t.id]).finally(() => silent.clear());
    error.mockRestore();
    // The batch of 500 holds 499 of them: one was asked, the others were passed by.
    expect(report.detail).toMatchObject({
      created: 1,
      createFailed: 1,
      databaseSkipped: 498,
      noticesSent: 1,
    });
    expect(asked.filter((id) => id !== t.id)).toHaveLength(1);
    expect((await only(t.id)).notice_sent_at).not.toBeNull();
  }, 60_000);

  it('notices that always fail do not fill the batch and hide a later one', async () => {
    const crowd = await plant(100, true);
    const refused = await closed(at(-85 * DAY));
    await sql(
      `insert into platform.tenant_billing (tenant_id, billing_user_id)
       select x.id, b.billing_user_id
         from unnest($1::uuid[]) as x (id), platform.tenant_billing b where b.tenant_id = $2::uuid`,
      [crowd, refused.id],
    );
    const later = await closed(at(-85 * DAY));
    await plantOps([...crowd, later.id]);
    await sql(
      `update platform.tenant_operations set created_at = $2::timestamptz where tenant_id = $1::uuid`,
      [later.id, T0.toISOString()],
    );
    const since = Date.now();
    // Every address but the last one's is refused.
    const picky = (async (message: { to: string }) => {
      if (message.to !== later.email) throw new Error('refused');
      return sendEmail(message as Parameters<typeof sendEmail>[0]);
    }) as typeof sendEmail;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const send = (h: number) =>
      sendDeletionNotices(
        { now: at(h * HOUR), left: () => 60_000, tenantIds: [...crowd, later.id] },
        { send: picky },
      );
    expect(await send(1)).toMatchObject({ sent: 0, failed: 100 });
    expect(await send(2)).toMatchObject({ sent: 1, failed: 99 });
    // Then the one tried longest ago first.
    expect(await send(3)).toMatchObject({ failed: 100 });
    vi.mocked(console.error).mockRestore();
    const [last] = await sql<{ oldest: string }>(
      `select min(progress->>'noticeTriedAt') as oldest from platform.tenant_operations
        where tenant_id = any($1::uuid[])`,
      [crowd],
    );
    expect(last?.oldest).toBe(at(3 * HOUR).toISOString());
    expect(await mails(later.email, since)).toHaveLength(1);
    expect((await only(later.id)).progress).toEqual({});
  });
});
