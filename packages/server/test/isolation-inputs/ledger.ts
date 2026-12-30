// Isolation inputs of `ledger.*` (docs/design/part-18.md 4.2 and section 5), used by the generated
// suite of the tenant API (isolation/procedures.test.ts). Each tenant of the world keeps books: its
// default entity is in Sweden with the pack applied, and it has an entry ready to post and one a
// person posted (`seedLedger` of isolation/world.ts). Those two are for the calls that refuse, change
// nothing or only read; `prepare` makes the entry a valid `post` or `reverse` uses up, through the
// product, and puts its id in place of the world's.
import { newId } from '@erp/db/id';
import { objectOf } from '../procedures/support.ts';
import type { PrepareCall, ProcedureInputs, TenantIds } from './types.ts';

const typeId = (key: string) => objectOf('record_type', key).id;
/** The five types of the ledger in the CRM template, the same ids in every tenant. */
export const LEDGER_TYPE_IDS = [
  'ledger_account',
  'ledger_entry',
  'ledger_line',
  'ledger_cost_center',
  'ledger_project',
].map(typeId);
export const LEDGER_ENTRY_TYPE_ID = typeId('ledger_entry');

/** A record of the type `key`, made by A's owner with values by field key; its id. */
async function made(call: PrepareCall, key: string, values: object): Promise<string> {
  const type = typeId(key);
  const byId = Object.entries(values).map(([k, v]) => [objectOf('field', k, type).id, v]);
  const res = (await call('records.create', {
    typeId: type,
    values: Object.fromEntries(byId),
  })) as { status: number; data?: { id: string } };
  if (res.status !== 200 || !res.data) {
    throw new Error(`records.create of ${key} answered ${res.status}: ${JSON.stringify(res.data)}`);
  }
  return res.data.id;
}

/** A new draft of two lines that balance. */
async function draft(call: PrepareCall, t: TenantIds): Promise<string> {
  const description = 'k1 entry';
  const entry = await made(call, 'ledger_entry', {
    ...{ legal_entity: t.entityId, entry_date: '2026-03-15', description },
  });
  const amount = { amount: 12_500, currency: 'USD' };
  const [bank, sales] = [t.ledgerAccountId, t.ledgerSalesAccountId];
  await made(call, 'ledger_line', { entry, position: 1, account: bank, debit: amount });
  await made(call, 'ledger_line', { entry, position: 2, account: sales, credit: amount });
  return entry;
}

const postInput = (id: string) => ({ id, expectedVersion: 1, commandId: newId() });

export const procedures: ProcedureInputs = {
  // The pack was applied, so every number is taken: it adds nothing and writes its audit row.
  'ledger.chart.install': {
    input: (t) => ({ legalEntityId: t.entityId, commandId: newId() }),
    swap: { entityId: 'entityId' },
  },
  'ledger.entries.check': {
    input: (t) => ({ id: t.ledgerDraftId }),
    swap: { ledgerDraftId: 'ledgerDraftId' },
  },
  'ledger.entries.post': {
    input: (t) => postInput(t.ledgerDraftId),
    swap: { ledgerDraftId: 'ledgerDraftId' },
    prepare: async (call, t) => {
      t.ledgerDraftId = await draft(call, t);
    },
  },
  'ledger.entries.reverse': {
    input: (t) => ({
      id: t.ledgerPostedId,
      date: '2026-03-31',
      description: 'k1 reversal',
      commandId: newId(),
    }),
    swap: { ledgerPostedId: 'ledgerPostedId' },
    prepare: async (call, t) => {
      const id = await draft(call, t);
      const res = await call('ledger.entries.post', postInput(id));
      if (res.status !== 200) throw new Error(`ledger.entries.post answered ${res.status}`);
      t.ledgerPostedId = id;
    },
  },
  'ledger.settings.get': {
    input: (t) => ({ legalEntityId: t.entityId }),
    swap: { entityId: 'entityId' },
  },
  // The bank account may stand for cash too: a change of the settings the pack wrote.
  'ledger.settings.set': {
    input: (t) => ({
      legalEntityId: t.entityId,
      patch: { accounts: { cash: t.ledgerAccountId }, autopostFrom: '2026-01-01' },
    }),
    swap: { entityId: 'entityId', ledgerAccountId: 'ledgerAccountId' },
  },
};
