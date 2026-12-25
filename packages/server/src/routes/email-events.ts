// `POST /api/email/events`: the email provider's delivery events (design part 9, 2.30, 2.31 and
// 4.4). The route is open to the internet on any host, so nothing is read or changed before the
// signature over the exact bytes of the body proved the call (`emailProvider().verifyEvent`:
// Resend's Svix scheme, 5 minutes of tolerance; with Resend and no EMAIL_WEBHOOK_SECRET every
// event is refused). The provider's message id is looked up in `platform.email_sends`, which
// names the tenant and the message; the message's status then moves forward only, in that
// tenant, in one `commitChange`, and a bounce or complaint suppresses the address there. After a
// new bounce or complaint the tenant's rate of the last 7 days may pause its external mail.
//
// Answers: `413` for a body over 1 MiB, `401` for a bad or missing signature, `204` otherwise
// (an unknown event type, an unknown message, a status that does not move forward, a tenant that is
// not active included).
import { type Actor, commitChange, getTenantDb, platformApi } from '@erp/db';
import { bodyLimit } from 'hono/body-limit';
import { emailProvider, type ProviderEventStatus } from '../adapters/email-provider.ts';
import { scrubError } from '../adapters/scrub.ts';
import { checkSendingRate } from '../email/reputation.ts';
import { errorResponse, tooLarge } from '../middleware/errors.ts';
import type { RouteModule } from './types.ts';

export const EMAIL_EVENTS_PATH = '/api/email/events';
/** The largest event body read: 1 MiB. */
export const EMAIL_EVENT_MAX_BYTES = 1024 * 1024;

/** The system actor of the status change. */
const ACTOR: Actor = { userId: null, staffId: null, requestId: 'email-events' };

/** The order of the statuses: a status replaces only a lower one; bounced and complained are final. */
const RANK: Readonly<Record<ProviderEventStatus, number>> = {
  sent: 0,
  delayed: 1,
  delivered: 2,
  bounced: 3,
  complained: 3,
};

/** The statuses `status` may replace. */
function lowerThan(status: ProviderEventStatus): string[] {
  return (Object.keys(RANK) as ProviderEventStatus[]).filter((s) => RANK[s] < RANK[status]);
}

/** Thrown inside `apply` when the status does not move forward: rolls back, no audit row. */
class NoChange extends Error {}

export interface EmailEventsRouteOptions {
  /** The clock in seconds; tests replace it. */
  nowSeconds?: () => number;
}

/**
 * Moves the message's status forward in its tenant and, on a bounce or complaint, suppresses its
 * address there. True when the status changed.
 */
export async function applyDeliveryEvent(
  tenantId: string,
  messageId: string,
  status: ProviderEventStatus,
): Promise<boolean> {
  const db = getTenantDb(tenantId);
  try {
    await commitChange(db, {
      actor: ACTOR,
      action: 'email.status',
      object: { kind: 'email_message', id: messageId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const [row] = await tx.query<{
          kind: string;
          ref_kind: string | null;
          ref_id: string | null;
          recipient_hash: string;
        }>(
          `update tenant.email_messages set status = $3, status_at = now()
            where tenant_id = $1::uuid and id = $2::uuid and status = any($4::text[])
           returning kind, ref_kind, ref_id, recipient_hash`,
          [tx.tenantId, messageId, status, lowerThan(status)],
        );
        if (!row) throw new NoChange();
        if (status === 'bounced' || status === 'complained') {
          await tx.query(
            `insert into tenant.email_suppressions (tenant_id, address_hash, reason, message_id)
             values ($1::uuid, $2, $3, $4::uuid)
             on conflict do nothing`,
            [
              tx.tenantId,
              row.recipient_hash,
              status === 'bounced' ? 'bounce' : 'complaint',
              messageId,
            ],
          );
        }
        const ref =
          row.ref_kind !== null && row.ref_id !== null
            ? { kind: row.ref_kind, id: row.ref_id }
            : null;
        return { kind: row.kind, ref };
      },
      audit: ({ kind }) => ({ messageId, status, kind }),
      events: ({ kind, ref }) => [
        { topic: 'email.status', payload: { messageId, status, kind, ref } },
      ],
    });
    return true;
  } catch (error) {
    if (error instanceof NoChange) return false;
    throw error;
  }
}

export function emailEventsRoute(options: EmailEventsRouteOptions = {}): RouteModule {
  const nowSeconds = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  return {
    name: 'email-events',
    stage: 'open',
    mount(app) {
      app.post(
        EMAIL_EVENTS_PATH,
        bodyLimit({
          maxSize: EMAIL_EVENT_MAX_BYTES,
          onError: (c) => tooLarge(c.get('requestId')),
        }),
        async (c) => {
          // The signature covers the exact bytes: the body is read as text, never re-encoded.
          const body = await c.req.text();
          const headers = Object.fromEntries(c.req.raw.headers.entries());
          const provider = emailProvider();
          if (!provider.verifyEvent(headers, body, nowSeconds())) {
            return errorResponse('UNAUTHENTICATED', undefined, c.get('requestId'));
          }
          const event = provider.parseEvent(body);
          if (!event) return c.body(null, 204);
          // No stored id holds U+0000 and the database refuses it as text: an unknown message.
          if (event.providerId.includes('\u0000')) return c.body(null, 204);
          const sent = await platformApi().email_send_find(event.providerId);
          if (!sent) return c.body(null, 204);
          // As the inbox and schedule hooks: only an active tenant is written to.
          const runtime = await platformApi().tenant_runtime(sent.tenantId);
          if (runtime?.status !== 'active') return c.body(null, 204);
          const changed = await applyDeliveryEvent(sent.tenantId, sent.messageId, event.status);
          if (changed && (event.status === 'bounced' || event.status === 'complained')) {
            // Outside the transaction; the status change stands whatever happens here.
            try {
              await checkSendingRate(sent.tenantId);
            } catch (error) {
              console.error(
                `email: rate_check_failed tenant=${sent.tenantId} ${scrubError(error)}`,
              );
            }
          }
          return c.body(null, 204);
        },
      );
    },
  };
}
