// Isolation inputs of `finance.*` (docs/design/part-15.md R1), used by the generated suite of the
// tenant API (isolation/procedures.test.ts); the hand-written cases are in isolation/part-15.test.ts
// and isolation/part-15-documents.test.ts.
// The entity of the world has no country, so `prepare` puts A's in Sweden and applies the shipped
// pack, as `money.packs.apply` does; both can run again. The first apply writes the tax settings as
// version 1, which is what the one valid `settings.set` expects. The registration of the world
// (`taxRegistrationId`) is a Swedish `vat` one: `create` makes another of Germany, and `remove`,
// last of the registrations, makes one of its own and puts its id in place of A's. The VAT number
// is one the fixture adapter calls valid; it never says that of a Swedish number. The provider
// account belongs to the US entity of the world (`usEntityId`), which has a pack only once applied;
// the one valid `taxProvider.set` is its first, so it expects version 0.
//
// `finance.periods.*` (4.4): each change works on an area of its own and `prepare` puts that area in
// the state its valid call needs, so the call holds on every run and in any order.
import type { PrepareCall, ProcedureInputs, TenantIds } from './types.ts';

const VAT_NUMBER = 'DE123456788';

/** A call of `prepare` that must be answered; its output (`callAs` gives it beside the status). */
async function answered(call: PrepareCall, path: string, input: unknown): Promise<unknown> {
  const res = (await call(path, input)) as { status: number; data?: unknown };
  if (res.status !== 200) {
    throw new Error(`${path} answered ${res.status}: ${JSON.stringify(res.data)}`);
  }
  return res.data;
}

/** Puts the tenant's entity in Sweden with the shipped pack; both calls can run again. */
export async function withPack(call: PrepareCall, t: TenantIds): Promise<void> {
  await answered(call, 'money.entities.update', {
    id: t.entityId,
    expectedVersion: t.entityVersion,
    patch: { country: 'SE' },
  });
  await answered(call, 'money.packs.apply', { legalEntityId: t.entityId });
}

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

async function lockOf(call: PrepareCall, t: TenantIds, area: string): Promise<Lock | undefined> {
  const { locks } = (await answered(call, 'finance.periods.list', undefined)) as { locks: Lock[] };
  return locks.find((l) => l.legalEntityId === t.entityId && l.area === area);
}

/** The US entity's pack; a repeated call changes nothing. */
async function withUsPack(call: PrepareCall, t: TenantIds): Promise<void> {
  await answered(call, 'money.packs.apply', { legalEntityId: t.usEntityId });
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
      await answered(call, 'finance.periods.reopen', {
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
        lock = (await answered(call, 'finance.periods.lock', {
          legalEntityId: t.entityId,
          area: 'inventory',
          through: MONTH,
        })) as Lock;
      }
      reopenVersions.set(t.tenantId, lock.version);
    },
  },
  'finance.tax.codes.list': {
    input: (t) => ({ legalEntityId: t.entityId, day: '2026-07-01' }),
    swap: { entityId: 'entityId' },
    prepare: withPack,
  },
  'finance.tax.settings.get': {
    input: (t) => ({ legalEntityId: t.entityId }),
    swap: { entityId: 'entityId' },
    prepare: withPack,
  },
  'finance.tax.settings.set': {
    input: (t) => ({ legalEntityId: t.entityId, expectedVersion: 1, offeredCodes: [] }),
    swap: { entityId: 'entityId' },
    prepare: withPack,
  },
  'finance.tax.registrations.list': {
    input: (t) => ({ legalEntityId: t.entityId }),
    swap: { entityId: 'entityId' },
    prepare: withPack,
  },
  'finance.tax.registrations.create': {
    input: (t) => ({
      legalEntityId: t.entityId,
      country: 'DE',
      scheme: 'vat',
      vatNumber: VAT_NUMBER,
      validFrom: '2026-01-01',
    }),
    swap: { entityId: 'entityId' },
    prepare: withPack,
  },
  'finance.tax.registrations.update': {
    input: (t) => ({
      id: t.taxRegistrationId,
      expectedVersion: 1,
      patch: { validTo: '2030-12-31' },
    }),
    swap: { taxRegistrationId: 'taxRegistrationId' },
    prepare: withPack,
  },
  'finance.tax.registrations.remove': {
    input: (t) => ({ id: t.taxRegistrationId }),
    swap: { taxRegistrationId: 'taxRegistrationId' },
    prepare: async (call, t) => {
      await withPack(call, t);
      const made = await answered(call, 'finance.tax.registrations.create', {
        legalEntityId: t.entityId,
        country: 'FR',
        scheme: 'oss',
        validFrom: '2026-01-01',
      });
      t.taxRegistrationId = (made as { id: string }).id;
    },
  },
  'finance.taxProvider.get': {
    input: (t) => ({ legalEntityId: t.usEntityId }),
    swap: { usEntityId: 'usEntityId' },
    prepare: withUsPack,
  },
  'finance.taxProvider.set': {
    input: (t) => ({
      legalEntityId: t.usEntityId,
      accountRef: 'acct_1K1isolation0001',
      expectedVersion: 0,
    }),
    swap: { usEntityId: 'usEntityId' },
    prepare: withUsPack,
  },
  'finance.vat.check': {
    input: (t) => ({ vatNumber: VAT_NUMBER, legalEntityId: t.entityId }),
    swap: { entityId: 'entityId' },
    prepare: withPack,
  },
  'finance.vat.history': { input: () => ({ vatNumber: VAT_NUMBER }), swap: {} },
};
