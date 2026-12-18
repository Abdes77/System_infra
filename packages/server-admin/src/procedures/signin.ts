// `signin.authenticatorRemove` (docs/design/part-05.md 2.10 "Recovery" and 4.7): a person who lost
// their authenticator and their backup codes asks support; staff with `tenants.write` (only the
// `owner` role holds it) remove it. The person is named through a workspace: a user who is not a
// member of that tenant is refused as not found. In one transaction on the admin role it checks
// the membership, deletes the `auth.two_factor` row, sets `two_factor_enabled` false, deletes every
// session of the person (on every host: the credential is the person's, not the workspace's) and
// writes the staff audit row. After the commit the person gets the notice "removed by support".
// The person's other workspaces, memberships and passkeys are not touched. A tenant admin has no
// such action.
import { authDb } from '@erp/db';
import { scrubSecrets, sendEmail } from '@erp/server/adapters';
import { securityNoticeMessage } from '@erp/server/emails';
import { isTenantMember } from '../auth/members.ts';
import { removeClientAuthenticator } from '../auth/users.ts';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Emails the person that support removed their authenticator (platform mail). */
async function sendRemovedNotice(email: string): Promise<void> {
  try {
    await sendEmail({
      ...(await securityNoticeMessage(email, {
        notice: 'authenticator-removed-by-support',
        at: new Date(),
      })),
      platform: true,
    });
  } catch (error) {
    // The removal is committed and audited; a lost notice must not turn it into a failure.
    console.error(
      '[signin.authenticatorRemove] the notice was not sent:',
      scrubSecrets(error instanceof Error ? error.message : String(error)),
    );
  }
}

export const signinAuthenticatorRemove = impl.signin.authenticatorRemove.handler(
  async ({ input, context, errors }) => {
    const malformed = (['tenantId', 'userId'] as const).filter((k) => !UUID.test(input[k]));
    if (malformed.length > 0) {
      throw errors.VALIDATION({
        data: { issues: malformed.map((path) => ({ path, code: 'invalid_id' })) },
      });
    }
    const result = await authDb('admin').transaction(async (tx) => {
      if (!(await isTenantMember(tx, input.tenantId, input.userId))) return null;
      const removal = await removeClientAuthenticator(tx, input.userId);
      await context.audit.record(tx, {
        target: `tenant:${input.tenantId}`,
        detail: { removed: removal.removed, sessionsEnded: removal.sessionsEnded },
      });
      return removal;
    });
    // A user outside the tenant (or an unknown one) and an unknown tenant look the same.
    if (!result) throw errors.NOT_FOUND();
    if (result.removed && result.email) await sendRemovedNotice(result.email);
    return { removed: result.removed, sessionsEnded: result.sessionsEnded };
  },
);
