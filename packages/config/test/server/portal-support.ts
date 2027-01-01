// The configuration the portal tests of the loader share (T20BS04a): the "customer" role of design
// part 20, 2.11, over three record types, a member role beside it, and small builders.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { OWN_RECORDS } from '@erp/permissions';
import { createRecordStore } from '@erp/records';
import {
  applyDraftOps,
  type ConfigDoc,
  type DraftOp,
  getDraft,
  publish,
  type RuleAllows,
} from '../../src/server/index.ts';
import { type Tenant, userActor } from '../contract/helpers.ts';

export type Body = Record<string, unknown>;
export const en = (text: string) => ({ en: text });

export const [ACCOUNT, INVOICE, TICKET] = [newId(), newId(), newId()];
export const [
  ACCOUNT_NAME,
  INVOICE_NO,
  INVOICE_CUSTOMER,
  INVOICE_MARGIN,
  TICKET_TITLE,
  TICKET_FOR,
] = [newId(), newId(), newId(), newId(), newId(), newId()];
/** The portal role of design 2.11, and a member role that may do everything. */
export const [CUSTOMER, CLERK] = [newId(), newId()];
/** A page of the portal role, one of the clerk, one of nobody (every member sees it). */
export const [PORTAL_PAGE, CLERK_PAGE, OPEN_PAGE] = [newId(), newId(), newId()];

export const entry = (id: string, kind: string, key: string, body: Body) => ({
  id,
  kind,
  key,
  rev: 1,
  body,
});
export const recordType = (id: string, key: string, labelFieldId: string) =>
  entry(id, 'record_type', key, {
    name: en(key),
    pluralName: en(key),
    storage: 'json',
    labelFieldId,
  });
export const field = (id: string, typeId: string, key: string, more: Body = {}) =>
  entry(id, 'field', key, { typeId, name: en(key), order: 1, type: 'text', ...more });
export const page = (id: string, key: string, more: Body = {}) =>
  entry(id, 'page', key, {
    title: en(key),
    params: [],
    vars: [],
    root: { id: newId(), type: 'text', v: 1, settings: { text: en(key) } },
    ...more,
  });
export const everything = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
};
export const LINKED_RECORD = {
  v: 1,
  root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
};
export const portalRole = (id: string, key: string, rules: Body, more: Body = {}) =>
  entry(id, 'role', key, { name: en(key), audience: 'portal', grants: {}, rules, ...more });

/** The body of the customer role: the rules of design 2.11, and the margin hidden by its tag. */
export const customerRules: Body = {
  [ACCOUNT]: { read: { allow: true, when: LINKED_RECORD } },
  [INVOICE]: { read: { allow: true, via: [{ field: INVOICE_CUSTOMER }] } },
  [TICKET]: {
    read: { allow: true, via: [{ field: TICKET_FOR }] },
    create: { allow: true, via: [{ field: TICKET_FOR }] },
    update: { allow: true, when: OWN_RECORDS },
  },
};
export const baseObjects = [
  recordType(ACCOUNT, 'x_account', ACCOUNT_NAME),
  field(ACCOUNT_NAME, ACCOUNT, 'x_name'),
  recordType(INVOICE, 'x_invoice', INVOICE_NO),
  field(INVOICE_NO, INVOICE, 'x_no'),
  field(INVOICE_CUSTOMER, INVOICE, 'x_customer', { type: 'reference', targetTypeId: ACCOUNT }),
  field(INVOICE_MARGIN, INVOICE, 'x_margin', { type: 'number', tags: ['financial'] }),
  recordType(TICKET, 'x_ticket', TICKET_TITLE),
  field(TICKET_TITLE, TICKET, 'x_title'),
  field(TICKET_FOR, TICKET, 'x_for', { type: 'reference', targetTypeId: ACCOUNT }),
  portalRole(CUSTOMER, 'x_customer', customerRules, {
    tagRules: { financial: 'hidden' },
    homePageId: PORTAL_PAGE,
  }),
  entry(CLERK, 'role', 'x_clerk', {
    name: en('Clerk'),
    grants: { manageMembers: true },
    rules: { [ACCOUNT]: everything, [INVOICE]: everything, [TICKET]: everything },
  }),
  page(PORTAL_PAGE, 'x_portal', { roles: [CUSTOMER] }),
  page(CLERK_PAGE, 'x_desk', { roles: [CLERK] }),
  page(OPEN_PAGE, 'x_open'),
];
export const docOf = (...objects: unknown[]): ConfigDoc =>
  ({ schemaVersion: 2, objects }) as unknown as ConfigDoc;
/** An entry as the operation that adds it to a draft. */
export const adds = ({ id, kind, key, body }: ReturnType<typeof entry>): DraftOp =>
  ({ op: 'add', object: { id, kind, key, body } }) as unknown as DraftOp;
export const updates = (id: string, body: Body): DraftOp =>
  ({ op: 'update', id, body }) as unknown as DraftOp;

/** Puts operations into the tenant's draft and leaves it open. */
export async function draftOps(t: Tenant, ...ops: DraftOp[]) {
  const draft = await getDraft(t.db);
  return applyDraftOps(t.db, userActor, { expectedRev: draft?.rev ?? 0, ops });
}
/** Publishes operations together with whatever the open draft holds. */
export async function publishOps(t: Tenant, ...ops: DraftOp[]): Promise<number> {
  const { baseVersion, rev } = await draftOps(t, ...ops);
  return (await publish(t.db, userActor, { baseVersion, expectedRev: rev })).version;
}

/** `ruleAllows` as the server gives it: a store with that access, which reads no row to answer. */
export const ruleAllowsIn =
  (tenantId: string): RuleAllows =>
  ({ schema, policy }, linkId) => {
    const actor = { userId: linkId, staffId: null, requestId: 'portal-link' };
    const db = getTenantDb(tenantId);
    const store = createRecordStore({ db, schema, policy, actor, actorOrgUnitId: null });
    return (typeId, action) => store.allows(typeId, action);
  };
