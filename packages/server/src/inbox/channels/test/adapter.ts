// The channel adapter of kind `test` (docs/design/part-36.md D5 and 11; autobuild/SPEC.md QINB.12):
// a real adapter with no provider behind it, so a tenant can try the inbox. Its messages go
// through exactly the path of every other channel: the signed webhook (`webhook.ts`, the route
// `POST /api/inbox/hooks/test`), staging, the ingest job, the reply and the send job; its sends
// are "delivered" to a transport (`transport.ts`).
//
// Ported from the owner's repository (`packages/channels/test/src/adapter.ts`, see
// THIRD_PARTY.md): the adapter has the shape of this platform's contract (`verify`, `parse`,
// `send(channel, parts, idempotencyKey)`); the signing secret is the channel's own, opened from
// its secret box by the caller and passed in `ChannelContext.credentials`, instead of one secret
// given at construction; the source's `contactId` is `identityExternalId`; a payload it cannot read
// is `ValidationError` of `@erp/db`.
import { ValidationError } from '@erp/db';
import {
  CHANNEL_CAPABILITIES,
  type ChannelAdapter,
  type ChannelContext,
  type ChannelSignal,
  type DeliveryStatusUpdate,
  type NormalizedInbound,
  type ParsedWebhook,
  type WebhookRequest,
  type WebhookVerification,
} from '../contract.ts';
import { MemoryTestTransport, type TestChannelTransport } from './transport.ts';
import {
  TEST_CHANNEL_SECRET_NAME,
  TEST_SECRET_MIN_LENGTH,
  TestWebhookBody,
  verifyTestWebhook,
} from './webhook.ts';

export interface TestChannelAdapterOptions {
  readonly transport?: TestChannelTransport;
  readonly now?: () => Date;
}

export interface TestChannelAdapter extends ChannelAdapter {
  readonly kind: 'test';
  readonly transport: TestChannelTransport;
}

/**
 * The signing secret held in a test channel's opened secrets: the value named
 * `TEST_CHANNEL_SECRET_NAME`, when it is text of at least `TEST_SECRET_MIN_LENGTH` characters;
 * otherwise null (the channel cannot prove a webhook).
 */
export function testChannelSecret(credentials: unknown): string | null {
  if (typeof credentials !== 'object' || credentials === null) return null;
  const secret = (credentials as Record<string, unknown>)[TEST_CHANNEL_SECRET_NAME];
  return typeof secret === 'string' && secret.length >= TEST_SECRET_MIN_LENGTH ? secret : null;
}

function emptyMessage(
  accountId: string,
  fields: Pick<NormalizedInbound, 'externalMessageId' | 'sender' | 'sentAt' | 'kind'>,
): NormalizedInbound {
  return {
    channel: 'test',
    externalAccountId: accountId,
    externalThreadId: null,
    text: null,
    attachments: [],
    location: null,
    interactiveReply: null,
    reaction: null,
    replyToExternalMessageId: null,
    email: null,
    metadata: {},
    ...fields,
  };
}

