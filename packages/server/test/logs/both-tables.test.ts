// T11AS05 (docs/design/part-11.md 2.3 and 4.1): the readers of the audit log and the outbox that
// the design did not list read both tables. Rows are written with the flag `legacy` (the old
// table) and with `v2` (the new one) through the seam of T11AS03 (`useTestLogFlag`), and every
// function gives the answer it gives when all the rows are in the old table, whichever flag this
// process is on when it reads:
// - the check of a sending domain counts the checks of the last hour of both tables (a limit of 20);
// - `recentChannelTestCount` counts the tests of a channel of both tables;
// - `armSchedules` sees a pending job in either table (kept), a processed one in either (armed again);
// - `backfillVersionsFromAudit` and `hasAuditAfter` read the audit rows of both tables, a row copied
//   into both once.
// A row of another tenant is never counted or read. Runs in both flag states (`pnpm test` and
// `pnpm test:logs-v2`).
import type { EffectiveConfig } from '@erp/config';
import { commitChange, getTenantDb, type Json, type TenantWriteTx, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, useTestLogFlag, withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { backfillVersionsFromAudit, hasAuditAfter } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addEmailDomain,
  CHECKS_PER_HOUR,
  checkEmailDomain,
  EmailDomainRefused,
} from '../../src/email/domains.ts';
import { CHANNEL_TEST_ACTION, recentChannelTestCount } from '../../src/inbox/channels/store.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { armSchedules } from '../../src/workflows/schedules.ts';
import { dropTenant, freshEnv, RUN, restoreEnv, tenant } from '../email/tenant-support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

type Flag = 'legacy' | 'v2';
const BOTH: readonly Flag[] = ['legacy', 'v2'];
const actor = () => ({ userId: null, staffId: newId(), requestId: newId() });

afterEach(() => {
  useTestLogFlag(null);
});
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** A change of `tenantId` written with `flag`: the events go to the table of the flag. */
async function write<T>(
  tenantId: string,
  flag: Flag,
  topic: string,
  payload: Json,
  apply: (tx: TenantWriteTx) => Promise<T> = async () => null as T,
): Promise<T> {
  useTestLogFlag(flag);
  return commitChange(getTenantDb(tenantId), {
    actor: actor(),
    action: 'logsboth.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic, payload }],
  });
}

// ---------- the check of a sending domain ----------

describe('checkEmailDomain counts the checks of both tables', () => {
  const tenants: string[] = [];
  const domain = (label: string) => `${label}.d${RUN}.example.test`;
  beforeAll(async () => {
    tenants.push((await tenant('lga')).tenantId, (await tenant('lgb')).tenantId);
  }, 120_000);
  afterAll(async () => {
    for (const id of tenants) await dropTenant(id);
  });
  beforeEach(async () => {
    await freshEnv();
    vi.stubEnv('EMAIL_FAKE_VERIFIED', undefined);
  });
  afterEach(() => restoreEnv());

  it(`refuses the 21st check of an hour with the first ${CHECKS_PER_HOUR / 2} in each table, under either flag`, async () => {
    const [a, b] = tenants as [string, string];
    const name = domain('mailone');
    const other = domain('mailtwo');
    await addEmailDomain(a, actor(), name);
    await addEmailDomain(b, actor(), other);
    // Half of the checks write their event to the old table, half to the new one.
    for (let i = 0; i < CHECKS_PER_HOUR; i++) {
      useTestLogFlag(i < CHECKS_PER_HOUR / 2 ? 'legacy' : 'v2');
      expect((await checkEmailDomain(a, actor(), name))?.domain).toBe(name);
    }
    for (const flag of BOTH) {
      useTestLogFlag(flag);
      const error = await checkEmailDomain(a, actor(), name).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(EmailDomainRefused);
      expect((error as EmailDomainRefused).code).toBe('rate_limited');
    }
    // The count is of the domain and of the tenant: the other tenant's checks are its own.
    expect((await checkEmailDomain(b, actor(), other))?.domain).toBe(other);
  }, 120_000);

  it('allows a 20th check whose 19 earlier ones are spread over both tables', async () => {
    const [a] = tenants as [string];
    const name = domain('mailthree');
    await addEmailDomain(a, actor(), name);
    for (let i = 0; i < CHECKS_PER_HOUR; i++) {
      useTestLogFlag(i % 2 === 0 ? 'legacy' : 'v2');
      expect((await checkEmailDomain(a, actor(), name))?.domain).toBe(name);
    }
  }, 120_000);
});

// ---------- the tests of a channel ----------

