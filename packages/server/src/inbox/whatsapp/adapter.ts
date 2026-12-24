// The channel adapter of kind `whatsapp` (docs/design/part-36.md D7, D11, 11, 13 L2 and L6;
// QINB.24, QINB.35; TINB2S04): WhatsApp Cloud API webhooks become the inbox's normalized shapes,
// and each part of an answer leaves through the `whatsapp_cloud` connector exactly once.
//
// Ported from the owner's repository (`packages/channels/whatsapp/src/adapter.ts`, see
// THIRD_PARTY.md), in the shape of this platform's contract: `{ kind, capabilities, parse, send,
// markRead, sendTyping }`. Changed from the source:
//   - No Graph client and no token. The send job gives the adapter, as the channel's
//     `credentials`, a `ConnectorTransport` (`inbox/channels/connector-transport.ts`) bound to
//     `callConnector` with the channel's connection, the source `inbox` and the part's
//     idempotency key; the connector builds the request and the gate puts the token in it. A
//     channel without such a transport fails with `missing_credentials` and nothing is sent.
//   - A failure is judged from the connector's error `detail` (Meta's code, subcode and usage
//     header) by `inbox/meta/errors.ts`: passing (retry, with Meta's wait), lasting, window
//     closed, or `connection_revoked` (lasting here; the signal is raised by TINB2S06).
//   - No `verify`: one app-wide webhook serves every number, and the Meta route (TINB2S06) checks
//     the platform's app secret before it parses (`parseWhatsAppEntry` per entry).
//   - Not ported: outbound media (`media_unavailable`), `fetchAttachment` (media downloads,
//     TINB2S08b), the logger (no token or text is ever logged here).
import type { JsonObject } from '@erp/config';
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
import { classifyGraphError, graphFailureKind } from '../meta/errors.ts';
import { inboxText } from '../text.ts';
import { recipientOf, templateBody, textBody } from './send.ts';
import { parseWhatsAppWebhook } from './webhook.ts';

/**
 * The capabilities checked against Meta's docs (2026-11-12, by the source): text up to 4,096
 * characters; three reply buttons of 20 characters (a list of up to ten rows when more options
 * come); typing indicator and read receipts; delivery statuses; the 24-hour customer-service
 * window, after which only approved templates may be sent.
 */
export const WHATSAPP_CAPABILITIES: ChannelCapabilities = CHANNEL_CAPABILITIES.whatsapp;

/** The operations of the `whatsapp_cloud` connector the adapter calls. */
export const WHATSAPP_OPERATIONS = { send: 'send_message', read: 'mark_read' } as const;

type FailedCall = Extract<ConnectorCallResult, { ok: false }>;

const int = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) ? value : null;
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function failure(
  code: string,
  extra: { retryable?: boolean; retryAfterSeconds?: number | null; windowClosed?: boolean } = {},
): SendFailure {
  return {
    code,
    message: inboxText(`whatsapp.failure.${code}`),
    retryable: extra.retryable ?? false,
    retryAfterSeconds: extra.retryAfterSeconds ?? null,
    windowClosed: extra.windowClosed ?? false,
  };
}

/**
 * A failed connector call as the send job's `SendFailure`. An answer of the Graph API (a status)
 * is judged by `classifyGraphError` from the `detail` the connector read: the code `meta_<code>`
 * (or `meta_http_<status>` without one), a passing failure with Meta's wait, a closed window, or
 * a lasting one (an expired or revoked token among them). No answer: the gate's or the
 * connector's own code, passing when the connector says the call may succeed later (a timeout, a
 * refused connection), lasting for a refusal (the connection gone, disabled or off). The message
 * is catalog text only: never Meta's text, a token or a customer's words: the texts under
 * `catalog` (the Messenger and Instagram adapter passes its own, TINB2S05).
 */
export function connectorSendFailure(
  result: FailedCall,
  catalog = 'whatsapp.failure',
): SendFailure {
  if (result.status === undefined) {
    return {
      code: result.code,
      message: inboxText(result.transient ? `${catalog}.passing` : `${catalog}.no_answer`),
      retryable: result.transient,
      retryAfterSeconds: null,
      windowClosed: false,
    };
  }
  const graphCode = int(result.detail?.code);
  const classification = classifyGraphError({
    code: graphCode,
    httpStatus: result.status,
    subcode: int(result.detail?.error_subcode),
    usageHeader: text(result.detail?.usage),
  });
  return {
    code: graphCode !== null ? `meta_${graphCode}` : `meta_http_${result.status}`,
    message: inboxText(`${catalog}.${graphFailureKind(classification)}`),
    retryable: classification.retryable,
    retryAfterSeconds: classification.retryAfterSeconds,
    windowClosed: classification.windowClosed,
  };
}

