// Isolation inputs of `portalUsers.*` (T20AS12): portal user ids of tenant B in place of A's, and
// B's record in place of A's as the record an invitation links, and B's portal role in place of A's
// as the role an invitation or an update gives (T20BS06a). The world seeds one `invited`
// portal user per tenant (`portalUserId`, its name and address carry the sentinel). The valid
// calls run in this order: `update` reads the user's version again first (`portalUserVersion`,
// through `portalUsers.list`), `resendInvitation` and `sessionsEnd` find the user still invited,
// `disable` and `enable` leave it invited, and `remove` comes last, as nothing after it names A's
// portal user.
import { newId } from '@erp/db/id';
import type { PrepareCall, ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

/** A call naming A's portal user by its id; B's portal user in its place. */
const byId = (): ProcedureEntry => ({
  input: (t: TenantIds) => ({ id: t.portalUserId }),
  swap: { portalUserId: 'portalUserId' },
});

/** Reads the `version` of A's portal user again through `portalUsers.list`. */
async function readVersion(call: PrepareCall, t: TenantIds): Promise<void> {
  const res = (await call('portalUsers.list', { limit: 100 })) as {
    status: number;
    data?: { users?: { id: string; version: number }[] };
  };
  const user = res.data?.users?.find((u) => u.id === t.portalUserId);
  if (res.status !== 200 || !user) {
    throw new Error(`portalUsers.list answered ${res.status} without the world's portal user`);
  }
  t.portalUserVersion = user.version;
}

export const procedures: ProcedureInputs = {
  'portalUsers.list': { input: () => ({ limit: 100 }), swap: {} },
  'portalUsers.invite': {
    input: (t) => ({
      email: `portal.${newId().slice(-12)}@example.test`,
      name: `Invited ${t.subdomain}`,
      record: { typeId: t.sharedTypeId, id: t.recordId },
      roleIds: [t.portalRoleId],
    }),
    swap: { recordId: 'recordId', portalRoleId: 'portalRoleId' },
  },
  'portalUsers.update': {
    input: (t) => ({
      id: t.portalUserId,
      version: t.portalUserVersion,
      name: 'Renamed user',
      roleIds: [t.portalRoleId],
    }),
    swap: { portalUserId: 'portalUserId', portalRoleId: 'portalRoleId' },
    prepare: readVersion,
  },
  'portalUsers.resendInvitation': byId(),
  'portalUsers.resetSignIn': byId(),
  'portalUsers.sessionsEnd': byId(),
  'portalUsers.disable': byId(),
  'portalUsers.enable': byId(),
  'portalUsers.remove': byId(),
};
