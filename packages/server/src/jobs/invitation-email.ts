// The job `auth.invitation.email` (docs/design/part-02.md sections 2.8 and 4, "Jobs"): the
// invitation email, sent from the event `invitation.create` rather than inside the request. The
// invitation is read when the job runs, through the sign-in instance's adapter, and mailed only
// while it is pending, unexpired and of this tenant (the organization id is the tenant id). The
// link is built without a request, on the hostname provisioning stored with the organization,
// and only when that hostname still resolves to this tenant, active.
import { resolveTenant } from '@erp/db';
import { defineJob, type JobContext, jobByName, onEvent } from '@erp/jobs';
import { sendEmail } from '../adapters/email.ts';
import { createAuth } from '../auth/index.ts';
import { instanceOf, secureCookies } from '../auth/instance.ts';
import { hostOfMetadata } from '../auth/members.ts';
import type { ClientAuth } from '../auth/types.ts';
import { invitationMessage } from '../emails/index.ts';

export const INVITATION_EMAIL_JOB = 'auth.invitation.email';
export const INVITATION_EMAIL_TOPIC = 'invitation.create';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A bare hostname in lower case: labels and dots only, so no port, path, user or final dot. */
const HOSTNAME = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;

/** A failure with a fixed code and text: nothing of the invitation or the host is in it. */
export class InvitationEmailError extends Error {
  constructor(
    readonly code: 'no_host',
    message: string,
  ) {
    super(message);
    this.name = 'InvitationEmailError';
  }
}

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
  metadata?: unknown;
}
interface UserRow {
  name?: string | null;
  email?: string | null;
}

/** `:<port>` when `APP_DOMAIN` carries a port (a local stack), else empty. */
function appDomainPort(): string {
  const port = (process.env.APP_DOMAIN ?? '').trim().match(/:(\d+)$/)?.[1];
  return port ? `:${port}` : '';
}

/**
 * The accept link of an invitation of `tenantId`: on the hostname stored with its organization,
 * accepted only while `resolveTenant` answers that hostname with this tenant, active. Throws
 * `no_host` when there is no such hostname.
 */
async function acceptLink(tenantId: string, metadata: unknown, invitationId: string) {
  const stored = hostOfMetadata(metadata)?.trim().toLowerCase() ?? null;
  // `resolveTenant` drops a port and a final dot before it looks the name up, so a stored value
  // such as `<host>:8443` would be confirmed as `<host>` and then mailed with the port. Only a
  // bare hostname is taken: what is confirmed is then exactly what the link names.
  const host = stored && HOSTNAME.test(stored) ? stored : null;
  const resolved = host ? await resolveTenant(host) : null;
  if (!host || !resolved || resolved.tenantId !== tenantId || resolved.status !== 'active') {
    throw new InvitationEmailError(
      'no_host',
      'the workspace has no hostname that resolves to it; the invitation was not mailed',
    );
  }
  const scheme = secureCookies() ? 'https' : 'http';
  return `${scheme}://${host}${appDomainPort()}/accept-invitation?id=${encodeURIComponent(invitationId)}`;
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
  const link = await acceptLink(ctx.tenantId, organization.metadata, invitation.id);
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
