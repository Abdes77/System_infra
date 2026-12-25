// Isolation inputs of part 15 (docs/design/part-15.md 4.6), used by the generated suite of the
// tenant API (isolation/procedures.test.ts): the procedures of `invoicing.*`, with tenant B's
// legal entity id or invoice id in place of A's. The world saves no invoicing settings, so `set`
// starts at version 0; `prepare` reads the version A's settings have now, so the call holds on every
// run. The draft invoice of the world is calculated once its entity has a country pack.
import { withPack } from './finance.ts';
import type { ProcedureInputs } from './types.ts';

/** The version of A's settings as `prepare` read it; 0 while A has none saved. */
let version = 0;

export const procedures: ProcedureInputs = {
  'invoicing.documents.calculate': {
    input: (t) => ({ id: t.invoiceId }),
    swap: { invoiceId: 'invoiceId' },
    prepare: withPack,
  },
  'invoicing.settings.get': {
    input: (t) => ({ legalEntityId: t.entityId }),
    swap: { entityId: 'entityId' },
  },
  'invoicing.settings.set': {
    input: (t) => ({
      legalEntityId: t.entityId,
      expectedVersion: version,
      patch: { paymentTermsDays: 14, footer: { en: 'k1 footer' } },
    }),
    swap: { entityId: 'entityId' },
    prepare: async (call, t) => {
      const res = (await call('invoicing.settings.get', { legalEntityId: t.entityId })) as {
        status: number;
        data?: { version?: unknown };
      };
      if (res.status !== 200 || typeof res.data?.version !== 'number') {
        throw new Error(`invoicing.settings.get answered ${res.status} while preparing the set`);
      }
      version = res.data.version;
    },
  },
};
