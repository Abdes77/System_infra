// `tenants.export` and `tenants.delete` ask for an operation and wait for its row; a pass of the staff tasks, the
// tick or another host works on it (T12HS09b). The tenants are in a database that only `erp_ops` reaches, so a
// request that opened one itself would fail. What an export and a deletion do is in `test/lifecycle`, the
// log row of an export in `lifecycle/export-log.test.ts`, the advertising money in `asked-advertising.test.ts`.
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import { createExportRunner } from '../../src/lifecycle/export.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { procedures } from '../../src/procedures/index.ts';
import type { StaffTasksSummary } from '../../src/staff-tasks/runner.ts';
import { passHere, startPassesBy } from '../../src/staff-tasks/start.ts';
import { setStaffTenantAccessForTests } from '../../src/tenant-access.ts';
import { stubStores } from '../lifecycle/delete-support.ts';
import { lines, makeTasks, type Tasks, WORLD_MS } from '../staff-tasks/tasks.ts';

/** Whether a deletion holds for the tenant's own names, as in production. */
const holds = vi.hoisted(() => ({ names: false }));
vi.mock('../../src/lifecycle/names.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lifecycle/names.ts')>()),
  releasesNames: () => holds.names,
}));

const CASE_MS = 90_000;
/** Far below the 8 seconds a request waits at most. */
const SOON_MS = 6_000;
let t: Tasks;
let owner = '';
let call: ReturnType<Tasks['app']>;

beforeAll(async () => {
  t = await makeTasks('B');
  owner = await t.staff();
  call = t.app({ router: procedures });
  stubStores();
}, WORLD_MS);
beforeEach(async () => {
  lines();
  await t.clear();
  await t.sql('delete from platform.tenant_operations');
  holds.names = false;
  setStaffTenantAccessForTests(null);
  vi.useRealTimers();
  startPassesBy(passHere);
  t.be(true);
});
afterAll(async () => {
  startPassesBy(passHere);
  await t?.drop();
}, WORLD_MS);

/** A tenant of `b`, closed unless `active`, with its two calls. */
async function tenant(status: 'closed' | 'active' = 'closed') {
  const tenantId = await t.tenant('b');
  if (status === 'closed') {
    await t.sql(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [tenantId],
    );
  }
  const [row] = await t.sql('select subdomain from platform.tenants where id = $1::uuid', [
    tenantId,
  ]);
  t.be(true);
  return {
    tenantId,
    remove: () =>
      call(owner, 'tenants.delete', { tenantId, confirmSubdomain: row?.subdomain } as never),
    archive: () => call(owner, 'tenants.export', { tenantId } as never),
  };
}
const operations = (tenantId: string) =>
  t.sql(
    `select id::text as id, kind, state, requested_by::text as by, attempts, error_code as code,
            progress->>'waitingFor' as waits, lease_until > now() as held
       from platform.tenant_operations where tenant_id = $1::uuid order by created_at, id`,
    [tenantId],
  );
const exists = async (tenantId: string) =>
  (await t.sql('select 1 from platform.tenants where id = $1::uuid', [tenantId])).length === 1;
const audited = async (tenantId: string, action = 'tenants.delete') =>
  (await t.audits(`tenant:${tenantId}`)).filter((r) => r.action === action).map((r) => r.detail);
const conflict = (reason: string) => ({
  status: 409,
  data: { code: 'CONFLICT', data: { reason } },
});
const due = (id: string) =>
  t.sql(
    `update platform.tenant_operations set not_before = now() - interval '1 second', lease_until = null
      where id = $1::uuid`,
    [id],
  );
/** One tick of the scheduled loop over these tenants, with the runners of the product. */
const tick = (...tenantIds: string[]) =>
  runLifecycleTick({
    budgetMs: 60_000,
    seams: { cursorPrefix: newId(), tenantIds, hourly: {}, perTick: [] },
  });
