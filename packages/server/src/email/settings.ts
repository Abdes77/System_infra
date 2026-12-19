// The email settings of a workspace (design part 9, 2.25, 2.29 and 4.4): the reply and alert
// addresses (`tenant.email_settings`, one row per tenant, created by the first `set`), the pause
// the platform keeps (`email_tenant_info`), today's external count against `email.perDay`, the
// messages held and limited in the last 30 days, and the test message to the caller. `set` is
// one `commitChange` (`email_settings.set`) guarded by the row's version.
import { type Actor, commitChange, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { type EmailResult, sendEmail } from '../adapters/email.ts';
import { testMessage } from '../emails/index.ts';
import { emailLimit, tenantMailLimits } from './limits.ts';
import { cleanReplyTo, emailSenderExists, senderIdOf } from './senders.ts';

/** The statuses of a row whose message went to the provider (design 3.3). */
const SENT_STATUSES = ['sent', 'delayed', 'delivered', 'bounced', 'complained'] as const;

/** At most this many test messages an hour per caller. */
export const TESTS_PER_HOUR = 10;

/** The settings as the API shows them. */
export interface EmailSettingsView {
  replyTo: string | null;
  alertEmail: string | null;
  paused: { at: string; reason: 'bounce_rate' | 'complaint_rate' | 'staff' } | null;
  today: { external: number; limit: number };
  held30d: number;
  limited30d: number;
  version: number;
}

/** The stored version differs from the one the caller read. */
export class EmailSettingsStale extends Error {
  readonly reason = 'stale_version';
  constructor() {
    super('email: the settings changed since they were read');
    this.name = 'EmailSettingsStale';
  }
}

/** Ten test messages in the last hour were sent by the caller. */
export class EmailTestLimited extends Error {
  readonly code = 'rate_limited';
  constructor() {
    super('email: too many test messages');
    this.name = 'EmailTestLimited';
  }
}

/** The settings and counts of the tenant. */
export async function getEmailSettings(tenantId: string): Promise<EmailSettingsView> {
  const api = platformApi();
  const [info, limits] = await Promise.all([
    api.email_tenant_info(tenantId),
    tenantMailLimits(tenantId),
  ]);
  const now = new Date();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const rows = await getTenantDb(tenantId).read(async (tx) => {
    const [settings] = await tx.query<{
      reply_to: string | null;
      alert_email: string | null;
      version: number;
    }>(
      `select reply_to, alert_email, version from tenant.email_settings
        where tenant_id = $1::uuid`,
      [tx.tenantId],
    );
    const [counts] = await tx.query<{ external: number; held: number; limited: number }>(
      `select
         count(*) filter (where audience = 'external' and created_at >= $2
                            and status = any($3::text[]))::int as external,
         count(*) filter (where status = 'held' and created_at > now() - interval '30 days')::int
           as held,
         count(*) filter (where status = 'limited' and created_at > now() - interval '30 days')::int
           as limited
         from tenant.email_messages
        where tenant_id = $1::uuid and created_at > now() - interval '30 days'`,
      [tx.tenantId, dayStart, [...SENT_STATUSES]],
    );
    return { settings, counts };
  });
  return {
    replyTo: rows.settings?.reply_to ?? null,
    alertEmail: rows.settings?.alert_email ?? null,
    paused:
      info.pausedAt && info.pausedReason
        ? { at: info.pausedAt.toISOString(), reason: info.pausedReason }
        : null,
    today: {
      external: Number(rows.counts?.external ?? 0),
      limit: emailLimit(limits, 'email.perDay'),
    },
    held30d: Number(rows.counts?.held ?? 0),
    limited30d: Number(rows.counts?.limited ?? 0),
    version: Number(rows.settings?.version ?? 0),
  };
}

export interface EmailSettingsPatch {
  replyTo?: string | null | undefined;
  alertEmail?: string | null | undefined;
  expectedVersion: number;
}

/**
 * Sets the reply and/or alert address; a member left out stays, null clears. `expectedVersion` is
 * 0 while no row exists, else the row's version (`EmailSettingsStale`). Answers the new version.
 */
export async function setEmailSettings(
  tenantId: string,
  actor: Actor,
  patch: EmailSettingsPatch,
): Promise<{ version: number }> {
  const replyTo = patch.replyTo === undefined ? undefined : cleanReplyTo(patch.replyTo, 'replyTo');
  const alertEmail =
    patch.alertEmail === undefined ? undefined : cleanReplyTo(patch.alertEmail, 'alertEmail');
  const expected = patch.expectedVersion;
  return commitChange(getTenantDb(tenantId), {
    actor,
    action: 'email_settings.set',
    object: { kind: 'email_settings', id: tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [row] = await tx.query<{
        reply_to: string | null;
        alert_email: string | null;
        version: number;
      }>(
        `select reply_to, alert_email, version from tenant.email_settings
          where tenant_id = $1::uuid for update`,
        [tx.tenantId],
      );
      const stored = row ? Number(row.version) : 0;
      if (!Number.isInteger(expected) || expected !== stored) throw new EmailSettingsStale();
      const nextReply = replyTo === undefined ? (row?.reply_to ?? null) : replyTo;
      const nextAlert = alertEmail === undefined ? (row?.alert_email ?? null) : alertEmail;
      if (!row) {
        // Two first writes at once: the loser's insert changes nothing and the call is stale.
        const inserted = await tx.query(
          `insert into tenant.email_settings (tenant_id, reply_to, alert_email, updated_by)
           values ($1::uuid, $2, $3, $4::uuid) on conflict do nothing returning version`,
          [tx.tenantId, nextReply, nextAlert, actor.userId],
        );
        if (inserted.length === 0) throw new EmailSettingsStale();
        return { version: 1, replyTo: replyTo !== undefined, alertEmail: alertEmail !== undefined };
      }
      await tx.query(
        `update tenant.email_settings
            set reply_to = $2, alert_email = $3, version = version + 1, updated_at = now(),
                updated_by = $4::uuid
          where tenant_id = $1::uuid`,
        [tx.tenantId, nextReply, nextAlert, actor.userId],
      );
      return {
        version: stored + 1,
        replyTo: replyTo !== undefined,
        alertEmail: alertEmail !== undefined,
      };
    },
    audit: (result) => result,
    events: (result) => [{ topic: 'email_settings.set', payload: result }],
  }).then((r) => ({ version: r.version }));
}

/** The test messages the caller asked for in the last hour (rows of kind `email.test`). */
async function testsInLastHour(tenantId: string, userId: string): Promise<number> {
  return getTenantDb(tenantId).read(async (tx) => {
    const [row] = await tx.query<{ n: number }>(
      `select count(*)::int as n from tenant.email_messages
        where tenant_id = $1::uuid and kind = 'email.test' and ref_kind = 'user' and ref_id = $2
          and created_at > now() - interval '1 hour'`,
      [tx.tenantId, userId],
    );
    return row?.n ?? 0;
  });
}

/**
 * Sends the test message to the caller's own address as tenant mail (kind `email.test`, audience
 * `member`), from the sender `senderId` names or the usual choice. A sender the tenant does not
 * hold answers `null`; at most 10 an hour per caller (`EmailTestLimited`).
 */
export async function sendTestEmail(
  tenant: { id: string; name: string },
  user: { id: string; email: string },
  senderId?: string,
): Promise<EmailResult | null> {
  let sender: string | undefined;
  if (senderId !== undefined) {
    sender = senderIdOf(senderId) ?? undefined;
    if (!sender || !(await emailSenderExists(tenant.id, sender))) return null;
  }
  if ((await testsInLastHour(tenant.id, user.id)) >= TESTS_PER_HOUR) throw new EmailTestLimited();
  const content = await testMessage(user.email, { tenant: tenant.name });
  return sendEmail({
    ...content,
    idempotencyKey: newId(),
    tenant: {
      id: tenant.id,
      audience: 'member',
      kind: 'email.test',
      ref: { kind: 'user', id: user.id },
      ...(sender ? { senderId: sender } : {}),
    },
  });
}