describe('recentChannelTestCount counts the tests of both tables', () => {
  let a: TestTenant;
  let b: TestTenant;
  beforeAll(async () => {
    a = await createTestTenant();
    b = await createTestTenant();
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(a.tenantId);
    await purgeTenant(b.tenantId);
  });

  it('is the same count whichever table holds the events, and whichever flag reads it', async () => {
    const channel = newId();
    const channelB = newId();
    for (const flag of ['legacy', 'legacy', 'legacy', 'v2', 'v2'] as const) {
      await write(a.tenantId, flag, CHANNEL_TEST_ACTION, { channelId: channel });
    }
    // Another channel of the tenant, another tenant with the same channel id: not counted.
    await write(a.tenantId, 'v2', CHANNEL_TEST_ACTION, { channelId: channelB });
    await write(b.tenantId, 'legacy', CHANNEL_TEST_ACTION, { channelId: channel });
    await write(b.tenantId, 'v2', CHANNEL_TEST_ACTION, { channelId: channel });
    for (const flag of BOTH) {
      useTestLogFlag(flag);
      expect(await recentChannelTestCount(getTenantDb(a.tenantId), channel)).toBe(5);
      expect(await recentChannelTestCount(getTenantDb(a.tenantId), channelB)).toBe(1);
      expect(await recentChannelTestCount(getTenantDb(b.tenantId), channel)).toBe(2);
      expect(await recentChannelTestCount(getTenantDb(b.tenantId), newId())).toBe(0);
    }
  });
});

// ---------- the schedules ----------

