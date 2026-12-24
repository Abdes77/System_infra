// The step `recheck` of the hourly job (TAB3S05): the cases of both homes for a tenant, how many
// statements a tenant with 1,000 tests costs, the time of the step, and what the audit log says.
import { getTenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant, tenantDatabases } from '@erp/db/testing';
import { readTenantTest, reportTouch, stopTenantTest, type TestRow } from '@erp/server/experiments';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { policySeamForTests } from '../../src/experiments/policy.ts';
import { recheckStep } from '../../src/experiments/steps/recheck.ts';
import { tenantTick } from '../../src/experiments/tenant-tick.ts';
import { dbFaults } from './faulty-db.ts';
import { jobContext } from './job-context.ts';
import { asTenantOwner, copyTest, deleteIndexRows, indexOf, plantTest } from './planted-tests.ts';
import { forgetPricedKinds, priced, pricedKind, saveList, touchesOf } from './priced-kinds.ts';
import { tellRecheck, touchOfC } from './recheck-cases.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('./faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});

const SYSTEM = { userId: null, staffId: null, requestId: 'recheck' };
const STOPPED = { outcome: 'stopped', code: 'by_hand' } as const;
const CHEAP = { price: 700 };
const tenants: TestTenant[] = [];
let t: TestTenant;

beforeEach(async () => {
  // Every other one in the last tenant database.
  const last = tenants.length % 2 === 1 ? tenantDatabases().at(-1)?.id : undefined;
  t = await createTestTenant(last === undefined ? {} : { database: last });
  tenants.push(t);
});
afterAll(async () => {
  const ids = tenants.map(({ tenantId }) => tenantId);
  await forgetPricedKinds();
  await deleteIndexRows(ids);
  for (const id of ids) await purgeTenant(id);
});

const db = () => getTenantDb(t.tenantId);
const read = async (id: string) => (await readTenantTest(db(), id)) as TestRow;

describe('the step of a tenant', () => {
  tellRecheck(() => ({
    scope: 'tenant',
    plant: (over) => plantTest(t, over),
    read,
    events: (id) =>
      asTenantOwner(
        t,
        `select event, origin, detail from tenant.experiment_events
          where tenant_id = $1::uuid and test_id = $2::uuid and event <> 'created'
          order by (detail ->> 'rev')::int`,
        [t.tenantId, id],
      ),
    run: async (_kinds, now = new Date()) => {
      const { ctx } = jobContext(t.tenantId);
      return recheckStep()
        .run(ctx, now)
        .then(
          () => ({ failed: false }),
          () => ({ failed: true }),
        );
    },
    stop: (id) => stopTenantTest(db(), SYSTEM, id, STOPPED),
    touch: (test) =>
      reportTouch({ scope: 'tenant', db: db() }, touchOfC(test, 'tenant'), new Date()),
    killed: async (fn) => {
      dbFaults.killing = true;
      try {
        await fn();
      } finally {
        dbFaults.killing = false;
      }
    },
  }));
});

describe('its cost', () => {
  it('one statement when no test has an old revision, three more for 3 old ones of 1,000', async () => {
    const kind = pricedKind('tenant');
    const limitsRev = await saveList(kind, { price_floor: 500 });
    await saveList(kind, { price_floor: 800 });
    const versions = priced({}, CHEAP);
    const first = await plantTest(t, { kind, versions, limitsRev: limitsRev + 1 });
    await copyTest(t, first, 996);

    let reads = 0;
    const undo = policySeamForTests({
      policy: async (key) => {
        reads += 1;
        const { platformApi } = await import('@erp/db');
        return platformApi().experiment_policy(key);
      },
    });
    try {
      const idle = jobContext(t.tenantId);
      expect(await recheckStep().run(idle.ctx, new Date())).toEqual({ again: false });
      expect(idle.statements).toHaveLength(1);
      expect(reads).toBe(1);

      for (let i = 0; i < 3; i += 1) await plantTest(t, { kind, versions, limitsRev });
      let commits = 0;
      const { ctx, statements } = jobContext(t.tenantId);
      const commit: typeof ctx.commit = (change) => {
        commits += 1;
        return ctx.commit(change);
      };
      expect(await recheckStep().run({ ...ctx, commit }, new Date())).toEqual({ again: false });
      expect(statements).toHaveLength(4);
      expect([commits, reads]).toEqual([3, 2]);
    } finally {
      undo();
    }
    const [left] = await asTenantOwner(
      t,
      `select count(*)::int as n from tenant.experiments
        where tenant_id = $1::uuid and limits_rev = $2::int`,
      [t.tenantId, limitsRev],
    );
    expect(left).toEqual({ n: 0 });
  });

  it('begins no test when its time is up, and asks for another run only after it did something', async () => {
    let at = 0;
    const kind = pricedKind('tenant', {
      facts: async (_read, { content }) => {
        at += 1;
        await new Promise((r) => setTimeout(r, 60));
        return content as Record<string, number>;
      },
    });
    const limitsRev = await saveList(kind, {});
    await copyTest(t, await plantTest(t, { kind, versions: priced({}, {}), limitsRev }), 20);
    await saveList(kind, { price_floor: 500 });
    const { ctx } = jobContext(t.tenantId);
    expect(await recheckStep({ forMs: 200 }).run(ctx, new Date())).toEqual({ again: true });
    expect(at).toBeLessThan(20);
    const over = { ...ctx, signal: AbortSignal.abort() };
    expect(await recheckStep().run(over, new Date())).toEqual({ again: false });
  });
});

describe('beside the other steps', () => {
  it('drops the version also when the platform takes no index row, and leaves codes only', async () => {
    const kind = pricedKind('tenant');
    const limitsRev = await saveList(kind, { price_floor: 500 });
    // The third version stays: without a challenger the figures of the same run would end the test.
    const id = await plantTest(t, { kind, limitsRev, versions: priced({}, CHEAP, {}) });
    await saveList(kind, { price_floor: 800 });
    dbFaults.indexPut = async () => {
      throw new Error('the platform is away');
    };
    try {
      await expect(tenantTick(jobContext(t.tenantId).ctx)).rejects.toThrow('the platform is away');
    } finally {
      dbFaults.indexPut = null;
    }
    expect((await read(id)).versions[1]?.dropCode).toBe('price_floor');
    const audits = await asTenantOwner(
      t,
      `select action, object_id, detail from (
         select id, action, object_id, detail from tenant.audit_log where tenant_id = $1::uuid
         union all select id, action, object_id, detail from tenant.audit_log_v2
          where tenant_id = $1::uuid) a
        where action like 'experiments.%' order by id`,
      [t.tenantId],
    );
    expect(audits).toEqual([
      // The step `figures` runs before.
      {
        action: 'experiments.verdict',
        object_id: id,
        detail: { state: 'too_early', winner: null },
      },
      {
        action: 'experiments.recheck',
        object_id: id,
        detail: { rev: 4, limitsRev: limitsRev + 1, dropped: ['b'], state: 'running' },
      },
      // The step `watch` of the same run confirmed what was checked.
      { action: 'experiments.confirm', object_id: t.tenantId, detail: { confirmed: 1 } },
    ]);
    await tenantTick(jobContext(t.tenantId).ctx);
    expect((await indexOf(t.tenantId))[id]).toEqual({ state: 'running', outcome: null, rev: 4 });
    expect(await touchesOf(kind)).toEqual([]);
  });
});
