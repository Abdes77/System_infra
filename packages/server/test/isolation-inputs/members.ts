// Isolation inputs of `members.*`: member, invitation and role ids of tenant B in place of A's.
import { newId } from '@erp/db/id';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'members.list': { input: () => undefined, swap: {} },
  'members.invite': {
    input: (t) => ({ email: `invited.${newId().slice(-12)}@example.test`, roleIds: [t.roleId] }),
    swap: { roleId: 'roleId' },
  },
  'members.revokeInvitation': {
    input: (t) => ({ invitationId: t.invitationId }),
    swap: { invitationId: 'invitationId' },
  },
  'members.remove': {
    input: (t) => ({ userId: t.spareId }),
    swap: { spareId: 'memberId' },
  },
  'members.setRoles': {
    input: (t) => ({ userId: t.memberId, roleIds: [t.roleId] }),
    swap: { memberId: 'memberId', roleId: 'roleId' },
  },
};
