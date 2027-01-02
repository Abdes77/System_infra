// T11AS04 (docs/design/part-11.md 2.3 and 4.1, Q11.9): the staff side reads both log
// tables. `jobs.retry` resets the outbox row in the table that holds it and answers `CONFLICT`
// `event_gone` when neither holds it; `readAuditPage` shows one tenant's audit rows of both tables,
// each once (also a row copied into both), newest first, pages across the two tables without
// losing or repeating a row, keeps date filters to the months concerned, still finds rows whose
// id is no UUID version 7, and never shows another tenant's rows. Runs in both flag states
// (`pnpm test` and `pnpm test:logs-v2`): every state the file needs comes from the seam of T11AS03.
import type { Actor, TenantWriteTx, TestTenant } from '@erp/db';
import {
  auditListQuery,
  commitChange,
  decodeAuditCursor,
  failEvent,
  getTenantDb,
  readAuditPage,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { dispatchDatabaseIds, type Queue } from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  useTestLogFlag,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setJobsQueueOpener } from '../../src/procedures/jobs.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const unique = () => newId().replaceAll('-', '');
const staff = staffApp();

type Item = Awaited<ReturnType<typeof readAuditPage>>['rows'][number];

let owner: StaffTestSession;
let plan: string;
const tenants: TestTenant[] = [];
const scratch = new Map<string, ScratchQueue>();

const queueOf = (t: TestTenant): Queue => {
  const databaseId = t.target === 'tenant' ? 'main' : String(t.target).replace(/^tenant:/, '');
  const s = scratch.get(databaseId);
  if (!s) throw new Error(`no scratch queue for ${databaseId}`);
  return s.queue;
};

async function newTenant(): Promise<TestTenant> {
  const t = await createTestTenant({ planKey: plan });
  tenants.push(t);
  return t;
}

/** Runs `fn` as erp_admin in a transaction of tenant `t`, committed unless `rollback`. */
function asAdmin<T>(
  t: TestTenant,
  fn: (
    q: <R extends Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]>,
  ) => Promise<T>,
  rollback = false,
): Promise<T> {
  return withConn('admin', t.target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const result = await fn((sql, params = []) => c.query(sql, params));
      await c.query(rollback ? 'rollback' : 'commit');
      return result;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

beforeAll(async () => {
  plan = `logsstaffplan${unique().slice(-12)}`;
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
    await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
      [plan],
    );
  });
  for (const databaseId of dispatchDatabaseIds()) {
    scratch.set(databaseId, await scratchQueue({ databaseId }));
  }
  setJobsQueueOpener(async (databaseId) => {
    const s = scratch.get(databaseId);
    if (!s) throw new Error(`no scratch queue for ${databaseId}`);
    return s.queue;
  });
  owner = await signInStaff('owner');
}, 60_000);

afterAll(async () => {
  useTestLogFlag(null);
  setJobsQueueOpener(null);
  for (const t of tenants) {
    await withConn('dispatch', t.target, async (c) => {
      await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
      await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
    });
  }
  for (const s of scratch.values()) await s.drop();
  for (const t of tenants) await purgeTenant(t.tenantId);
}, 60_000);

afterEach(() => {
  useTestLogFlag(null);
});

