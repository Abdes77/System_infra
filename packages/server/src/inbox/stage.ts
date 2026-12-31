// Staging of an inbound message (docs/design/part-36.md D3 and 11; autobuild/SPEC.md QINB.10).
// Every channel adapter hands each message it has checked (signature proven, tenant and channel
// found) to `stageInbound`, which writes the staging row of `tenant.inbox_messages` (state
// `staged`, the normalized message in `payload`, the message record's id and its command id made
// now with `newId()`) and the event `inbox.message.staged` in one `commitChange`, then returns at
// once: the records are written by the job `inbox.ingest` (`ingest.ts`). A message whose provider
// id the channel staged before (the unique `(tenant_id, channel_id, direction, external_id)`)
// stages nothing, writes no audit row and no event, and returns the id staged first.
//
// The row's `conversation_id` is a placeholder made here: the ingest replaces it with the
// conversation the message belongs to (or keeps it as the id of a new conversation) in the same
// transaction that writes the thread row, so a staged row's conversation id means something only
// once `tenant.inbox_threads` has a row of it.
import {
  type Actor,
  commitChange,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { readBinding } from './binding.ts';
import { type ChannelKind, NormalizedInbound } from './channels/contract.ts';
import { InboxBindingError } from './records.ts';

export const INBOX_MESSAGE_STAGED = 'inbox.message.staged';

/** The most bytes of a staged payload (the check of `tenant.inbox_messages`). */
export const MAX_PAYLOAD_BYTES = 262_144;

/** The channel a message came in on: a row of `tenant.inbox_channels` of the db's tenant. */
export interface StageChannel {
  id: string;
  kind: ChannelKind;
}

export interface StagedInbound {
  /** The message record's id: the new one, or the one staged first for the same provider id. */
  messageId: string;
  /** True when the provider id was staged before and nothing was written now. */
  duplicate: boolean;
}

export interface StageOptions {
  /** The request id of the audit row; default `inbox.stage`. */
  requestId?: string;
  /**
   * More writes of the caller in the same change, run after the staging row is written and only
   * when it is (the email poll moves its cursor here, so the cursor and the message land
   * together). Not run for a message staged before.
   */
  alsoApply?: (tx: TenantWriteTx) => Promise<void>;
}

/** Thrown inside the change when the provider id is staged already, so nothing is written. */
class AlreadyStaged extends Error {
  constructor() {
    super('inbox: already staged');
    this.name = 'AlreadyStaged';
  }
}

/**
 * Stages `message` of `channel` in `db`'s tenant (design 11). Throws `ValidationError` when the
 * message does not match `NormalizedInbound`, names another channel kind, or the channel is not
 * one of the tenant's; `InboxBindingError` (`inbox_not_bound`) when the tenant never bound its
 * inbox. A stale binding still stages (the message is kept; the ingest waits for a new binding).
 */
export async function stageInbound(
  db: TenantDb,
  channel: StageChannel,
  message: NormalizedInbound,
  options: StageOptions = {},
): Promise<StagedInbound> {
  const parsed = NormalizedInbound.safeParse(message);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((issue) => ({
        path: issue.path.join('.') || 'message',
        code: 'invalid_format',
      })),
    );
  }
  const inbound = fitPayload(parsed.data);
  // Read before the payload is cut to fit, which drops the metadata.
  const sender = senderMarks(parsed.data);
  if (inbound.channel !== channel.kind) {
    throw new ValidationError([{ path: 'channel', code: 'invalid_channel' }]);
  }
  const binding = await readBinding(db);
  const typeId = binding.stored?.inbox_message.typeId;
  if (!typeId) throw new InboxBindingError('inbox_not_bound');

  const existing = await findStaged(db, channel.id, inbound.externalMessageId);
  if (existing) return { messageId: existing, duplicate: true };

  const messageId = newId();
  const actor: Actor = {
    userId: null,
    staffId: null,
    requestId: options.requestId ?? 'inbox.stage',
  };
  try {
    await commitChange(db, {
      actor,
      action: 'inbox.message.stage',
      object: { kind: 'inbox_message', id: messageId },
      authorize: async () => {},
      validate: async (tx) => {
        const [row] = await tx.query<{ kind: string }>(
          'select kind from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid',
          [tx.tenantId, channel.id],
        );
        if (!row || row.kind !== channel.kind) {
          throw new ValidationError([{ path: 'channel', code: 'unknown_channel' }]);
        }
      },
      apply: async (tx) => {
        const inserted = await tx.query(
          `insert into tenant.inbox_messages
             (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state,
              external_id, command_id, payload, received_at, sender_proven, automated)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'in', 'staged',
                   $6, $7::uuid, $8::jsonb, now(), $9, $10)
           on conflict (tenant_id, channel_id, direction, external_id)
             where external_id is not null do nothing
           returning message_id`,
          [
            tx.tenantId,
            messageId,
            typeId,
            newId(),
            channel.id,
            inbound.externalMessageId,
            newId(),
            JSON.stringify(inbound),
            sender.proven,
            sender.automated,
          ],
        );
        // Staged by a delivery at the same moment: roll back, so no audit row nor event is left.
        if (inserted.length === 0) throw new AlreadyStaged();
        if (options.alsoApply) await options.alsoApply(tx);
      },
      audit: () => ({ channelId: channel.id, kind: channel.kind }),
      events: () => [{ topic: INBOX_MESSAGE_STAGED, payload: { messageId } }],
    });
  } catch (error) {
    if (!(error instanceof AlreadyStaged)) throw error;
    const first = await findStaged(db, channel.id, inbound.externalMessageId);
    if (!first) throw error;
    return { messageId: first, duplicate: true };
  }
  return { messageId, duplicate: false };
}