async function timed<T>(work: () => Promise<T>): Promise<{ answer: T; ms: number }> {
  const from = performance.now();
  const answer = await work();
  return { answer, ms: performance.now() - from };
}
/** An open refund of a payment of the tenant; what ends it. */
async function openRefund(tenantId: string): Promise<() => Promise<unknown>> {
  const [account, payment, refund] = [`acct_${newId().slice(-12)}`, newId(), newId()];
  await t.sql(
    `insert into platform.payment_accounts (account_id, tenant_id, provider, state, checked_at)
     values ($1, $2::uuid, 'stripe', 'ready', now())`,
    [account, tenantId],
  );
  await t.world.owner(
    'b',
    `insert into tenant.payments
       (tenant_id, id, purpose, reference_id, command_id, amount_minor, currency, lines,
        automatic_tax, success_url, cancel_url, account_id, pay_token_hash, pay_until, state)
     values ($1::uuid, $2::uuid, 'test', 'order-1', $3::uuid, 1000, 'EUR',
             '[{"name":"A thing","quantity":1,"unitMinor":1000}]', false,
             'https://shop.example.test/ok', 'https://shop.example.test/no', $4, repeat('a', 64),
             now() + interval '1 day', 'started')`,
    [tenantId, payment, newId(), account],
    tenantId,
  );
  await t.world.owner(
    'b',
    `insert into tenant.payment_refunds (tenant_id, id, payment_id, command_id, amount_minor, state)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 100, 'asked')`,
    [tenantId, refund, payment, newId()],
    tenantId,
  );
  return () =>
    t.world.owner(
      'b',
      `update tenant.payment_refunds set state = 'failed', error_code = 'test'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tenantId, refund],
      tenantId,
    );
}

describe('a pass answers the request', () => {
  it(
    'an export and a deletion end in it, where only erp_ops reaches the tenant',
    async () => {
      const { tenantId, archive, remove } = await tenant();
      const exported = await archive();
      expect(exported.status, JSON.stringify(exported.data)).toBe(200);
      const [operation] = await operations(tenantId);
      expect(operation).toMatchObject({ kind: 'export', state: 'done', by: owner });
      expect(exported.data).toEqual({ operationId: operation?.id });
      expect((await t.log(tenantId)).filter((r) => r.action === 'staff_access.export')).toEqual([
        {
          action: 'staff_access.export',
          staff: owner,
          detail: { procedure: 'tenants.export', staffName: expect.any(String) },
        },
      ]);

      const deleted = await remove();
      expect(deleted, JSON.stringify(deleted.data)).toMatchObject({
        status: 200,
        data: { deleted: true },
      });
      expect(await exists(tenantId)).toBe(false);
      expect(await audited(tenantId)).toMatchObject([{ deleted: true, postedDocuments: 0 }]);
    },
    CASE_MS,
  );

  it(
    'nobody works on it: after 8 seconds the operation stands, and the tick ends it',
    async () => {
      const one = await tenant('active');
      const other = await tenant();
      // The count of the posted documents comes from a pass too, which takes no operation here.
      startPassesBy(() => void t.pass({ asked: false }));
      const [exported, deleted] = await Promise.all([timed(one.archive), timed(other.remove)]);
      for (const { answer, ms } of [exported, deleted]) {
        expect(answer.status, JSON.stringify(answer.data)).toBe(200);
        expect(ms).toBeGreaterThan(7_500);
      }
      const [operation] = await operations(other.tenantId);
      expect(deleted.answer.data).toEqual({ deleted: false, operationId: operation?.id });
      expect(await audited(other.tenantId)).toMatchObject([{ deleted: false }]);
      expect((await operations(one.tenantId))[0]).toMatchObject({ state: 'queued' });
      for (const { tenantId } of [one, other]) {
        expect((await tick(tenantId)).operation?.outcome).toBe('done');
      }
      expect(await exists(other.tenantId)).toBe(false);
    },
    CASE_MS,
  );

  it(
    'what nobody of the staff asked for is left to the tick, and so is a database not reached here',
    async () => {
      const automatic = await tenant('active');
      await createOperation(automatic.tenantId, 'export');
      const far = await tenant('active');
      await createOperation(far.tenantId, 'export', { requestedBy: owner });
      t.be(false);
      expect(await t.pass()).toEqual({ tasks: {}, errors: {}, unreached: ['b'] });
      t.be(true);
      expect(await t.pass()).toEqual({
        tasks: {},
        errors: {},
        operations: { slices: { done: 1 }, errors: {} },
      });
      expect(await operations(automatic.tenantId)).toMatchObject([{ state: 'queued' }]);
      expect(await operations(far.tenantId)).toMatchObject([{ state: 'done', attempts: 1 }]);
    },
    CASE_MS,
  );

  it(
    'one that fails is tried again by its own rules, not by the same pass, and answered at once',
    async () => {
      const { tenantId, archive } = await tenant('active');
      const runners = {
        export: createExportRunner({
          afterAppend: () => {
            throw new Error('the disk is full');
          },
        }),
      };
      startPassesBy(() => void t.pass({ asked: { runners } }));
      const { answer, ms } = await timed(archive);
      expect(answer.status).toBe(200);
      expect(ms).toBeLessThan(SOON_MS);
      expect(await operations(tenantId)).toMatchObject([
        { state: 'running', attempts: 1, code: 'Error', held: true },
      ]);
    },
    CASE_MS,
  );

  it(
    'a deletion interrupted between two batches goes on by the tick and ends once',
    async () => {
      const { tenantId, remove } = await tenant();
      let phases = 0;
      const dies = createDeleteRunner({
        batchSize: 1,
        afterPhase: (next) => {
          if (next === 'purge' && phases++ === 0) throw new Error('died');
        },
      });
      startPassesBy(() => void t.pass({ asked: { runners: { delete: dies } } }));
      const res = await remove();
      const [operation] = await operations(tenantId);
      expect(res.data).toEqual({ deleted: false, operationId: operation?.id });
      expect(operation).toMatchObject({ state: 'running', attempts: 1 });
      expect(await exists(tenantId)).toBe(true);
      await due(String(operation?.id));
      expect((await tick(tenantId)).operation).toEqual({ kind: 'delete', outcome: 'done' });
      expect((await t.pass()).operations).toBeUndefined();
      expect(await audited(tenantId, 'lifecycle.delete')).toHaveLength(1);
      expect(
        await t.sql('select 1 from platform.deletion_certificates where tenant_id = $1::uuid', [
          tenantId,
        ]),
      ).toHaveLength(1);
    },
    CASE_MS,
  );
});

it(
  'the clocks of two hosts do not matter: one that is ahead asks, one that is behind works on it',
  async () => {
    const { tenantId, remove } = await tenant();
    const now = Date.now();
    const clock = (minutes: number) =>
      vi.useFakeTimers({ toFake: ['Date'], now: now + minutes * 60_000 });
    startPassesBy(() => {
      clock(-3);
      void t.pass();
    });
    clock(3);
    try {
      const { answer, ms } = await timed(remove);
      expect(answer, JSON.stringify(answer.data)).toMatchObject({
        status: 200,
        data: { deleted: true },
      });
      expect(ms).toBeLessThan(SOON_MS);
    } finally {
      vi.useRealTimers();
    }
    const [times] = await t.sql(
      `select not_before between now() - interval '1 minute' and now() as asked,
              started_at between now() - interval '1 minute' and now() as begun
         from platform.tenant_operations where tenant_id = $1::uuid`,
      [tenantId],
    );
    expect(times).toEqual({ asked: true, begun: true });
  },
  CASE_MS,
);

it(
  'the cleanup that an operation of staff still owes is run by a pass, an automatic one is the tick’s',
  async () => {
    const { tenantId } = await tenant('active');
    const ended = (kind: string, by: string | null) =>
      t.sql(
        `insert into platform.tenant_operations
           (id, tenant_id, kind, state, requested_by, finished_at, lease_until)
         values ($1::uuid, $2::uuid, $3, 'cancelled', $4::uuid, now(), now() - interval '1 second')`,
        [newId(), tenantId, kind, by],
      );
    await ended('delete', null);
    await ended('export', owner);
    expect(await t.pass()).toEqual({
      tasks: {},
      errors: {},
      operations: { slices: {}, cleanup: { kind: 'export' }, errors: {} },
    });
    expect(await t.pass()).toEqual({ tasks: {}, errors: {} });
    const left = await t.sql(
      'select kind from platform.tenant_operations where lease_until is not null',
    );
    expect(left).toEqual([{ kind: 'delete' }]);
  },
  CASE_MS,
);

describe('an export that cannot begin yet is answered at once, with its operation', () => {
  /** What the request is answered, and how the operation stands then. */
  async function answered(tenantId: string, archive: () => Promise<unknown>) {
    const { answer, ms } = await timed(archive);
    const [operation] = await operations(tenantId);
    expect(answer).toMatchObject({ status: 200, data: { operationId: operation?.id } });
    expect(ms).toBeLessThan(SOON_MS);
    expect(await audited(tenantId, 'tenants.export')).toMatchObject([
      { operationId: operation?.id },
    ]);
    expect((await t.log(tenantId)).map((r) => r.action)).not.toContain('staff_access.export');
    return operation;
  }

  it(
    'while its log row cannot be written, or the workspace is being moved: tried again',
    async () => {
      const one = await tenant('active');
      setStaffTenantAccessForTests({ write: () => Promise.reject(new Error('no row')) });
      expect(await answered(one.tenantId, one.archive)).toMatchObject({
        ...{ state: 'running', attempts: 1, code: 'Error', held: true },
      });
      setStaffTenantAccessForTests(null);
      const moved = await tenant('active');
      await t.world.owner('b', `select hosting.set_state($1::uuid, 'read_only', null)`, [
        moved.tenantId,
      ]);
      const operation = await answered(moved.tenantId, moved.archive);
      expect(operation).toMatchObject({ state: 'running', attempts: 1, held: true });
      await t.world.owner('b', `select hosting.set_state($1::uuid, 'active', null)`, [
        moved.tenantId,
      ]);
      await due(String(operation?.id));
      expect((await t.pass()).operations?.slices).toEqual({ done: 1 });
    },
    CASE_MS,
  );

  it(
    'while a restore that began since is open: it waits',
    async () => {
      const { tenantId, archive } = await tenant('active');
      const begun = async () => {
        const [preview, run] = [newId(), newId()];
        await t.sql(
          `insert into platform.tenant_restore_runs
             (id, tenant_id, at, dry_run, preview_id, reason, requested_by, via, state)
           values ($1::uuid, $3::uuid, now(), true, null, 'test', $4::uuid, 'api', 'done'),
                  ($2::uuid, $3::uuid, now(), false, $1::uuid, 'test', $4::uuid, 'api', 'counting')`,
          [preview, run, tenantId, owner],
        );
      };
      startPassesBy(() => void begun().then(() => t.pass()));
      expect(await answered(tenantId, archive)).toMatchObject({ state: 'queued', attempts: 0 });
    },
    CASE_MS,
  );
});

describe('a deletion that waits', () => {
  it(
    'for a refund: answered as soon as its row waits; after the refund the tick deletes it',
    async () => {
      const { tenantId, remove } = await tenant();
      const ends = await openRefund(tenantId);
      const { answer, ms } = await timed(remove);
      const [operation] = await operations(tenantId);
      expect(answer, JSON.stringify(answer.data)).toMatchObject({ status: 200 });
      expect(answer.data).toEqual({ deleted: false, operationId: operation?.id });
      expect(ms).toBeLessThan(SOON_MS);
      expect(operation).toMatchObject({ state: 'queued', waits: 'refunds' });
      expect(await audited(tenantId)).toMatchObject([{ deleted: false }]);
      await ends();
      await due(String(operation?.id));
      expect((await tick(tenantId)).operation).toEqual({ kind: 'delete', outcome: 'done' });
      expect(await exists(tenantId)).toBe(false);
    },
    CASE_MS,
  );

  it(
    'for an export that runs: answered as soon as its row waits, though it names nothing',
    async () => {
      const { tenantId, remove } = await tenant();
      await t.sql(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, lease_until)
         values ($1::uuid, $2::uuid, 'export', 'running', now() + interval '1 day')`,
        [newId(), tenantId],
      );
      const { answer, ms } = await timed(remove);
      expect(answer).toMatchObject({ status: 200, data: { deleted: false } });
      expect(ms).toBeLessThan(SOON_MS);
      expect((await operations(tenantId))[1]).toMatchObject({ state: 'queued', waits: null });
    },
    CASE_MS,
  );

  it(
    'for its own names: answered at once, another due one ends in the same pass, and it ends when they are gone',
    async () => {
      holds.names = true;
      const { tenantId, remove } = await tenant();
      await t.sql(
        `insert into platform.tenant_domains (hostname, tenant_id, kind, status, requested_at)
         values ($1, $2::uuid, 'custom', 'active', now() - interval '1 hour')`,
        [`${newId()}.example.test`, tenantId],
      );
      const passes: Promise<StaffTasksSummary>[] = [];
      startPassesBy(() => void passes.push(t.pass()));
      const { answer, ms } = await timed(remove);
      const [operation] = await operations(tenantId);
      expect(answer, JSON.stringify(answer.data)).toMatchObject({ status: 200 });
      expect(answer.data).toEqual({ deleted: false, operationId: operation?.id });
      expect(ms).toBeLessThan(SOON_MS);
      expect(operation).toMatchObject({ state: 'running', waits: 'names', attempts: 0 });
      expect(await audited(tenantId)).toMatchObject([{ deleted: false }]);
      await Promise.all(passes);

      // It is looked at first, and the pass goes on with the next one.
      const next = await tenant();
      const second = await createOperation(next.tenantId, 'delete', {
        requestedBy: owner,
        notBefore: new Date(Date.now() - 1_000),
      });
      await due(String(operation?.id));
      await t.sql(
        `update platform.tenant_operations set checkpoint_at = now() - interval '1 hour'
          where id = $1::uuid`,
        [operation?.id],
      );
      const { slices } = (await t.pass()).operations ?? {};
      expect(slices).toMatchObject({ holding: 1, done: 1 });
      expect(await operations(next.tenantId)).toMatchObject([{ id: second.id, state: 'done' }]);
      expect((await operations(tenantId))[0]).toMatchObject({ state: 'running', held: true });

      await t.sql('delete from platform.tenant_domains where tenant_id = $1::uuid', [tenantId]);
      await due(String(operation?.id));
      expect((await tick(tenantId)).operation?.outcome).toBe('done');
      expect(await exists(tenantId)).toBe(false);
    },
    CASE_MS,
  );
});