describe('jobs.retry on both outbox tables', () => {
  let tenant: TestTenant;
  beforeAll(async () => {
    tenant = await newTenant();
  });

  /** An event of the tenant written with `flag`, failed for good; resolves to its id. */
  async function failedEvent(flag: 'legacy' | 'v2'): Promise<string> {
    useTestLogFlag(flag);
    const actor: Actor = { userId: null, staffId: newId(), requestId: newId() };
    const outboxId = await commitChange(getTenantDb(tenant.tenantId), {
      actor,
      action: 'logsstafftest.write',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx: TenantWriteTx) =>
        writeEvent(tx, { topic: `logsstafftest.${unique()}.made`, payload: {} }),
      audit: () => ({}),
      events: () => [{ topic: 'logsstafftest.noise', payload: {} }],
    });
    await failEvent(getTenantDb(tenant.tenantId), outboxId);
    return outboxId;
  }

  async function addFailure(outboxId: string, job: string): Promise<string> {
    const id = newId();
    await queueOf(tenant).failures.add({
      id,
      queue: 'interactive',
      job,
      tenantId: tenant.tenantId,
      outboxId,
      attempts: 5,
      code: 'internal',
      message: 'it failed',
    });
    return id;
  }

  const rowsOf = (outboxId: string) =>
    asAdmin(
      tenant,
      (q) =>
        q<{ table: string; attempts: number; due: boolean }>(
          `select 'outbox' as table, attempts, available_at <= now() as due
             from tenant.outbox where id = $1::uuid
           union all
           select 'outbox_v2', attempts, available_at <= now()
             from tenant.outbox_v2 where id = $1::uuid`,
          [outboxId],
        ),
      true,
    );

  const pointerTopics = (outboxId: string) =>
    withConn('dispatch', tenant.target, async (c) =>
      (
        await c.query<{ topic: string }>(
          'select topic from jobs.due where tenant_id = $1::uuid and outbox_id = $2::uuid',
          [tenant.tenantId, outboxId],
        )
      ).map((r) => r.topic),
    );

  it('resets a row of the new table, also while the flag says legacy', async () => {
    const outboxId = await failedEvent('v2');
    expect(await rowsOf(outboxId)).toEqual([{ table: 'outbox_v2', attempts: 10, due: true }]);
    const job = `logsstafftest.${unique()}`;
    const id = await addFailure(outboxId, job);
    useTestLogFlag('legacy');
    const res = await staff.call('jobs.retry', { id }, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await rowsOf(outboxId)).toEqual([{ table: 'outbox_v2', attempts: 0, due: true }]);
    expect(await pointerTopics(outboxId)).toContain(`job.${job}`);
    expect((await queueOf(tenant).failures.get(id))?.state).toBe('retried');
  });

  it('resets a row of the old table, also while the flag says v2', async () => {
    const outboxId = await failedEvent('legacy');
    expect(await rowsOf(outboxId)).toEqual([{ table: 'outbox', attempts: 10, due: true }]);
    const job = `logsstafftest.${unique()}`;
    const id = await addFailure(outboxId, job);
    useTestLogFlag('v2');
    const res = await staff.call('jobs.retry', { id }, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await rowsOf(outboxId)).toEqual([{ table: 'outbox', attempts: 0, due: true }]);
    expect(await pointerTopics(outboxId)).toContain(`job.${job}`);
  });

  it('answers CONFLICT event_gone when neither table holds the row', async () => {
    const outboxId = newId();
    const id = await addFailure(outboxId, `logsstafftest.${unique()}`);
    for (const flag of ['legacy', 'v2'] as const) {
      useTestLogFlag(flag);
      const res = await staff.call('jobs.retry', { id }, owner.cookie);
      expect(res.status, JSON.stringify(res.data)).toBe(409);
      expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'event_gone' } });
    }
    expect(await rowsOf(outboxId)).toEqual([]);
    expect(await pointerTopics(outboxId)).toEqual([]);
    expect((await queueOf(tenant).failures.get(id))?.state).toBe('open');
  });
});

