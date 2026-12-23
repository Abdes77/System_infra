// Isolation inputs of `finance.periods.*` (docs/design/part-15.md 4.4), for the generated suite of
// the tenant API (isolation/procedures.test.ts): the tenant's own company, with tenant B's id in its
// place. Each change works on an area of its own and `prepare` puts that area in the state its
// valid call needs, so the call holds on every run and in any order.
import type { PrepareCall, ProcedureInputs, TenantIds } from './types.ts';

const EARLIER = '2024-11-30';
const MONTH = '2024-12-31';

interface Lock {
  legalEntityId: string;
  area: string;
  lockedThrough: string;
  version: number;
}

/** The version `prepare` left on the lock `finance.periods.reopen` moves, per tenant. */
const reopenVersions = new Map<string, number>();

async function must(call: PrepareCall, path: string, input: unknown): Promise<unknown> {
  const res = (await call(path, input)) as { status: number; data?: unknown };
  if (res.status !== 200) throw new Error(`${path} answered ${res.status}`);
  return res.data;
}

async function lockOf(call: PrepareCall, t: TenantIds, area: string): Promise<Lock | undefined> {
  const { locks } = (await must(call, 'finance.periods.list', undefined)) as { locks: Lock[] };
  return locks.find((l) => l.legalEntityId === t.entityId && l.area === area);
}

export const procedures: ProcedureInputs = {
  'finance.periods.list': {
    input: (t) => ({ legalEntityId: t.entityId }),
    swap: { entityId: 'entityId' },
  },
  'finance.periods.lock': {
    input: (t) => ({ legalEntityId: t.entityId, area: 'purchases', through: MONTH }),
    swap: { entityId: 'entityId' },
    // A lock only moves forward: one an earlier call left is moved back first.
    prepare: async (call, t) => {
      const lock = await lockOf(call, t, 'purchases');
      if (!lock || lock.lockedThrough < MONTH) return;
      await must(call, 'finance.periods.reopen', {
        legalEntityId: t.entityId,
        area: 'purchases',
        through: EARLIER,
        reason: 'k1',
        expectedVersion: lock.version,
      });
    },
  },
  'finance.periods.reopen': {
    input: (t) => ({
      legalEntityId: t.entityId,
      area: 'inventory',
      through: EARLIER,
      reason: 'k1',
      expectedVersion: reopenVersions.get(t.tenantId) ?? 1,
    }),
    swap: { entityId: 'entityId' },
    prepare: async (call, t) => {
      let lock = await lockOf(call, t, 'inventory');
      if (!lock || lock.lockedThrough <= EARLIER) {
        lock = (await must(call, 'finance.periods.lock', {
          legalEntityId: t.entityId,
          area: 'inventory',
          through: MONTH,
        })) as Lock;
      }
      reopenVersions.set(t.tenantId, lock.version);
    },
  },
};
