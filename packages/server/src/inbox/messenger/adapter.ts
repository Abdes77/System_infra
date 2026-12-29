// The channel adapters of kinds `messenger` and `instagram` (docs/design/part-36.md D7, D11, 11,
// 13 L2; QINB.27, QINB.35; TINB2S05): Messenger Platform webhooks become the inbox's normalized
// shapes, and each part of an answer leaves through the `meta_messaging` connector exactly once,
// with Meta's messaging rules (the messaging type, and the `HUMAN_AGENT` tag only for a person's
// reply after the standard window).
//
// Ported from the owner's repository (`packages/channels/messenger-instagram/src/adapter.ts`, see
// THIRD_PARTY.md), in the shape of this platform's contract and as TINB2S04's WhatsApp adapter
// does it. Changed from the source:
//   - No Graph client and no token. The send job gives the adapter, as the channel's
//     `credentials`, a `ConnectorTransport` bound to `callConnector` with the channel's
//     connection, the source `inbox` and the part's idempotency key; the connector builds the
//     request on the Page's `/messages` (Instagram too: the Page id is the connection's setting)
//     and the gate puts the token in it. A channel without such a transport fails with
//     `missing_credentials` and nothing is sent.
//   - A failure is judged from the connector's error `detail` by `inbox/meta/errors.ts` (the
//     WhatsApp adapter's `connectorSendFailure`, with this adapter's catalog), Messenger's and
//     Instagram's subcodes kept in the code (`meta_10_2018278`) as the source did.
//   - The capabilities are the contract's (`CHANNEL_CAPABILITIES`): text up to 2,000 characters
//     on Messenger and 1,000 on Instagram.
//   - No `verifyWebhook`: one app-wide webhook serves every Page, and the Meta route (TINB2S06)
//     checks the platform's app secret before it parses (`parseMetaMessagingEntry` per entry).
//   - New: `profileName`, the person's name for a new identity (`user_profile` of the connector).
//   - Not ported: outbound media (`media_unavailable`), `fetchAttachment` (TINB2S08b), the logger
//     (no token or text is ever logged here).
import type { ConnectorCallResult } from '../../connectors/call.ts';
import { type ConnectorTransport, isConnectorTransport } from '../channels/connector-transport.ts';
import {
  CHANNEL_CAPABILITIES,
  type ChannelAdapter,
  type ChannelCapabilities,
  type ChannelContext,
  type SendFailure,
  type SendParts,
  type SendResult,
  type WebhookRequest,
} from '../channels/contract.ts';
import { inboxText } from '../text.ts';
import { connectorSendFailure } from '../whatsapp/adapter.ts';
import { metaAppIdFromEnv, SEND_METADATA_PREFIX } from './credentials.ts';
import type { MetaMessagingChannel } from './events.ts';
import { messagingTypeFor, senderActionInput, sendInput, textMessage } from './send.ts';
import { parseMetaMessagingWebhook } from './webhook.ts';

export { messagingTypeFor };

/**
 * The capabilities checked against Meta's docs (2026-11-12, by the source): text up to 2,000
 * characters (Messenger) and 1,000 (Instagram); up to 13 quick replies of 20 characters; typing
 * and seen indicators; delivery and read statuses; a 24-hour standard window and seven days for a
 * person's reply with the `HUMAN_AGENT` tag.
 */
export const MESSENGER_CAPABILITIES: ChannelCapabilities = CHANNEL_CAPABILITIES.messenger;
export const INSTAGRAM_CAPABILITIES: ChannelCapabilities = CHANNEL_CAPABILITIES.instagram;

/** The operations of the `meta_messaging` connector the adapters call. */
export const META_MESSAGING_OPERATIONS = {
  send: 'send_message',
  profile: 'user_profile',
} as const;

type FailedCall = Extract<ConnectorCallResult, { ok: false }>;

const int = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) ? value : null;
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** The most characters of a profile name taken from Meta. */
const MAX_PROFILE_NAME = 200;

function failure(code: string): SendFailure {
  return {
    code,
    message: inboxText(`messenger.failure.${code}`),
    retryable: false,
    retryAfterSeconds: null,
    windowClosed: false,
  };
}

/**
 * A failed connector call as the send job's `SendFailure`: judged as the WhatsApp adapter judges
 * it (passing with Meta's wait, lasting, window closed, connection revoked; catalog text only),
 * with Meta's `error_subcode` in the code when the answer has one (`meta_10_2018278`).
 */
export function messengerSendFailure(result: FailedCall): SendFailure {
  const judged = connectorSendFailure(result, 'messenger.failure');
  const code = int(result.detail?.code);
  const subcode = int(result.detail?.error_subcode);
  if (result.status === undefined || code === null || subcode === null) return judged;
  return { ...judged, code: `meta_${code}_${subcode}` };
}

/** Thrown by `markRead` and `sendTyping` when the connector call failed; its code only. */
export class MetaMessagingCallError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  constructor(failed: SendFailure) {
    super(`meta_messaging: ${failed.code}`);
    this.name = 'MetaMessagingCallError';
    this.code = failed.code;
    this.retryable = failed.retryable;
  }
}

