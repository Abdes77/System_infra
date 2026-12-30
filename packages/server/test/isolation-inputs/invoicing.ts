// Isolation inputs of part 15 (docs/design/part-15.md 4.6), used by the generated suite of the
// tenant API (isolation/procedures.test.ts): the procedures of `invoicing.*`, with tenant B's
// legal entity id or invoice id in place of A's. The world saves no invoicing settings, so `set`
// starts at version 0; `prepare` reads the version A's settings have now, so the call holds on every
// run. The draft invoice of the world is calculated once its entity has a country pack; a posting
// gets a draft of its own, so that one stays a draft.
import { newId } from '@erp/db/id';
import { TYPES, valuesOf } from '../invoicing/support.ts';
import { withPack } from './finance.ts';
import type { ProcedureInputs } from './types.ts';

/** The version of A's settings as `prepare` read it; 0 while A has none saved. */
let version = 0;
/** The draft `prepare` made for the next posting, in place of A's invoice `of`: a posting uses it up. */
let draft = { of: '', id: '', version: 1, total: { amount: 100, currency: 'SEK' } };

/** The payment `prepare` recorded for the next void, in place of A's payment `of`. */
let spare = { of: '', id: '' };
/** The currency of A's entity, for a payment. */
let currency = 'EUR';

async function currencyOf(
  call: (path: string, input?: unknown) => Promise<unknown>,
  entityId: string,
): Promise<string> {
  const { data } = (await call('money.entities.list')) as {
    data?: { entities: { id: string; baseCurrency: string }[] };
  };
  const found = data?.entities.find((e) => e.id === entityId)?.baseCurrency;
  if (!found) throw new Error('the entity of A has no currency');
  return found;
}
/** One minor unit: the invoice of the world stays open however often the suite pays. */
const onePayment = (documentId: string) => ({
  documentId,
  paidOn: '2026-01-15',
  amount: { amount: 1, currency },
  method: 'bank' as const,
});

export const procedures: ProcedureInputs = {
  'invoicing.documents.calculate': {
    input: (t) => ({ id: t.invoiceId }),
    swap: { invoiceId: 'invoiceId' },
    prepare: withPack,
  },
  'invoicing.documents.quote': {
    input: (t) => ({ id: t.invoiceId }),
    swap: { invoiceId: 'invoiceId' },
    prepare: withPack,
  },
  'invoicing.documents.post': {
    input: (t) => ({
      id: t.invoiceId === draft.of ? draft.id : t.invoiceId,
      expectedVersion: draft.version,
      commandId: newId(),
      expectedTotal: draft.total,
    }),
    swap: { invoiceId: 'invoiceId' },
    prepare: async (call, t) => {
      await withPack(call, t);
      const made = async (type: 'invoice' | 'line', values: Parameters<typeof valuesOf>[1]) => {
        const res = (await call('records.create', {
          typeId: TYPES[type],
          values: valuesOf(type, values),
        })) as { status: number; data?: { id: string; version: number } };
        if (res.status !== 200 || !res.data) {
          throw new Error(`records.create answered ${res.status} while preparing the posting`);
        }
        return res.data;
      };
      const currency = await currencyOf(call, t.entityId);
      const invoice = await made('invoice', { legal_entity: t.entityId, buyer_name: 'k1 buyer' });
      await made('line', {
        invoice: invoice.id,
        description: 'k1',
        quantity: 1,
        unit_price: { amount: 100, currency },
      });
      const figures = (await call('invoicing.documents.calculate', { id: invoice.id })) as {
        status: number;
        data?: { total: number | null; currency: string };
      };
      if (figures.status !== 200 || typeof figures.data?.total !== 'number') {
        throw new Error(
          `invoicing.documents.calculate answered ${figures.status} while preparing the posting`,
        );
      }
      const total = { amount: figures.data.total, currency: figures.data.currency };
      draft = { of: t.invoiceId, id: invoice.id, version: invoice.version, total };
    },
  },
  'invoicing.documents.credit': {
    input: (t) => ({ id: t.postedInvoiceId, commandId: newId() }),
    swap: { postedInvoiceId: 'postedInvoiceId' },
  },
  'invoicing.payments.list': {
    input: (t) => ({ documentId: t.postedInvoiceId }),
    swap: { postedInvoiceId: 'postedInvoiceId' },
  },
  'invoicing.payments.record': {
    input: (t) => ({ ...onePayment(t.postedInvoiceId), commandId: newId() }),
    swap: { postedInvoiceId: 'postedInvoiceId' },
    prepare: async (call, t) => {
      currency = await currencyOf(call, t.entityId);
    },
  },
  'invoicing.payments.void': {
    input: (t) => ({
      id: t.invoicePaymentId === spare.of ? spare.id : t.invoicePaymentId,
      reason: 'k1',
    }),
    swap: { invoicePaymentId: 'invoicePaymentId' },
    prepare: async (call, t) => {
      currency = await currencyOf(call, t.entityId);
      const input = { ...onePayment(t.postedInvoiceId), commandId: newId() };
      const res = (await call('invoicing.payments.record', input)) as {
        status: number;
        data?: { id: string };
      };
      if (res.status !== 200 || !res.data) {
        throw new Error(
          `invoicing.payments.record answered ${res.status} while preparing the void`,
        );
      }
      spare = { of: t.invoicePaymentId, id: res.data.id };
    },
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