describe('the reader of the log over both audit tables (Q11.9)', () => {
  let a: TestTenant;
  let b: TestTenant;
  const action = `logsaudit.${unique().slice(-10)}`;
  // Rows of A: [id, table(s), minutes ago]. Times are whole seconds, so JavaScript compares them.
  const seeded: { id: string; tables: string[]; at: string }[] = [];
  const base = Math.floor(Date.now() / 60_000) * 60_000 - 3_600_000;
  const minutesAgo = (n: number) => new Date(base - n * 60_000).toISOString();
  const days = 86_400_000;
  let oldNotV7 = '';
  let newNotV7 = '';
  let farNotV7 = '';
  let inBoth = '';
  const ofB: string[] = [];
  let shared = '';

  async function seed(
    t: TestTenant,
    tables: string[],
    at: string,
    id: string = newId(),
  ): Promise<string> {
    await asAdmin(t, async (q) => {
      for (const table of tables) {
        await q(
          `insert into ${table} (tenant_id, id, at, actor_user_id, action, object_kind, object_id,
                                 detail, request_id)
           values ($1::uuid, $2::uuid, $3::timestamptz, null, $4, 'logsaudit', $2, '{"n":1}', $5)`,
          [t.tenantId, id, at, action, `req-${id}`],
        );
      }
    });
    if (t === a) seeded.push({ id, tables, at });
    return id;
  }

  beforeAll(async () => {
    a = await newTenant();
    b = await newTenant();
    // Interleaved between the two tables, with equal times across them (the id decides).
    for (let i = 0; i < 12; i++) {
      const table = i % 2 === 0 ? 'tenant.audit_log' : 'tenant.audit_log_v2';
      await seed(a, [table], minutesAgo(Math.floor(i / 3)));
    }
    // A row the switch copied: in both tables, the same in each.
    inBoth = await seed(a, ['tenant.audit_log', 'tenant.audit_log_v2'], minutesAgo(1));
    // Rows whose id is no UUID version 7 (made before ids were version 7, or brought in).
    oldNotV7 = await seed(a, ['tenant.audit_log'], minutesAgo(2), crypto.randomUUID());
    newNotV7 = await seed(a, ['tenant.audit_log_v2'], minutesAgo(5), crypto.randomUUID());
    farNotV7 = await seed(
      a,
      ['tenant.audit_log_v2'],
      new Date(base - 3 * days).toISOString(),
      crypto.randomUUID(),
    );
    // Tenant B: rows of the same action and times in both tables, and one with the id of A's
    // copied row (the twin test of the union is per tenant).
    shared = await seed(b, ['tenant.audit_log_v2'], minutesAgo(1), inBoth);
    ofB.push(await seed(b, ['tenant.audit_log'], minutesAgo(1)));
    ofB.push(await seed(b, ['tenant.audit_log_v2'], minutesAgo(1)));
    ofB.push(
      await seed(
        b,
        ['tenant.audit_log_v2'],
        new Date(base - 3 * days).toISOString(),
        crypto.randomUUID(),
      ),
    );
  }, 30_000);

  /** A's seeded rows matching the time bounds, newest first (at, then id), each once. */
  function expected(from?: string, to?: string): string[] {
    return seeded
      .filter((r) => (!from || r.at >= from) && (!to || r.at <= to))
      .sort((x, y) => (x.at === y.at ? (x.id < y.id ? 1 : -1) : x.at < y.at ? 1 : -1))
      .map((r) => r.id);
  }

  /** The log of `t` as the reader gives every row, the database as the staff side opens it. */
  async function allPages(t: TestTenant, filter: Record<string, unknown>, limit: number) {
    const items: Item[] = [];
    let cursor: string | null = null;
    for (let n = 0; n < 100; n++) {
      const after = cursor === null ? null : decodeAuditCursor(cursor);
      const page: Awaited<ReturnType<typeof readAuditPage>> = await getTenantDb(
        t.tenantId,
        'admin',
      ).read((tx) => readAuditPage(tx, filter, after, limit, { reader: 'staff' }));
      expect(page.rows.length).toBeLessThanOrEqual(limit);
      items.push(...page.rows);
      if (!page.nextCursor) return items;
      cursor = page.nextCursor;
    }
    throw new Error('the paging of the log did not end');
  }

  it('shows every row of both tables once, newest first, the copied row once', async () => {
    const items = await allPages(a, { action }, 200);
    expect(items.map((i) => i.id)).toEqual(expected());
    expect(items.filter((i) => i.id === inBoth)).toHaveLength(1);
    expect(items.map((i) => i.id)).toEqual(expect.arrayContaining([oldNotV7, newNotV7, farNotV7]));
    const times = items.map((i) => new Date(i.at).getTime());
    expect(times).toEqual([...times].sort((x, y) => y - x));
  });

  it('pages across the two tables without losing or repeating a row', async () => {
    for (const limit of [1, 2, 3, 5]) {
      const items = await allPages(a, { action }, limit);
      expect(items.map((i) => i.id)).toEqual(expected());
    }
  });

  it('date filters return the rows of both tables in the bounds, ids of any version', async () => {
    const cases: [string | undefined, string | undefined][] = [
      [minutesAgo(2), undefined],
      [undefined, minutesAgo(2)],
      [minutesAgo(3), minutesAgo(1)],
      [minutesAgo(1), minutesAgo(1)],
      // Only the row three days old, whose random id lies outside the window of the bounds.
      [new Date(base - 4 * days).toISOString(), new Date(base - 2 * days).toISOString()],
      [undefined, new Date(base - 2 * days).toISOString()],
      [new Date(base - 5 * days).toISOString(), undefined],
      [new Date(base + days).toISOString(), undefined],
    ];
    for (const [from, to] of cases) {
      const filter = { action, ...(from ? { from } : {}), ...(to ? { to } : {}) };
      for (const limit of [2, 200]) {
        const items = await allPages(a, filter, limit);
        expect(
          items.map((i) => i.id),
          JSON.stringify(filter),
        ).toEqual(expected(from, to));
      }
    }
    const far = await allPages(
      a,
      {
        action,
        from: new Date(base - 4 * days).toISOString(),
        to: new Date(base - 2 * days).toISOString(),
      },
      200,
    );
    expect(far.map((i) => i.id)).toEqual([farNotV7]);
  });

  it("never shows another tenant's rows", async () => {
    const seenByA = (await allPages(a, { action }, 200)).map((i) => i.id);
    for (const id of ofB) expect(seenByA).not.toContain(id);
    const filtered = await allPages(
      a,
      { action, from: new Date(base - 5 * days).toISOString(), to: minutesAgo(0) },
      200,
    );
    for (const id of ofB) expect(filtered.map((i) => i.id)).not.toContain(id);
    const seenByB = (await allPages(b, { action }, 200)).map((i) => i.id);
    expect(seenByB.sort()).toEqual([...ofB, shared].sort());
    for (const id of seeded.map((r) => r.id).filter((id) => id !== shared)) {
      expect(seenByB).not.toContain(id);
    }
    // The id both tenants hold is shown once to each.
    expect(seenByA.filter((id) => id === shared)).toHaveLength(1);
    expect(seenByB.filter((id) => id === shared)).toHaveLength(1);
  });

  it('with from and to, the new table reads only the months of the window in its first branch', async () => {
    // A window inside the parts made ahead, so neither branch needs the default part there.
    const from = new Date(Date.now() + 20 * days).toISOString();
    const to = new Date(Date.now() + 21 * days).toISOString();
    const query = auditListQuery(a.tenantId, { action, from, to }, null, 50);
    const { plan, parts } = await asAdmin(
      a,
      async (q) => {
        const rows = await q<{ 'QUERY PLAN': unknown }>(
          `explain (format json) ${query.text}`,
          query.params,
        );
        const partRows = await q<{ name: string }>(
          `select c.relname::text as name from pg_inherits i join pg_class c on c.oid = i.inhrelid
            where i.inhparent = 'tenant.audit_log_v2'::regclass`,
        );
        return { plan: rows[0]?.['QUERY PLAN'], parts: partRows.map((r) => r.name) };
      },
      true,
    );
    const months = parts.filter((p) => !p.endsWith('_default'));
    expect(months.length).toBeGreaterThan(1);
    // The scans of the new table in the union (alias `v` of AUDIT_LOG_SOURCE), by part.
    const scanned = new Map<string, number>();
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) {
        for (const child of node) walk(child);
        return;
      }
      if (!node || typeof node !== 'object') return;
      const n = node as Record<string, unknown>;
      const relation = n['Relation Name'];
      const alias = n.Alias;
      if (typeof relation === 'string' && typeof alias === 'string' && /^v(_\d+)?$/.test(alias)) {
        scanned.set(relation, (scanned.get(relation) ?? 0) + 1);
      }
      for (const value of Object.values(n)) walk(value);
    };
    walk(plan);
    // The months of the window `[from - 1 day, to + 1 day)` (parts are named by UTC month).
    const monthOf = (ms: number) => {
      const d = new Date(ms);
      return `audit_log_v2_y${d.getUTCFullYear()}m${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    };
    const window = new Set([monthOf(Date.parse(from) - days), monthOf(Date.parse(to) + days)]);
    for (const month of window) expect(months).toContain(month);
    // The first branch reads the window's months only; the second reads the rows outside the
    // window, so every other month once (by its index on the time, for ids of no version 7),
    // and the window's months once more for their ids outside the window. Without the window,
    // every month would be read by both branches.
    for (const month of months) {
      expect(scanned.get(month), month).toBe(window.has(month) ? 2 : 1);
    }
  });
});
