// Isolation inputs of `finance.*` (docs/design/part-15.md R1), used by the generated suite of the
// tenant API (isolation/procedures.test.ts); the hand-written cases are in isolation/part-15.test.ts.
// The entity of the world has no country, so `prepare` puts A's in Sweden and applies the shipped
// pack, as `money.packs.apply` does; both can run again. The first apply writes the tax settings as
// version 1, which is what the one valid `settings.set` expects. The registration of the world
// (`taxRegistrationId`) is a Swedish `vat` one: `create` makes another of Germany, and `remove`,
// last of the registrations, makes one of its own and puts its id in place of A's. The VAT number
// is one the fixture adapter calls valid; it never says that of a Swedish number. The provider
// account belongs to the US entity of the world (`usEntityId`), which has a pack only once applied;
// the one valid `taxProvider.set` is its first, so it expects version 0.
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

async function withPack(call: PrepareCall, t: TenantIds): Promise<void> {
  await answered(call, 'money.entities.update', {
    id: t.entityId,
    expectedVersion: t.entityVersion,
    patch: { country: 'SE' },
  });
  await answered(call, 'money.packs.apply', { legalEntityId: t.entityId });
}

async function withUsPack(call: PrepareCall, t: TenantIds): Promise<void> {
  await answered(call, 'money.packs.apply', { legalEntityId: t.usEntityId });
}

export const procedures: ProcedureInputs = {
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
