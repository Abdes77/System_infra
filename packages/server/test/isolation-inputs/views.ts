// Isolation inputs of `views.*`, each made from the view's spec: `[spec.procedure]: viewInput(spec,
// { params, swap })` (../module-views/inputs.ts).
import {
  auditEntries,
  inboxLeads,
  membersAll,
  membersInvitations,
  membersSeats,
  peopleAll,
  rolesAll,
} from '@erp/module-registry';
import { viewInput } from '../module-views/inputs.ts';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  // It takes no id: the filter by a member is a column's, and names what a row holds.
  [auditEntries.procedure]: viewInput(auditEntries, { params: () => ({ staffOnly: null }) }),
  // It takes no id: whose leads they are is a filter by a column.
  [inboxLeads.procedure]: viewInput(inboxLeads),
  [membersAll.procedure]: viewInput(membersAll),
  [membersInvitations.procedure]: viewInput(membersInvitations),
  [membersSeats.procedure]: viewInput(membersSeats),
  [peopleAll.procedure]: viewInput(peopleAll, {
    params: (t) => ({ query: null, ids: [t.memberId, t.ownerId] }),
    swap: { memberId: 'memberId', ownerId: 'ownerId' },
  }),
  [rolesAll.procedure]: viewInput(rolesAll),
};
