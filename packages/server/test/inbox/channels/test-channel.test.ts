// The test channel's adapter (step TINBS10; docs/design/part-36.md D5; QINB.12). Ported from the
// owner's repository (`packages/channels/test/src/adapter.test.ts`, see THIRD_PARTY.md): the
// signature (HMAC-SHA256 over `<timestamp>.<body>`, 5 minutes either side, constant-time), every
// event type into the normalized shapes, a body it cannot read, sends once per idempotency key,
// typing and read signals, provider media. Here the secret is the channel's own, passed in the
// channel context, so a short or missing secret is refused at `verify`; added: the registered
// adapter, the sender's email and phone (the proven keys of design 13 L2), a body changed in one
// byte outside ASCII.
import { describe, expect, it } from 'vitest';
import {
  type ChannelContext,
  ParsedWebhook,
  type SendParts,
  type WebhookRequest,
} from '../../../src/inbox/channels/contract.ts';
import { channelAdapter } from '../../../src/inbox/channels/registry.ts';
import {
  createTestChannelAdapter,
  testChannelAdapter,
  testChannelSecret,
} from '../../../src/inbox/channels/test/adapter.ts';
import { MemoryTestTransport } from '../../../src/inbox/channels/test/transport.ts';
import {
  buildTestWebhookRequest,
  signTestWebhook,
  TEST_SIGNATURE_HEADER,
  TEST_TIMESTAMP_HEADER,
  type TestWebhookBody,
  verifyTestWebhook,
} from '../../../src/inbox/channels/test/webhook.ts';

const SECRET = 'test-channel-secret-0123456789';
const NOW = new Date('2026-11-11T18:30:00.000Z');
const ACCOUNT = 'test-account-9a1c3e5f';
const CHANNEL_ID = '1c3e5a7b-9d1f-4b3d-a5f7-6a8c0e2f4b06';
const TENANT_ID = '9a1c3e5f-2b4d-4f6a-8c0e-1d3f5a7b9c03';

const body: TestWebhookBody = {
  accountId: ACCOUNT,
  events: [
    {
      type: 'message',
      id: 'm-1',
      from: { id: 'visitor-1', name: 'Pat' },
      text: 'My roof leaks',
      sentAt: NOW.toISOString(),
    },
  ],
};

function context(secret: unknown = SECRET): ChannelContext {
  return {
    channelId: CHANNEL_ID,
    tenantId: TENANT_ID,
    kind: 'test',
    externalId: ACCOUNT,
    credentials: { secret },
    settings: {},
  };
}

function adapter(transport = new MemoryTestTransport(() => NOW)) {
  return createTestChannelAdapter({ transport, now: () => NOW });
}

function signed(
  payload: TestWebhookBody = body,
  options: { secret?: string; now?: Date } = {},
): WebhookRequest {
  return buildTestWebhookRequest({
    secret: options.secret ?? SECRET,
    body: payload,
    now: options.now ?? NOW,
  });
}

