// The channel adapter of kind `widget` (docs/design/part-36.md 11; autobuild/SPEC.md QINB.30). A
// visitor reaches the inbox through the widget's service (`service.ts`), which stages each message
// itself, so the adapter has no webhook (`verify` and `parse` are absent). Sending delivers by
// storing: the outbound message is already a record, and the visitor's browser reads it by polling
// (`listMessages`), so `send` only answers success with the message id as the provider id.
//
// Ported from the owner's repository (`packages/channels/widget/src/adapter.ts`, see
// THIRD_PARTY.md): the shape of this platform's contract (`send(channel, parts, idempotencyKey)`);
// the source's poke of the visitor's realtime topic and its `sendTyping` are not ported (no
// realtime: the widget polls), nor its secret (the adapter needs none).
import {
  CHANNEL_CAPABILITIES,
  type ChannelAdapter,
  type ChannelCapabilities,
  type SendResult,
} from '../channels/contract.ts';

export interface WidgetAdapterOptions {
  readonly now?: () => Date;
}

export const WIDGET_CAPABILITIES: ChannelCapabilities = CHANNEL_CAPABILITIES.widget;

const SEND_KEY =
  /^inbox\.send:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(\d+)$/;

const refused = (code: string): SendResult => ({
  ok: false,
  error: { code, message: '', retryable: false, retryAfterSeconds: null, windowClosed: false },
});

/**
 * The provider id of a part: the message id for the first part, `<message id>:<part>` for each
 * later one (a long text is split by the send job), so every part has its own stable id across
 * retries. Null for a key that is not the send job's.
 */
export function widgetProviderId(idempotencyKey: string): string | null {
  const match = SEND_KEY.exec(idempotencyKey);
  if (!match) return null;
  const [, messageId, part] = match as unknown as [string, string, string];
  return part === '0' ? messageId : `${messageId}:${part}`;
}

/** The website chat's adapter. */
export function createWidgetAdapter(options: WidgetAdapterOptions = {}): ChannelAdapter {
  const now = options.now ?? (() => new Date());
  return {
    kind: 'widget',
    capabilities: WIDGET_CAPABILITIES,

    async send(_channel, parts, idempotencyKey) {
      // The visitor reads text only: a template, an email or a file is not shown in the chat.
      if (parts.message.kind !== 'text') return refused('unsupported_message');
      const externalMessageId = widgetProviderId(idempotencyKey);
      if (externalMessageId === null) return refused('invalid_send_key');
      return { ok: true, externalMessageId, sentAt: now().toISOString() };
    },
  };
}

export const widgetAdapter: ChannelAdapter = createWidgetAdapter();