/** Thrown by `markRead` and `sendTyping` when the connector call failed; its code only. */
export class WhatsAppCallError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  constructor(failed: SendFailure) {
    super(`whatsapp: ${failed.code}`);
    this.name = 'WhatsAppCallError';
    this.code = failed.code;
    this.retryable = failed.retryable;
  }
}

export interface WhatsAppAdapterOptions {
  /** The clock of `sentAt` and of a webhook time Meta left out. */
  readonly now?: () => Date;
}

export interface WhatsAppAdapter extends ChannelAdapter {
  readonly kind: 'whatsapp';
}

/** The body of one part, or the failure that keeps it from being sent. */
function bodyFor(parts: SendParts): Record<string, unknown> | SendFailure {
  const recipient = recipientOf(parts.recipientExternalId);
  const message = parts.message;
  switch (message.kind) {
    case 'text':
      return textBody(message, recipient, parts.replyToExternalMessageId);
    case 'template':
      return templateBody(message, recipient);
    case 'media':
      // Outbound media uploads are not part of the inbox yet.
      return failure('media_unavailable');
    case 'email':
      return failure('unsupported_message');
  }
}

const isFailure = (value: Record<string, unknown> | SendFailure): value is SendFailure =>
  typeof value.code === 'string' && typeof value.retryable === 'boolean';

/** Marks `messageId` read, with the typing indicator when `typing`. */
async function markReadCall(
  transport: ConnectorTransport,
  messageId: string,
  typing: boolean,
): Promise<void> {
  const key = `inbox.${typing ? 'typing' : 'read'}:${messageId}`;
  const result = await transport.call(WHATSAPP_OPERATIONS.read, { messageId, typing }, key);
  if (!result.ok) throw new WhatsAppCallError(connectorSendFailure(result));
}

export function createWhatsAppAdapter(options: WhatsAppAdapterOptions = {}): WhatsAppAdapter {
  const now = options.now ?? (() => new Date());

  return {
    kind: 'whatsapp',
    capabilities: WHATSAPP_CAPABILITIES,

    async parse(request: WebhookRequest) {
      await Promise.resolve();
      return parseWhatsAppWebhook(request.rawBody, now());
    },

    async send(channel: ChannelContext, parts: SendParts, idempotencyKey: string) {
      const transport = channel.credentials;
      if (!isConnectorTransport(transport)) {
        return { ok: false, error: failure('missing_credentials') } satisfies SendResult;
      }
      const body = bodyFor(parts);
      if (isFailure(body)) return { ok: false, error: body } satisfies SendResult;
      const result = await transport.call(
        WHATSAPP_OPERATIONS.send,
        { message: body as JsonObject },
        idempotencyKey,
      );
      if (!result.ok) return { ok: false, error: connectorSendFailure(result) };
      const messageId = text(result.output.messageId);
      // Meta took the request but named no message: lasting, so a retry never sends it again.
      if (messageId === null || messageId.length === 0) {
        return { ok: false, error: failure('no_message_id') };
      }
      return { ok: true, externalMessageId: messageId, sentAt: now().toISOString() };
    },

    async markRead(channel: ChannelContext, _parts: SendParts, externalMessageId: string) {
      const transport = channel.credentials;
      if (!isConnectorTransport(transport)) return;
      await markReadCall(transport, externalMessageId, false);
    },

    async sendTyping(channel: ChannelContext, parts: SendParts, state: 'on' | 'off') {
      // The indicator is tied to the customer's newest message and stops by itself when the
      // reply is sent (or after 25 seconds); there is nothing to switch off.
      const transport = channel.credentials;
      const messageId = parts.replyToExternalMessageId;
      if (state === 'off' || messageId === null || !isConnectorTransport(transport)) return;
      await markReadCall(transport, messageId, true);
    },
  };
}

/** The registered adapter. */
export const whatsappAdapter: WhatsAppAdapter = createWhatsAppAdapter();