/**
 * What the adapter says of the sender in `metadata`, for the row's own columns (migration 3618):
 * the payload is cleared once the message is stored. `automated`: no automatic turn may answer the
 * message, on any channel; a mark that is no code is one all the same. `proven`: of an email only;
 * null where the adapter says that nothing can be known (`email/sender-proof.ts`), and not proven when
 * it says nothing.
 */
function senderMarks({ channel, metadata }: NormalizedInbound): {
  proven: boolean | null;
  automated: string | null;
} {
  const { automated, senderProven } = metadata;
  const mark = typeof automated === 'string' && /^[a-z_]{1,40}$/.test(automated) ? automated : null;
  return {
    proven: channel === 'email' && senderProven !== null ? senderProven === true : null,
    automated: automated ? (mark ?? 'unknown') : null,
  };
}

/** The message id staged before for the provider id on the channel, if any. */
async function findStaged(
  db: TenantDb,
  channelId: string,
  externalId: string,
): Promise<string | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ message_id: string }>(
      `select message_id from tenant.inbox_messages
        where tenant_id = $1::uuid and channel_id = $2::uuid and direction = 'in'
          and external_id = $3`,
      [tx.tenantId, channelId, externalId],
    ),
  );
  return row?.message_id ?? null;
}

const encoder = new TextEncoder();
const bytesOf = (value: unknown): number => encoder.encode(JSON.stringify(value)).byteLength;

/**
 * The message as stored in `payload`: unchanged when it fits `MAX_PAYLOAD_BYTES` (with room for
 * the database's own JSON spacing), else with its text cut until it does, and its metadata
 * dropped when the text alone is not enough. The record's body is cut far shorter anyway.
 */
export function fitPayload(message: NormalizedInbound): NormalizedInbound {
  const budget = Math.floor(MAX_PAYLOAD_BYTES * 0.9);
  if (bytesOf(message) <= budget) return message;
  let fitted: NormalizedInbound = { ...message, metadata: {} };
  let text = message.text ?? '';
  while (text.length > 0 && bytesOf({ ...fitted, text }) > budget) {
    text = [...text].slice(0, Math.floor([...text].length / 2)).join('');
  }
  fitted = { ...fitted, text: text.length > 0 ? text : null };
  if (bytesOf(fitted) > budget) {
    throw new ValidationError([{ path: 'message', code: 'too_large' }]);
  }
  return fitted;
}
