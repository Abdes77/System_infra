// Delivery statuses from a channel's webhook (docs/design/part-36.md D11; autobuild/SPEC.md
// QINB.12). Ported from the owner's repository (`packages/pipeline/src/ingest/signals.ts`,
// `applyStatuses`, see THIRD_PARTY.md): the route has found the tenant and the channel and proven
// the signature before it calls here, so there is no lookup per status; each status is applied
// with `applyDeliveryStatus` (`send/deliveries.ts`) in its own `commitChange` in the channel's
// tenant, on the outbound message of that channel whose part or row carries the provider id. A
// status moves only forward (`sent` → `delivered` → `read`; `failed` is final and never overrides
// `delivered` or `read`). A status that changes nothing rolls its change back, so it leaves no
// audit row nor event. The source's other signals (a reply from the provider's own inbox, a
// revoked connection, watermarks, provider events) come with TINB2, beside this file.
import { type Actor, commitChange, type TenantDb } from '@erp/db';
import type { DeliveryStatusUpdate } from './channels/contract.ts';
import { applyDeliveryStatus, type StatusOutcome } from './send/deliveries.ts';

/** The event of a status that changed a message or one of its parts. */
export const INBOX_MESSAGE_STATUS = 'inbox.message.status';

/** How many statuses ended in each outcome. */
export type StatusCounts = Record<StatusOutcome, number>;

/** Thrown inside the change when the status changes nothing: rolls back, no audit row. */
class NoChange extends Error {
  constructor(readonly outcome: StatusOutcome) {
    super('inbox: status changes nothing');
    this.name = 'NoChange';
  }
}

/**
 * Applies `statuses` of `channelId` (a row of `tenant.inbox_channels` of `db`'s tenant), one
 * `commitChange` each. `retry` counts the statuses that can be neither applied nor kept now (a
 * send of the message is under way): the caller has the provider deliver them again.
 */
export async function applyStatuses(
  db: TenantDb,
  channelId: string,
  statuses: readonly DeliveryStatusUpdate[],
  options: { requestId?: string } = {},
): Promise<StatusCounts> {
  const counts: StatusCounts = { applied: 0, held: 0, retry: 0, ignored: 0 };
  const actor: Actor = {
    userId: null,
    staffId: null,
    requestId: options.requestId ?? 'inbox.status',
  };
  for (const update of statuses) {
    let outcome: StatusOutcome;
    try {
      outcome = await commitChange(db, {
        actor,
        action: 'inbox.message.status',
        object: { kind: 'inbox_channel', id: channelId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const result = await applyDeliveryStatus(tx, channelId, update.externalMessageId, {
            status: update.status,
            occurredAt: new Date(update.occurredAt),
            error: update.error ? { code: update.error.code } : null,
          });
          if (result !== 'applied' && result !== 'held') throw new NoChange(result);
          return result;
        },
        audit: (result) => ({ channelId, status: update.status, outcome: result }),
        events: (result) => [
          {
            topic: INBOX_MESSAGE_STATUS,
            payload: { channelId, status: update.status, outcome: result },
          },
        ],
      });
    } catch (error) {
      if (!(error instanceof NoChange)) throw error;
      outcome = error.outcome;
    }
    counts[outcome] += 1;
  }
  return counts;
}