export interface MetaMessagingAdapterOptions {
  /** The clock of `sentAt` and of a webhook time Meta left out. */
  readonly now?: () => Date;
  /**
   * Our Meta app id (`META_APP_ID`), read at each parse. Messenger echoes carry the id of the app
   * that sent the message: ours are skipped, any other is a person replying from Meta's inbox.
   */
  readonly appId?: () => string | null;
}

export interface MetaMessagingAdapter extends ChannelAdapter {
  readonly kind: MetaMessagingChannel;
}

/** The marker of a part: its idempotency key, which starts with `SEND_METADATA_PREFIX`. */
function markerOf(idempotencyKey: string): string {
  return idempotencyKey.startsWith(SEND_METADATA_PREFIX)
    ? idempotencyKey
    : `${SEND_METADATA_PREFIX}${idempotencyKey}`;
}

async function senderAction(
  transport: ConnectorTransport,
  recipientId: string,
  action: 'typing_on' | 'typing_off' | 'mark_seen',
  key: string,
): Promise<void> {
  const result = await transport.call(
    META_MESSAGING_OPERATIONS.send,
    senderActionInput(recipientId, action),
    key,
  );
  if (!result.ok) throw new MetaMessagingCallError(messengerSendFailure(result));
}

export function createMetaMessagingAdapter(
  channel: MetaMessagingChannel,
  options: MetaMessagingAdapterOptions = {},
): MetaMessagingAdapter {
  const now = options.now ?? (() => new Date());
  const appId = options.appId ?? (() => metaAppIdFromEnv());

  return {
    kind: channel,
    capabilities: channel === 'messenger' ? MESSENGER_CAPABILITIES : INSTAGRAM_CAPABILITIES,

    async parse(request: WebhookRequest) {
      await Promise.resolve();
      return parseMetaMessagingWebhook(request.rawBody, { channel, appId: appId(), now: now() });
    },

    async send(context: ChannelContext, parts: SendParts, idempotencyKey: string) {
      const transport = context.credentials;
      if (!isConnectorTransport(transport)) {
        return { ok: false, error: failure('missing_credentials') } satisfies SendResult;
      }
      const message = parts.message;
      switch (message.kind) {
        case 'text':
          break;
        case 'media':
          // Outbound media uploads are not part of the inbox yet.
          return { ok: false, error: failure('media_unavailable') };
        case 'template':
        case 'email':
          return { ok: false, error: failure('unsupported_message') };
      }
      const type = messagingTypeFor(parts, now());
      const body = textMessage(channel, message, markerOf(idempotencyKey));
      // Taken before the request: Meta's timestamp of the message (which delivery and read
      // watermarks are compared with) lies between the request and its answer.
      const sentAt = now().toISOString();
      const result = await transport.call(
        META_MESSAGING_OPERATIONS.send,
        sendInput(parts.recipientExternalId, type, body),
        idempotencyKey,
      );
      if (!result.ok) return { ok: false, error: messengerSendFailure(result) };
      const messageId = text(result.output.messageId);
      // Meta took the request but named no message: lasting, so a retry never sends it again.
      if (messageId === null || messageId.length === 0) {
        return { ok: false, error: failure('no_message_id') };
      }
      return { ok: true, externalMessageId: messageId, sentAt };
    },

    async markRead(context: ChannelContext, parts: SendParts, externalMessageId: string) {
      const transport = context.credentials;
      if (!isConnectorTransport(transport)) return;
      await senderAction(
        transport,
        parts.recipientExternalId,
        'mark_seen',
        `inbox.read:${externalMessageId}`,
      );
    },

    async sendTyping(context: ChannelContext, parts: SendParts, state: 'on' | 'off') {
      const transport = context.credentials;
      if (!isConnectorTransport(transport)) return;
      const about = parts.replyToExternalMessageId ?? parts.conversationId;
      await senderAction(
        transport,
        parts.recipientExternalId,
        state === 'on' ? 'typing_on' : 'typing_off',
        `inbox.typing_${state}:${about}`,
      );
    },

    async profileName(context: ChannelContext, identityExternalId: string) {
      const transport = context.credentials;
      if (!isConnectorTransport(transport)) return null;
      const result = await transport.call(
        META_MESSAGING_OPERATIONS.profile,
        { userId: identityExternalId, platform: channel },
        `inbox.profile:${identityExternalId}`,
      );
      if (!result.ok) return null;
      // The name, else the username (Instagram): the first that is not blank.
      const name =
        [text(result.output.name), text(result.output.username)]
          .map((value) => value?.trim() ?? '')
          .find((value) => value.length > 0) ?? '';
      return name.length > 0 ? name.slice(0, MAX_PROFILE_NAME) : null;
    },
  };
}

/** The registered adapters. */
export const messengerAdapter: MetaMessagingAdapter = createMetaMessagingAdapter('messenger');
export const instagramAdapter: MetaMessagingAdapter = createMetaMessagingAdapter('instagram');