describe('armSchedules finds the job of a schedule in either table', () => {
  let t: TestTenant;
  const WORKFLOW = newId();
  const STEP = newId();
  const effective = {
    objects: [
      {
        id: WORKFLOW,
        kind: 'workflow',
        key: 'x_logs_sched',
        rev: 1,
        body: {
          name: { en: 'Schedule' },
          enabled: true,
          start: STEP,
          trigger: { kind: 'schedule', every: 'day', hour: 9, minute: 0, timeZone: 'UTC' },
          runAs: { kind: 'role', roleId: newId() },
          steps: [{ id: STEP, type: 'condition', when: { formula: '1 = 1' } }],
        },
      },
    ],
  } as unknown as EffectiveConfig;
  const now = new Date('2030-03-29T06:00:00.000Z');

  beforeAll(async () => {
    resetJobs();
    registerServerJobs();
    t = await createTestTenant();
  }, 60_000);
  afterAll(async () => {
    resetJobs();
    await purgeTenant(t.tenantId);
  });

  const arm = (flag: Flag, config: EffectiveConfig | null = effective) =>
    write(t.tenantId, flag, 'logsboth.arm', {}, (tx) => armSchedules(tx, config, now));
  const asOwner = <R>(
    fn: (q: (sql: string, p?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<R>,
  ) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const out = await fn((sql, p) => c.query(sql, p));
      await c.query('commit');
      return out;
    });
  const jobOf = async () => {
    const [row] = await asOwner((q) =>
      q(`select outbox_id::text as id from tenant.workflow_schedules where tenant_id = $1::uuid`, [
        t.tenantId,
      ]),
    );
    return String(row?.id);
  };

  it.each([
    ['legacy', 'v2'],
    ['v2', 'legacy'],
  ] as const)(
    'armed under %s, kept under %s while its job is pending, armed again once it is done',
    async (first, second) => {
      // Start from an empty schedule table.
      await arm(first, null);
      expect(await arm(first)).toEqual({ armed: [WORKFLOW], kept: 0, removed: [] });
      const job = await jobOf();
      // The reader of the other flag sees the pending job in the table of the first one: kept.
      expect(await arm(second)).toEqual({ armed: [], kept: 1, removed: [] });
      expect(await jobOf()).toBe(job);
      // The job done (in whichever table holds it): armed anew, with a new job.
      await asOwner((q) =>
        q(
          `with v2 as (update tenant.outbox_v2 set processed_at = now()
                      where tenant_id = $1::uuid and id = $2::uuid returning 1)
         update tenant.outbox set processed_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
          [t.tenantId, job],
        ),
      );
      expect(await arm(second)).toEqual({ armed: [WORKFLOW], kept: 0, removed: [] });
      expect(await jobOf()).not.toBe(job);
      // Removed: the row goes, its job is cancelled in the table that holds it.
      expect(await arm(first, null)).toEqual({ armed: [], kept: 0, removed: [WORKFLOW] });
    },
    60_000,
  );
});

// ---------- the audit rows of the history ----------

describe('the backfill of the record history reads the audit rows of both tables', () => {
  const type = newId();
  let a: TestTenant;
  let b: TestTenant;
  /** The control: the same rows, all in the old table. */
  let control: TestTenant;
  beforeAll(async () => {
    [a, b, control] = await Promise.all([
      createTestTenant(),
      createTestTenant(),
      createTestTenant(),
    ]);
  }, 60_000);
  afterAll(async () => {
    for (const t of [a, b, control]) await purgeTenant(t.tenantId);
  });

  interface Row {
    id: string;
    record: string;
    action: string;
    version: number;
  }
  /** Ids rise with the position; each record has a create and an update. */
  const rows = (): Row[] => {
    const r1 = newId();
    const r2 = newId();
    const out: Row[] = [];
    for (const [record, action, version] of [
      [r1, 'record.create', 1],
      [r2, 'record.create', 1],
      [r1, 'record.update', 2],
      [r2, 'record.update', 2],
      [r1, 'record.delete', 3],
    ] as const) {
      out.push({ id: newId(), record, action, version });
    }
    return out;
  };
  const owner = <R>(tenantId: string, fn: (tx: TenantWriteTx) => Promise<R>) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        const tx = {
          tenantId,
          query: (sql: string, p?: readonly unknown[]) => c.query(sql, p as unknown[]),
        };
        const out = await fn(tx as unknown as TenantWriteTx);
        await c.query('commit');
        return out;
      } catch (error) {
        await c.query('rollback');
        throw error;
      }
    });
  const insert = (tenantId: string, table: 'tenant.audit_log' | 'tenant.audit_log_v2', row: Row) =>
    owner(tenantId, (tx) =>
      tx.query(
        `insert into ${table} (tenant_id, id, action, object_kind, object_id, detail)
         values ($1::uuid, $2::uuid, $3, 'record', $4, $5::jsonb)`,
        [
          tenantId,
          row.id,
          row.action,
          row.record,
          JSON.stringify({ typeId: type, version: row.version, changes: {} }),
        ],
      ),
    );
  const versionsOf = (tenantId: string) =>
    owner(tenantId, async (tx) =>
      (
        await tx.query(
          `select record_id::text as record, version, action from tenant.record_versions
            where tenant_id = $1::uuid order by version, record_id`,
          [tenantId],
        )
      ).map((r) => `${r.version}:${r.action}`),
    );
  /** All pages of the backfill, `limit` rows each; the totals. */
  async function backfillAll(tenantId: string, limit: number) {
    let after: string | null = null;
    let read = 0;
    let written = 0;
    for (let i = 0; i < 20; i++) {
      const page = await owner(tenantId, (tx) =>
        backfillVersionsFromAudit(tx, { afterAuditId: after, limit }),
      );
      read += page.read;
      written += page.written;
      if (page.lastAuditId === null || page.read < limit) break;
      after = page.lastAuditId;
    }
    return { read, written };
  }

  it('gives the history of the rows all in the old table, whichever flag reads, a copied row once', async () => {
    const set = rows();
    for (const row of set) await insert(control.tenantId, 'tenant.audit_log', row);
    // The same rows spread over both tables, the first and the last in both (as the switch copies them),
    // and a row of the other tenant `b` that must not turn up in `a`.
    for (const [i, row] of set.entries()) {
      await insert(a.tenantId, i % 2 === 0 ? 'tenant.audit_log_v2' : 'tenant.audit_log', row);
    }
    for (const i of [0, 4]) await insert(a.tenantId, 'tenant.audit_log', set[i] as Row);
    await insert(b.tenantId, 'tenant.audit_log', {
      ...set[0],
      id: newId(),
      record: newId(),
    } as Row);

    // The old-table control, read page by page under `legacy`.
    useTestLogFlag('legacy');
    const expected = await backfillAll(control.tenantId, 2);
    expect(expected).toEqual({ read: 5, written: 5 });
    const expectedVersions = await versionsOf(control.tenantId);
    expect(expectedVersions).toHaveLength(5);

    // The spread rows, read page by page under `v2`: the same answer.
    useTestLogFlag('v2');
    expect(await backfillAll(a.tenantId, 2)).toEqual(expected);
    expect(await versionsOf(a.tenantId)).toEqual(expectedVersions);
    useTestLogFlag('legacy');
    expect(await backfillAll(a.tenantId, 3)).toEqual({ read: 5, written: 0 });
    expect(await versionsOf(a.tenantId)).toEqual(expectedVersions);
    expect(await versionsOf(b.tenantId)).toEqual([]);
  });

  it('hasAuditAfter sees a row after the id in either table', async () => {
    const set = rows();
    const [first, second, third] = [set[0], set[1], set[2]] as [Row, Row, Row];
    const reader = (tenantId: string, after: string | null) =>
      getTenantDb(tenantId, 'admin').read((tx) => hasAuditAfter(tx, after));
    const c = await createTestTenant();
    try {
      await insert(c.tenantId, 'tenant.audit_log', first);
      await insert(c.tenantId, 'tenant.audit_log_v2', second);
      for (const flag of BOTH) {
        useTestLogFlag(flag);
        expect(await reader(c.tenantId, null)).toBe(true);
        expect(await reader(c.tenantId, first.id)).toBe(true); // the row of the new table
        expect(await reader(c.tenantId, second.id)).toBe(false);
        expect(await reader(c.tenantId, third.id)).toBe(false);
        // The other tenant has none.
        expect(await reader(b.tenantId, first.id)).toBe(false);
      }
      await insert(c.tenantId, 'tenant.audit_log', third);
      for (const flag of BOTH) {
        useTestLogFlag(flag);
        expect(await reader(c.tenantId, second.id)).toBe(true); // the row of the old table
      }
    } finally {
      await purgeTenant(c.tenantId);
    }
  });
});
