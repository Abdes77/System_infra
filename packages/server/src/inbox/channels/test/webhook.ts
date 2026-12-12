// The test channel's wire format and signature (docs/design/part-36.md D5; autobuild/SPEC.md
// QINB.12). Ported from the owner's repository (`packages/channels/test/src/webhook.ts`, see
// THIRD_PARTY.md): the source's `contactId` is `customerId`, the route is
// `/api/inbox/hooks/test`, the schemas come from the inbox's channel contract, and the signature
// is computed over the exact bytes of the body.
//
// The format is ours, so it is small: a JSON body naming the receiving account and a list of
// events, signed the way most providers sign their webhooks.
//
//   POST /api/inbox/hooks/test
//   x-test-timestamp: 1794430000
//   x-test-signature: v1=<hex HMAC-SHA256 of "<timestamp>.<raw body>" with the channel's secret>
//
// The timestamp must be within five minutes of the server clock, before or after, so a captured
// request cannot be replayed later; a replay inside the window is harmless because a message is
// staged once per provider message id and a status only moves forward.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import {
  DeliveryStatus,
  InboundAttachment,
  IsoDateTime,
  type WebhookRequest,
  type WebhookVerification,
} from '../contract.ts';

export const TEST_SIGNATURE_HEADER = 'x-test-signature';
export const TEST_TIMESTAMP_HEADER = 'x-test-timestamp';
export const TEST_SIGNATURE_TOLERANCE_SECONDS = 300;
/** The shortest secret a test channel signs with. */
export const TEST_SECRET_MIN_LENGTH = 16;
/** The name of the signing secret in a test channel's secret box. */
export const TEST_CHANNEL_SECRET_NAME = 'secret';
/** The path of the test channel's webhook. */
export const TEST_HOOK_PATH = '/api/inbox/hooks/test';

const Text = z.string().max(20_000);
const ExternalId = z.string().min(1).max(200);

export const TestSender = z.object({
  id: ExternalId,
  name: z.string().max(200).nullable().default(null),
  phone: z.string().max(40).nullable().default(null),
  email: z.email().nullable().default(null),
});

export const TestWebhookEvent = z.discriminatedUnion('type', [
  /** A customer message. */
  z.object({
    type: z.literal('message'),
    id: ExternalId,
    from: TestSender,
    text: Text.nullable(),
    sentAt: IsoDateTime,
    attachments: z.array(InboundAttachment).max(10).default([]),
    replyTo: ExternalId.nullable().default(null),
  }),
  /** A customer reaction to a message. */
  z.object({
    type: z.literal('reaction'),
    id: ExternalId,
    from: TestSender,
    targetMessageId: ExternalId,
    emoji: z.string().max(16).nullable(),
    removed: z.boolean().default(false),
    sentAt: IsoDateTime,
  }),
  /** Delivery status of a message we sent. */
  z.object({
    type: z.literal('status'),
    messageId: ExternalId,
    status: DeliveryStatus,
    occurredAt: IsoDateTime,
    error: z.object({ code: z.string(), message: z.string() }).nullable().default(null),
  }),
  /** Someone at the business answered from the provider's own inbox. */
  z.object({
    type: z.literal('human_reply'),
    customerId: ExternalId,
    messageId: ExternalId,
    text: Text.nullable(),
    occurredAt: IsoDateTime,
  }),
  /** The business removed our access. */
  z.object({
    type: z.literal('revoked'),
    reason: z.string().max(500),
    occurredAt: IsoDateTime,
  }),
]);
export type TestWebhookEvent = z.input<typeof TestWebhookEvent>;

export const TestWebhookBody = z.object({
  /** The receiving account: the test channel's `external_id`. */
  accountId: ExternalId,
  events: z.array(TestWebhookEvent).min(1).max(50),
});
export type TestWebhookBody = z.input<typeof TestWebhookBody>;

function sign(secret: string, timestamp: string, rawBody: string): string {
  // The text is hashed as its UTF-8 bytes: the exact bytes the route received.
  return `v1=${createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex')}`;
}

/** The headers that make `rawBody` a valid test-channel webhook. */
export function signTestWebhook(
  secret: string,
  rawBody: string,
  now: Date = new Date(),
): Record<string, string> {
  const timestamp = String(Math.floor(now.getTime() / 1000));
  return {
    'content-type': 'application/json',
    [TEST_TIMESTAMP_HEADER]: timestamp,
    [TEST_SIGNATURE_HEADER]: sign(secret, timestamp, rawBody),
  };
}

/** A complete, signed webhook request, for the test console and tests. */
export function buildTestWebhookRequest(options: {
  readonly secret: string;
  readonly body: TestWebhookBody;
  readonly url?: string;
  readonly now?: Date;
}): WebhookRequest {
  const rawBody = JSON.stringify(options.body);
  return {
    method: 'POST',
    url: options.url ?? `http://localhost${TEST_HOOK_PATH}`,
    headers: signTestWebhook(options.secret, rawBody, options.now),
    query: {},
    rawBody,
  };
}

/**
 * Checks the signature and the timestamp of a test-channel webhook. The comparison is constant
 * time (`timingSafeEqual` on buffers of equal length; a signature of another length is refused
 * without comparing).
 */
export function verifyTestWebhook(
  request: WebhookRequest,
  secret: string,
  now: Date,
): WebhookVerification {
  if (request.method !== 'POST') return { outcome: 'rejected', reason: 'method_not_allowed' };
  const timestamp = request.headers[TEST_TIMESTAMP_HEADER];
  const signature = request.headers[TEST_SIGNATURE_HEADER];
  if (timestamp === undefined || signature === undefined) {
    return { outcome: 'rejected', reason: 'missing_signature' };
  }
  if (!/^\d{1,12}$/.test(timestamp)) return { outcome: 'rejected', reason: 'bad_timestamp' };
  const skew = Math.abs(now.getTime() / 1000 - Number(timestamp));
  if (skew > TEST_SIGNATURE_TOLERANCE_SECONDS) {
    return { outcome: 'rejected', reason: 'stale_timestamp' };
  }
  const expected = Buffer.from(sign(secret, timestamp, request.rawBody));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { outcome: 'rejected', reason: 'bad_signature' };
  }
  return { outcome: 'verified' };
}