/** Parses a verified test-channel body into the normalized shapes. */
export function parseTestWebhook(request: WebhookRequest): ParsedWebhook {
  let json: unknown;
  try {
    json = JSON.parse(request.rawBody);
  } catch {
    throw new ValidationError([{ path: 'body', code: 'not_json' }]);
  }
  const parsed = TestWebhookBody.safeParse(json);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((issue) => ({
        path: issue.path.join('.') || 'body',
        code: 'schema_mismatch',
      })),
    );
  }
  const { accountId, events } = parsed.data;
  const messages: NormalizedInbound[] = [];
  const statuses: DeliveryStatusUpdate[] = [];
  const signals: ChannelSignal[] = [];

  for (const event of events) {
    switch (event.type) {
      case 'message': {
        const hasText = event.text !== null && event.text.trim().length > 0;
        messages.push({
          ...emptyMessage(accountId, {
            externalMessageId: event.id,
            sender: {
              externalId: event.from.id,
              displayName: event.from.name,
              phone: event.from.phone,
              email: event.from.email,
            },
            sentAt: event.sentAt,
            kind: event.attachments.length > 0 && !hasText ? 'media' : 'text',
          }),
          text: event.text,
          attachments: event.attachments,
          replyToExternalMessageId: event.replyTo,
        });
        break;
      }
      case 'reaction':
        messages.push({
          ...emptyMessage(accountId, {
            externalMessageId: event.id,
            sender: {
              externalId: event.from.id,
              displayName: event.from.name,
              phone: event.from.phone,
              email: event.from.email,
            },
            sentAt: event.sentAt,
            kind: 'reaction',
          }),
          reaction: {
            targetExternalMessageId: event.targetMessageId,
            emoji: event.emoji,
            removed: event.removed,
          },
        });
        break;
      case 'status':
        statuses.push({
          channel: 'test',
          externalAccountId: accountId,
          externalMessageId: event.messageId,
          status: event.status,
          occurredAt: event.occurredAt,
          error: event.error,
        });
        break;
      case 'human_reply':
        signals.push({
          type: 'human_agent_replied',
          channel: 'test',
          externalAccountId: accountId,
          identityExternalId: event.customerId,
          externalMessageId: event.messageId,
          text: event.text,
          occurredAt: event.occurredAt,
        });
        break;
      case 'revoked':
        signals.push({
          type: 'connection_revoked',
          channel: 'test',
          externalAccountId: accountId,
          reason: event.reason,
          occurredAt: event.occurredAt,
        });
        break;
    }
  }
  return { messages, statuses, signals };
}

/** The test channel's adapter, sending through `options.transport` (default: in memory). */
export function createTestChannelAdapter(
  options: TestChannelAdapterOptions = {},
): TestChannelAdapter {
  const now = options.now ?? (() => new Date());
  const transport = options.transport ?? new MemoryTestTransport(now);

  return {
    kind: 'test',
    capabilities: CHANNEL_CAPABILITIES.test,
    transport,

    async verify(
      request: WebhookRequest,
      ctx: ChannelContext | null,
    ): Promise<WebhookVerification> {
      const secret = ctx === null ? null : testChannelSecret(ctx.credentials);
      if (secret === null) return { outcome: 'rejected', reason: 'no_secret' };
      return verifyTestWebhook(request, secret, now());
    },

    async parse(request: WebhookRequest): Promise<ParsedWebhook> {
      return parseTestWebhook(request);
    },

    async send(channel, parts, idempotencyKey) {
      return transport.deliver({
        channelId: channel.channelId,
        conversationId: parts.conversationId,
        recipientExternalId: parts.recipientExternalId,
        message: parts.message,
        idempotencyKey,
        sentByHuman: parts.sentByHuman,
      });
    },

    async sendTyping(_channel, parts, state) {
      await transport.signal({
        type: state === 'on' ? 'typing_on' : 'typing_off',
        conversationId: parts.conversationId,
        externalMessageId: null,
        at: now().toISOString(),
      });
    },

    async markRead(_channel, parts, externalMessageId) {
      await transport.signal({
        type: 'read',
        conversationId: parts.conversationId,
        externalMessageId,
        at: now().toISOString(),
      });
    },

    async fetchAttachment(_channel, source) {
      if (source.type !== 'provider_media') {
        throw new ValidationError([{ path: 'source', code: 'unsupported_source' }]);
      }
      return transport.fetchMedia(source.mediaId);
    },
  };
}

/**
 * The transport of the registered test adapter: the process's own memory. What a test channel
 * "sends" stays here (the newest 1000 parts); the message's state and parts are in the database.
 */
export const testChannelTransport = new MemoryTestTransport();

/** The registered adapter of kind `test` (`registry.ts`). */
export const testChannelAdapter: TestChannelAdapter = createTestChannelAdapter({
  transport: testChannelTransport,
});
