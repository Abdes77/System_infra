import type { Actor, Change, TenantWriteTx } from '@erp/db';
import { commitChange, currentDbRole, getTenantDb, InvalidChangeError, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cancelJob, defineJob, enqueueJob, jobEvent } from '../src/index.ts';
import { resetJobs } from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  setDbRole('client');
  resetJobs();
  await closeConnections();
  vi.resetModules();
});

const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });
const jobName = () => `j${newId().replaceAll('-', '')}`;

const change = (apply: (tx: TenantWriteTx) => Promise<unknown>): Change<unknown> => ({
  actor: actor(),
  action: 'test.job',
  object: { kind: 'test', id: newId() },
  authorize: async () => {},
  validate: async () => {},
  apply,
  audit: () => ({}),
  events: () => [{ topic: 'test.job', payload: {} }],
});

interface Row {
  id: string;
  topic: string;
  payload: unknown;
  available_at: Date;
  processed_at: Date | null;
}
interface Pointer {
  outbox_id: string;
  tenant_id: string;
  run_at: Date;
}

describe('enqueueJob and cancelJob', () => {
  let a: TestTenant;
  let b: TestTenant;
  beforeAll(async () => {
    a = await createTestTenant();
    b = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(a.tenantId);
    await purgeTenant(b.tenantId);
  });
  afterEach(() => {
    setDbRole('client');
    resetJobs();
  });

  const outbox = (t: TestTenant, topic: string) =>
    withConn('admin', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = await c.query<Row & Record<string, unknown>>(
        `select id, topic, payload, available_at, processed_at from tenant.outbox where topic = $1`,
        [topic],
      );
      await c.query('rollback');
      return rows;
    });
  const pointers = (t: TestTenant, topic: string) =>
    withConn('dispatch', t.target, (c) =>
      c.query<Pointer & Record<string, unknown>>(
        `select outbox_id, tenant_id, run_at from jobs.due where topic = $1`,
        [topic],
      ),
    );

  it('writes the outbox row and its pointer, with runAt in both times', async () => {
    const name = jobName();
    const runAt = new Date(Date.now() + 3_600_000);
    let id = '';
    await commitChange(
      getTenantDb(a.tenantId),
      change(async (tx) => {
        id = await enqueueJob(tx, name, { n: 1 }, { runAt });
      }),
    );
    const rows = await outbox(a, `job.${name}`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, payload: { n: 1 }, processed_at: null });
    expect(rows[0]?.available_at.getTime()).toBe(runAt.getTime());
    const due = await pointers(a, `job.${name}`);
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ outbox_id: id, tenant_id: a.tenantId });
    expect(due[0]?.run_at.getTime()).toBe(runAt.getTime());
  });

  it('accepts a JobDef and writes a change event made by jobEvent', async () => {
    const name = jobName();
    const def = defineJob({ name, queue: 'bulk', feature: 'core', handler: async () => {} });
    await commitChange(getTenantDb(a.tenantId), {
      ...change(async () => {}),
      events: () => [jobEvent(def, { k: 'v' })],
    });
    expect(await outbox(a, `job.${name}`)).toHaveLength(1);
    expect(await pointers(a, `job.${name}`)).toHaveLength(1);
  });

  it('leaves neither row when the change rolls back', async () => {
    const name = jobName();
    await expect(
      commitChange(
        getTenantDb(a.tenantId),
        change(async (tx) => {
          await enqueueJob(tx, name, { n: 1 });
          throw new Error('rollback');
        }),
      ),
    ).rejects.toThrow('rollback');
    expect(await outbox(a, `job.${name}`)).toHaveLength(0);
    expect(await pointers(a, `job.${name}`)).toHaveLength(0);
  });

  it('refuses a name that does not match the pattern', async () => {
    expect(() => jobEvent('Bad Name', {})).toThrow(InvalidChangeError);
    await expect(
      commitChange(
        getTenantDb(a.tenantId),
        change(async (tx) => {
          await enqueueJob(tx, 'a b', {});
        }),
      ),
    ).rejects.toBeInstanceOf(InvalidChangeError);
  });

  it('refuses a staff. name for the client role and accepts it for admin', async () => {
    expect(currentDbRole()).toBe('client');
    expect(() => jobEvent('staff.x', {})).toThrow(InvalidChangeError);
    await expect(
      commitChange(
        getTenantDb(a.tenantId),
        change(async (tx) => {
          await enqueueJob(tx, 'staff.x', {});
        }),
      ),
    ).rejects.toBeInstanceOf(InvalidChangeError);
    setDbRole('admin');
    try {
      expect(jobEvent('staff.x', { n: 1 })).toEqual({
        topic: 'job.staff.x',
        payload: { n: 1 },
        availableAt: undefined,
      });
      const name = `staff.${jobName()}`;
      await commitChange(
        getTenantDb(a.tenantId),
        change(async (tx) => {
          await enqueueJob(tx, name, { n: 2 });
        }),
      );
      expect(await outbox(a, `job.${name}`)).toHaveLength(1);
    } finally {
      setDbRole('client');
    }
  });

  it('cancelJob marks only the row of its own tenant', async () => {
    const name = jobName();
    const ids: Record<string, string> = {};
    for (const t of [a, b]) {
      await commitChange(
        getTenantDb(t.tenantId),
        change(async (tx) => {
          ids[t.tenantId] = await enqueueJob(tx, name, {});
        }),
      );
    }
    // Tenant b names the row of tenant a: nothing changes for either.
    await commitChange(
      getTenantDb(b.tenantId),
      change((tx) => cancelJob(tx, ids[a.tenantId] as string)),
    );
    expect((await outbox(a, `job.${name}`))[0]?.processed_at).toBeNull();
    expect((await outbox(b, `job.${name}`))[0]?.processed_at).toBeNull();
    await commitChange(
      getTenantDb(a.tenantId),
      change((tx) => cancelJob(tx, ids[a.tenantId] as string)),
    );
    expect((await outbox(a, `job.${name}`))[0]?.processed_at).toBeInstanceOf(Date);
    expect((await outbox(b, `job.${name}`))[0]?.processed_at).toBeNull();
  });
});
