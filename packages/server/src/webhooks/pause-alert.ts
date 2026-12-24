// The mail about a webhook the platform paused (docs/design/part-09.md 2.19): the outbox handler
// of `webhook.pause` `{ endpointId, reason }`, which `webhooks.deliver` writes once per pause.
// Each admin of the tenant (`tenantAdmins`) gets one mail, as tenant mail to a member, so a trial
// does not hold it. Every admin is tried; a failed send makes the outbox retry the event, and the
// idempotency key (event and user) keeps a second copy away from those who have theirs. An address
// the provider refuses for good is over: its row in the email log says so, and no retry would
// change it. The mail names the endpoint, its host and the reason: never the path of the address, a
// secret or anything of a record. An endpoint removed meanwhile is nothing to tell about.
import { getTenantDb, type OutboxDelivery, type OutboxHandler, platformApi } from '@erp/db';
import { EmailSendError, sendEmail } from '../adapters/email.ts';
import { cleanName } from '../email/sender.ts';
import { webhookPausedMessage } from '../emails/index.ts';
import { tenantAdmins } from '../tenant-admins.ts';
import type { WebhookPauseReason } from './deliver.ts';

const isReason = (value: unknown): value is WebhookPauseReason =>
  value === 'failing' || value === 'role_gone';

export const webhookPauseAlert: OutboxHandler = async (event: OutboxDelivery): Promise<void> => {
  const { endpointId, reason } = (event.payload ?? {}) as {
    endpointId?: unknown;
    reason?: unknown;
  };
  if (typeof endpointId !== 'string' || !isReason(reason)) {
    throw new Error(`webhook.pause ${event.id}: the payload names no endpoint and reason`);
  }
  const { tenantId } = event;
  const [endpoint] = await getTenantDb(tenantId).read((tx) =>
    tx.query<{ name: string; host: string }>(
      `select name, host from tenant.webhook_endpoints
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, endpointId],
    ),
  );
  if (!endpoint) return;

  const info = await platformApi().email_tenant_info(tenantId);
  const tenant = cleanName(info.name, 80) || info.subdomain;
  const admins = await tenantAdmins(tenantId);
  const failures: unknown[] = [];
  for (const admin of admins) {
    if (!admin.email) continue;
    try {
      const message = await webhookPausedMessage(admin.email, {
        tenant,
        endpoint: endpoint.name,
        host: endpoint.host,
        reason,
      });
      await sendEmail({
        ...message,
        idempotencyKey: `webhook.pause:${event.id}:${admin.userId}`,
        tenant: {
          id: tenantId,
          audience: 'member',
          kind: 'webhook.alert',
          ref: { kind: 'webhook', id: endpointId },
        },
      });
    } catch (error) {
      if (error instanceof EmailSendError && !error.transient) continue;
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new Error(
      `webhook.pause ${event.id}: ${failures.length} of ${admins.length} emails failed`,
      { cause: failures[0] },
    );
  }
};
