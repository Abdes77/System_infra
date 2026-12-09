// The job `auth.invitation.email` (docs/design/part-02.md sections 2.8 and 4, "Jobs"): the
// invitation email, sent from the event `invitation.create` rather than inside the request. The
// invitation is read when the job runs, through the sign-in instance's adapter, and mailed only
// while it is pending, unexpired and of this tenant (the organization id is the tenant id). The
// link is built without a request, on the hostname provisioning stored with the organization,
// and only when that hostname still resolves to this tenant, active.
import { defineJob, type JobContext, jobByName, onEvent } from '@erp/jobs';
import { sendEmail } from '../adapters/email.ts';
import { createAuth } from '../auth/index.ts';
import { instanceOf } from '../auth/instance.ts';
import type { ClientAuth } from '../auth/types.ts';
import { invitationMessage } from '../emails/index.ts';
import { tenantLink } from './tenant-link.ts';

export const INVITATION_EMAIL_JOB = 'auth.invitation.email';
export const INVITATION_EMAIL_TOPIC = 'invitation.create';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface InvitationRow {
  id: string;
  organizationId: string;
  email: string;
  status: string;
  expiresAt: Date | string;
  inviterId: string;
}
interface OrganizationRow {
  id: string;
  name: string;
}
interface UserRow {
  name?: string | null;
  email?: string | null;
}

/** The handler of `auth.invitation.email`; `auth` is the sign-in instance (default: shared). */
export async function sendInvitationEmail(ctx: JobContext, auth?: ClientAuth): Promise<void> {
  const id = (ctx.event?.payload as { id?: unknown } | null | undefined)?.id;
  if (typeof id !== 'string' || !UUID.test(id)) return;
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  const invitation = await adapter.findOne<InvitationRow>({
    model: 'invitation',
    where: [{ field: 'id', value: id }],
  });
  // Checked when the job runs: an invitation cancelled, answered or expired since is not mailed,
  // and one of another organization is never read further.
  if (!invitation || invitation.organizationId !== ctx.tenantId) return;
  if (invitation.status !== 'pending') return;
  if (new Date(invitation.expiresAt).getTime() <= Date.now()) return;
  const organization = await adapter.findOne<OrganizationRow>({
    model: 'organization',
    where: [{ field: 'id', value: ctx.tenantId }],
  });
  if (!organization) return;
  // On the tenant's stored host, confirmed by `resolveTenant`; none is the failure `no_host`.
  const link = await tenantLink(
    ctx.tenantId,
    `/accept-invitation?id=${encodeURIComponent(invitation.id)}`,
    auth,
  );
  const inviter = UUID.test(invitation.inviterId)
    ? await adapter.findOne<UserRow>({
        model: 'user',
        where: [{ field: 'id', value: invitation.inviterId }],
      })
    : null;
  const message = await invitationMessage(invitation.email, {
    inviter: inviter?.name || inviter?.email || organization.name,
    organization: organization.name,
    link,
  });
  // Tenant mail to a member (design part 9, 2.23): it goes from the workspace's sender and has its
  // log row; the job's key sends it once, also when a rerun calls again. The organization id is
  // the tenant id; the message is counted as its `emails_sent`.
  await sendEmail({
    ...message,
    tenant: {
      id: ctx.tenantId,
      audience: 'member',
      kind: 'invitation',
      ref: { kind: 'invitation', id: invitation.id },
    },
    tenantId: ctx.tenantId,
    idempotencyKey: ctx.idempotencyKey,
  });
}

/** Defines `auth.invitation.email` on `invitation.create`, unless this process knows it already. */
export function registerInvitationEmailJob(): void {
  if (jobByName(INVITATION_EMAIL_JOB)) return;
  const job = defineJob({
    name: INVITATION_EMAIL_JOB,
    queue: 'interactive',
    feature: 'core',
    handler: (ctx) => sendInvitationEmail(ctx),
  });
  onEvent(INVITATION_EMAIL_TOPIC, job);
}
