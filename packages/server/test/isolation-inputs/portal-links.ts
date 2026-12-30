// Isolation inputs of `portalLinks.*` (T20DS03a): B's record, B's portal role and B's page in place
// of A's. The world seeds one active link per tenant (`portalLinkId`); T20DS03b: B's record as the
// filter of the list and B's link as the one to end, which comes last.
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
  'portalLinks.list': {
    input: (t) => ({ recordId: t.portalRecordId, includeEnded: true, limit: 100 }),
    swap: { portalRecordId: 'portalRecordId' },
  },
  'portalLinks.revoke': {
    input: (t) => ({ id: t.portalLinkId }),
    swap: { portalLinkId: 'portalLinkId' },
  },
};