describe('verify', () => {
  it('accepts a correctly signed, fresh request', async () => {
    expect(await adapter().verify?.(signed(), context())).toEqual({ outcome: 'verified' });
  });

  it('accepts a timestamp 5 minutes old or ahead, not one second more', async () => {
    for (const offset of [-300_000, 300_000]) {
      const request = signed(body, { now: new Date(NOW.getTime() + offset) });
      expect(await adapter().verify?.(request, context())).toEqual({ outcome: 'verified' });
    }
  });

  it.each([
    [
      'a wrong secret',
      () => signed(body, { secret: 'another-secret-0123456789' }),
      'bad_signature',
    ],
    [
      'a body changed after signing',
      () => ({ ...signed(), rawBody: signed().rawBody.replace('leaks', 'leak!') }),
      'bad_signature',
    ],
    [
      'a body changed in one character outside ASCII',
      () => {
        const raw = JSON.stringify({ ...body, events: [{ ...body.events[0], text: 'Grüße' }] });
        const headers = signTestWebhook(SECRET, raw, NOW);
        return { ...signed(), headers, rawBody: raw.replace('ü', 'u') };
      },
      'bad_signature',
    ],
    [
      'a stale timestamp',
      () => signed(body, { now: new Date(NOW.getTime() - 301_000) }),
      'stale_timestamp',
    ],
    [
      'a timestamp from the future',
      () => signed(body, { now: new Date(NOW.getTime() + 301_000) }),
      'stale_timestamp',
    ],
    [
      'no signature',
      () => {
        const request = signed();
        const headers = { ...request.headers };
        delete headers[TEST_SIGNATURE_HEADER];
        return { ...request, headers };
      },
      'missing_signature',
    ],
    [
      'a malformed timestamp',
      () => {
        const request = signed();
        return { ...request, headers: { ...request.headers, [TEST_TIMESTAMP_HEADER]: 'soon' } };
      },
      'bad_timestamp',
    ],
    [
      'a truncated signature',
      () => {
        const request = signed();
        return {
          ...request,
          headers: {
            ...request.headers,
            [TEST_SIGNATURE_HEADER]: (request.headers[TEST_SIGNATURE_HEADER] as string).slice(
              0,
              20,
            ),
          },
        };
      },
      'bad_signature',
    ],
    ['a GET request', () => ({ ...signed(), method: 'GET' as const }), 'method_not_allowed'],
  ])('rejects %s', async (_label, build, reason) => {
    expect(await adapter().verify?.(build(), context())).toEqual({ outcome: 'rejected', reason });
  });

  it('refuses without a channel, or with a missing or short secret', async () => {
    const short = 'short';
    const request = signed(body, { secret: short });
    expect(await adapter().verify?.(request, null)).toEqual({
      outcome: 'rejected',
      reason: 'no_secret',
    });
    for (const secret of [short, null, 42]) {
      expect(await adapter().verify?.(request, context(secret))).toEqual({
        outcome: 'rejected',
        reason: 'no_secret',
      });
    }
    expect(testChannelSecret({ secret: SECRET })).toBe(SECRET);
    expect(testChannelSecret(null)).toBeNull();
    // The plain check still works on any secret; the adapter refuses short ones before it.
    expect(verifyTestWebhook(request, short, NOW)).toEqual({ outcome: 'verified' });
  });
});

