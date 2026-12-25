// Isolation inputs of `portalLinks.*` (T20DS03a): B's record, B's portal role and B's page in place
// of A's. The world seeds one active link per tenant (`portalLinkId`).
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'portalLinks.options': {
    input: (t) => ({ typeId: t.sharedTypeId, recordId: t.portalRecordId }),
    swap: { portalRecordId: 'portalRecordId' },
  },
  'portalLinks.create': {
    input: (t) => ({
      typeId: t.sharedTypeId,
      recordId: t.portalRecordId,
      roleId: t.portalRoleId,
      pageId: t.portalLinkPageId,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      note: `Shared by ${t.subdomain}`,
    }),
    swap: {
      portalRecordId: 'portalRecordId',
      portalRoleId: 'portalRoleId',
      portalLinkPageId: 'portalLinkPageId',
    },
  },
};
