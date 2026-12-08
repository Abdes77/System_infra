// Isolation inputs of `org.*`: org unit, group and member ids of tenant B in place of A's.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'org.unitsList': { input: () => undefined, swap: {} },
  'org.groupsList': { input: () => undefined, swap: {} },
  'org.unitSave': {
    input: (t) => ({
      id: t.orgUnitId,
      parentId: null,
      kind: 'branch',
      name: { en: 'k1 unit' },
      version: t.orgUnitVersion,
    }),
    swap: { orgUnitId: 'orgUnitId' },
  },
  'org.membershipGet': {
    input: (t) => ({ userId: t.memberId }),
    swap: { memberId: 'memberId' },
  },
  'org.membershipSet': {
    input: (t) => ({ userId: t.memberId, units: [{ orgUnitId: t.orgUnitId, isPrimary: true }] }),
    swap: { memberId: 'memberId', orgUnitId: 'orgUnitId' },
  },
  'org.groupSave': {
    input: (t) => ({
      id: t.groupId,
      key: 'k1_group',
      name: { en: 'k1 group' },
      version: t.groupVersion,
    }),
    swap: { groupId: 'groupId' },
  },
  'org.groupMembersSet': {
    input: (t) => ({ groupId: t.groupId, userIds: [t.memberId] }),
    swap: { groupId: 'groupId', memberId: 'memberId' },
  },
};