describe('parse', () => {
  it('turns every event type into the normalized shapes', async () => {
    const parsed = await adapter().parse?.(
      signed({
        accountId: ACCOUNT,
        events: [
          ...body.events,
          {
            type: 'message',
            id: 'm-2',
            from: { id: 'visitor-1' },
            text: null,
            sentAt: NOW.toISOString(),
            attachments: [
              {
                kind: 'image',
                mimeType: 'image/jpeg',
                fileName: 'roof.jpg',
                sizeBytes: 1234,
                source: { type: 'provider_media', mediaId: 'media-1' },
              },
            ],
          },
          {
            type: 'reaction',
            id: 'r-1',
            from: { id: 'visitor-1' },
            targetMessageId: 'out-1',
            emoji: '👍',
            sentAt: NOW.toISOString(),
          },
          { type: 'status', messageId: 'out-1', status: 'read', occurredAt: NOW.toISOString() },
          {
            type: 'human_reply',
            customerId: 'visitor-1',
            messageId: 'h-1',
            text: 'This is Sam from the office',
            occurredAt: NOW.toISOString(),
          },
          { type: 'revoked', reason: 'uninstalled', occurredAt: NOW.toISOString() },
        ],
      }),
    );

    // The route and the stage re-validate with the contract schema; it must pass.
    expect(ParsedWebhook.safeParse(parsed).success).toBe(true);
    expect(parsed?.messages.map((message) => [message.externalMessageId, message.kind])).toEqual([
      ['m-1', 'text'],
      ['m-2', 'media'],
      ['r-1', 'reaction'],
    ]);
    expect(parsed?.messages[0]).toMatchObject({
      channel: 'test',
      externalAccountId: ACCOUNT,
      sender: { externalId: 'visitor-1', displayName: 'Pat', phone: null, email: null },
      text: 'My roof leaks',
    });
    expect(parsed?.messages[2]?.reaction).toEqual({
      targetExternalMessageId: 'out-1',
      emoji: '👍',
      removed: false,
    });
    expect(parsed?.statuses).toEqual([
      expect.objectContaining({ externalMessageId: 'out-1', status: 'read', error: null }),
    ]);
    expect(parsed?.signals.map((signal) => signal.type)).toEqual([
      'human_agent_replied',
      'connection_revoked',
    ]);
    expect(parsed?.signals[0]).toMatchObject({ identityExternalId: 'visitor-1' });
  });

  it("keeps the sender's email and phone, the keys the channel proves", async () => {
    const parsed = await adapter().parse?.(
      signed({
        accountId: ACCOUNT,
        events: [
          {
            type: 'message',
            id: 'm-3',
            from: { id: 'visitor-2', name: 'Kim', email: 'kim@example.com', phone: '+15125550100' },
            text: 'Hi',
            sentAt: NOW.toISOString(),
          },
        ],
      }),
    );
    expect(parsed?.messages[0]?.sender).toEqual({
      externalId: 'visitor-2',
      displayName: 'Kim',
      email: 'kim@example.com',
      phone: '+15125550100',
    });
  });

  it('refuses a body that is not JSON or does not match the schema', async () => {
    await expect(adapter().parse?.({ ...signed(), rawBody: '{nope' })).rejects.toMatchObject({
      code: 'VALIDATION',
      issues: [{ path: 'body', code: 'not_json' }],
    });
    await expect(
      adapter().parse?.({ ...signed(), rawBody: JSON.stringify({ accountId: ACCOUNT }) }),
    ).rejects.toMatchObject({ code: 'VALIDATION', issues: [{ code: 'schema_mismatch' }] });
    await expect(
      adapter().parse?.({
        ...signed(),
        rawBody: JSON.stringify({
          ...body,
          events: [{ ...body.events[0], from: { id: 'v', email: 'no' } }],
        }),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });
});

describe('send', () => {
  const parts: SendParts = {
    message: { kind: 'text', text: 'Hello' },
    conversationId: '5d7f9b1c-3e5a-4c7e-9a1b-2c4e6f8a0b04',
    recipientExternalId: 'visitor-1',
    externalThreadId: null,
    replyToExternalMessageId: null,
    window: { open: true, closesAt: null },
    email: null,
    sentByHuman: false,
  };

  it('delivers once per idempotency key and reports injected failures', async () => {
    const transport = new MemoryTestTransport(() => NOW);
    const channel = adapter(transport);
    const first = await channel.send(context(), parts, 'inbox.send:out-1:0');
    const again = await channel.send(context(), parts, 'inbox.send:out-1:0');
    expect(first.ok && again.ok && first.externalMessageId === again.externalMessageId).toBe(true);
    expect(transport.textsFor(parts.conversationId)).toEqual(['Hello']);
    expect(transport.deliveries[0]).toMatchObject({
      channelId: CHANNEL_ID,
      recipientExternalId: 'visitor-1',
      idempotencyKey: 'inbox.send:out-1:0',
    });

    transport.failNext(1, { code: 'window', retryable: false, windowClosed: true });
    const failed = await channel.send(
      context(),
      { ...parts, message: { kind: 'text', text: 'Late' } },
      'inbox.send:out-2:0',
    );
    expect(failed).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'window', retryable: false, windowClosed: true }),
    });
  });

  it('records typing and read signals and serves provider media', async () => {
    const transport = new MemoryTestTransport(() => NOW);
    const channel = adapter(transport);
    await channel.sendTyping?.(context(), parts, 'on');
    await channel.markRead?.(context(), parts, 'm-1');
    expect(transport.signals.map((signal) => signal.type)).toEqual(['typing_on', 'read']);

    transport.media.set('media-1', { bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/png' });
    const media = await channel.fetchAttachment?.(context(), {
      type: 'provider_media',
      mediaId: 'media-1',
    });
    expect(media?.mimeType).toBe('image/png');
    await expect(
      channel.fetchAttachment?.(context(), { type: 'url', url: 'https://example.com/a' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('is the registered adapter of kind test', () => {
    expect(channelAdapter('test')).toBe(testChannelAdapter);
    expect(testChannelAdapter.capabilities.deliveryStatus).toBe(true);
  });
});