describe('nothing is made', () => {
  const made = async (tenantId: string) => ({
    operations: await operations(tenantId),
    tasks: await t.taskIds(),
    log: (await t.log(tenantId)).length,
  });

  it(
    'where no host reaches the database: background_off for both; a deletion that waits stays as it is',
    async () => {
      const { tenantId, remove, archive } = await tenant();
      const before = await made(tenantId);
      t.be(false);
      await t.sql('delete from platform.staff_reach_use');
      expect(await archive()).toMatchObject(conflict('background_off'));
      expect(await remove()).toMatchObject(conflict('background_off'));
      expect(await made(tenantId)).toEqual(before);
      const waiting = await createOperation(tenantId, 'delete', {
        notBefore: new Date(Date.now() + 86_400_000),
      });
      expect(await remove()).toMatchObject(conflict('background_off'));
      expect(await operations(tenantId)).toMatchObject([
        { id: waiting.id, state: 'queued', by: null },
      ]);
    },
    CASE_MS,
  );

  it(
    'for a tenant that another region serves: other_region for both, and no database is opened',
    async () => {
      const { tenantId, remove, archive } = await tenant();
      await t.sql(`update platform.tenants set region = 'na' where id = $1::uuid`, [tenantId]);
      const before = await made(tenantId);
      // No host reaches it either, and that is not what is said: nobody asked.
      t.be(false);
      await t.sql('delete from platform.staff_reach_use');
      expect(await archive()).toMatchObject(conflict('other_region'));
      expect(await remove()).toMatchObject(conflict('other_region'));
      expect(await made(tenantId)).toEqual(before);
    },
    CASE_MS,
  );
});

it(
  'an export of a tenant that its own deletion closed for good is refused as before, and nothing is read',
  async () => {
    const { tenantId, archive } = await tenant();
    await t.world.owner('b', `select hosting.set_state($1::uuid, 'read_only', null)`, [tenantId]);
    await t.sql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
       values ($1::uuid, $2::uuid, 'delete', 'failed', '{"phase": "purge"}')`,
      [newId(), tenantId],
    );
    expect(await archive()).toMatchObject(conflict('deletion_begun'));
    expect((await operations(tenantId))[1]).toMatchObject({
      kind: 'export',
      state: 'failed',
      code: 'deletion_begun',
    });
    expect((await t.log(tenantId)).map((r) => r.action)).not.toContain('staff_access.export');
  },
  CASE_MS,
);
