import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHANNEL_CAPABILITIES,
  CHANNEL_KINDS,
  type ChannelAdapter,
  type ChannelCapabilities,
  ChannelCapabilitiesSchema,
  ChannelSignal,
  NormalizedInbound,
  ParsedWebhook,
  SendResult,
  Uuid,
  WebhookVerificationSchema,
} from '../../src/inbox/channels/contract.ts';
import {
  channelAdapter,
  registerChannel,
  resetChannelRegistryForTests,
} from '../../src/inbox/channels/registry.ts';
import {
  MAX_CHANNELS_PER_TENANT,
  MAX_OUTBOUND_PER_CHANNEL_PER_DAY,
} from '../../src/inbox/limits.ts';
import { inboxText } from '../../src/inbox/text.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

const textMessage = {
  channel: 'whatsapp',
  externalAccountId: '106540352242922',
  externalMessageId: 'wamid.HBgLMTU1NTU1NTAxMjMVAgASGBQzQTdCNUQ4',
  externalThreadId: null,
  sender: { externalId: '15555550123', displayName: 'Pat', phone: '+15555550123', email: null },
  sentAt: '2026-11-11T18:30:00.000Z',
  kind: 'text',
  text: 'Hi, my water heater is leaking',
  attachments: [],
  location: null,
  interactiveReply: null,
  reaction: null,
  replyToExternalMessageId: null,
  email: null,
  metadata: {},
} as const;

/** A message override with one image whose source is `{ type: 'storage', ...source }`. */
const storageAttachment = (source: Record<string, string>) => ({
  attachments: [
    {
      kind: 'image',
      mimeType: null,
      fileName: null,
      sizeBytes: null,
      source: { type: 'storage', ...source },
    },
  ],
});

describe('NormalizedInbound', () => {
  it('accepts a plain text message', () => {
    expect(NormalizedInbound.parse(textMessage)).toEqual(textMessage);
  });

  it('accepts a photo with a provider media reference', () => {
    const parsed = NormalizedInbound.parse({
      ...textMessage,
      kind: 'media',
      text: 'here is the panel',
      attachments: [
        {
          kind: 'image',
          mimeType: 'image/jpeg',
          fileName: null,
          sizeBytes: 482_113,
          source: { type: 'provider_media', mediaId: '1234567890' },
        },
      ],
    });
    expect(parsed.attachments[0]?.source).toEqual({
      type: 'provider_media',
      mediaId: '1234567890',
    });
  });

  it('accepts an attachment already in our storage by its file id alone', () => {
    const fileId = '0193a5d2-7c4e-7f00-8a1b-2c3d4e5f6a7b';
    const parsed = NormalizedInbound.parse({
      ...textMessage,
      channel: 'email',
      kind: 'media',
      attachments: [
        {
          kind: 'file',
          mimeType: 'application/pdf',
          fileName: 'quote.pdf',
          sizeBytes: 12,
          source: { type: 'storage', fileId },
        },
      ],
    });
    expect(parsed.attachments[0]?.source).toEqual({ type: 'storage', fileId });
  });

  it('accepts an email with its threading headers', () => {
    const parsed = NormalizedInbound.parse({
      ...textMessage,
      channel: 'email',
      externalAccountId: 'office@acmeroofing.example',
      externalMessageId: '<CAF1234@mail.example.com>',
      externalThreadId: 'thread-18c2',
      sender: {
        externalId: 'pat@example.com',
        displayName: 'Pat Doe',
        phone: null,
        email: 'pat@example.com',
      },
      email: {
        messageIdHeader: '<CAF1234@mail.example.com>',
        inReplyTo: null,
        references: [],
        subject: 'Roof leak estimate',
        from: { address: 'pat@example.com', name: 'Pat Doe' },
        to: [{ address: 'office@acmeroofing.example', name: null }],
        cc: [],
      },
    });
    expect(parsed.email?.subject).toBe('Roof leak estimate');
  });

  it.each([
    ['an empty provider message id', { externalMessageId: '' }],
    ['an unknown channel', { channel: 'sms' }],
    ['a timestamp without an offset', { sentAt: '2026-11-11 18:30:00' }],
    [
      'an out-of-range location',
      { location: { latitude: 120, longitude: 0, name: null, address: null } },
    ],
    [
      'an attachment source we cannot fetch',
      {
        attachments: [
          {
            kind: 'image',
            mimeType: null,
            fileName: null,
            sizeBytes: null,
            source: { type: 'ftp' },
          },
        ],
      },
    ],
    [
      'a storage source with a bucket and a path',
      storageAttachment({ bucket: 'b', path: 'a.jpg' }),
    ],
    ['a storage source whose file id is no UUID', storageAttachment({ fileId: 'a/b/photo.jpg' })],
    [
      'a storage source with an upper-case file id',
      storageAttachment({ fileId: '0193A5D2-7C4E-7F00-8A1B-2C3D4E5F6A7B' }),
    ],
  ])('rejects %s', (_label, override) => {
    expect(NormalizedInbound.safeParse({ ...textMessage, ...override }).success).toBe(false);
  });

  it('requires adapters to state every field, so nothing is silently dropped', () => {
    const { metadata: _metadata, ...withoutMetadata } = textMessage;
    expect(NormalizedInbound.safeParse(withoutMetadata).success).toBe(false);
  });
});

describe('ParsedWebhook', () => {
  it('carries messages, delivery statuses and signals together', () => {
    const parsed = ParsedWebhook.parse({
      messages: [textMessage],
      statuses: [
        {
          channel: 'whatsapp',
          externalAccountId: '106540352242922',
          externalMessageId: 'wamid.OUT1',
          status: 'delivered',
          occurredAt: '2026-11-11T18:31:00.000Z',
          error: null,
        },
      ],
      signals: [
        {
          type: 'human_agent_replied',
          channel: 'messenger',
          externalAccountId: 'page-1',
          identityExternalId: 'psid-1',
          externalMessageId: 'm_echo_1',
          text: null,
          occurredAt: '2026-11-11T18:32:00.000Z',
        },
      ],
    });
    expect(parsed.messages).toHaveLength(1);
    expect(parsed.statuses[0]?.status).toBe('delivered');
    expect(parsed.signals[0]?.type).toBe('human_agent_replied');
  });
});

describe('CHANNEL_CAPABILITIES', () => {
  const entries = Object.entries(CHANNEL_CAPABILITIES) as [string, ChannelCapabilities][];

  it('covers every channel', () => {
    expect(Object.keys(CHANNEL_CAPABILITIES).sort()).toEqual([...CHANNEL_KINDS].sort());
  });

  it('is internally consistent', () => {
    for (const [channel, caps] of entries) {
      expect(caps.maxTextLength, channel).toBeGreaterThan(0);
      if (caps.format === 'email') {
        expect(caps.quickReplies, channel).toBeNull();
        expect(caps.typingIndicator, channel).toBe(false);
        expect(caps.threading, channel).toBe('threads');
      }
      if (caps.messagingWindow.type === 'rolling') {
        expect(caps.messagingWindow.hours, channel).toBeGreaterThan(0);
        if (caps.messagingWindow.outside === 'human_agent_tag') {
          expect(caps.messagingWindow.humanAgentHours, channel).toBeGreaterThan(
            caps.messagingWindow.hours,
          );
        }
      }
    }
  });

  it('gives every Meta messaging channel a 24-hour window', () => {
    for (const channel of ['whatsapp', 'instagram', 'messenger'] as const) {
      expect(CHANNEL_CAPABILITIES[channel].messagingWindow).toMatchObject({
        type: 'rolling',
        hours: 24,
      });
    }
  });
});

describe("the contract's other schemas", () => {
  it('describes every baseline capability set', () => {
    for (const caps of Object.values(CHANNEL_CAPABILITIES)) {
      expect(ChannelCapabilitiesSchema.safeParse(caps).success).toBe(true);
    }
  });

  it('accepts the three webhook verification outcomes and nothing else', () => {
    expect(WebhookVerificationSchema.safeParse({ outcome: 'verified' }).success).toBe(true);
    expect(
      WebhookVerificationSchema.safeParse({
        outcome: 'challenge',
        status: 200,
        contentType: 'text/plain',
        body: 'abc',
      }).success,
    ).toBe(true);
    expect(WebhookVerificationSchema.safeParse({ outcome: 'rejected', reason: 'x' }).success).toBe(
      true,
    );
    expect(WebhookVerificationSchema.safeParse({ outcome: 'maybe' }).success).toBe(false);
  });

  it('reads a delivery watermark signal for an identity', () => {
    const signal = {
      type: 'delivery_watermark',
      channel: 'messenger',
      externalAccountId: 'page-1',
      identityExternalId: 'psid-1',
      status: 'read',
      watermark: '2026-11-11T18:30:00.000Z',
      occurredAt: '2026-11-11T18:31:00.000Z',
    };
    expect(ChannelSignal.parse(signal)).toEqual(signal);
  });

  it('reads send results', () => {
    expect(
      SendResult.safeParse({ ok: true, externalMessageId: 'm1', sentAt: '2026-11-11T18:30:00Z' })
        .success,
    ).toBe(true);
    expect(
      SendResult.safeParse({
        ok: false,
        error: {
          code: 'x',
          message: '',
          retryable: true,
          retryAfterSeconds: null,
          windowClosed: false,
        },
      }).success,
    ).toBe(true);
    expect(SendResult.safeParse({ ok: true }).success).toBe(false);
  });

  it('takes plain lower-case UUIDs as ids', () => {
    expect(Uuid.safeParse('0190b0c2-5a3e-7c1f-8a2b-3c4d5e6f7a8b').success).toBe(true);
    expect(Uuid.safeParse('0190B0C2-5A3E-7C1F-8A2B-3C4D5E6F7A8B').success).toBe(false);
    expect(Uuid.safeParse('cnv_123').success).toBe(false);
  });
});

describe('the channel registry', () => {
  const adapter = (kind: ChannelAdapter['kind']): ChannelAdapter => ({
    kind,
    capabilities: CHANNEL_CAPABILITIES[kind],
    send: async () => ({ ok: true, externalMessageId: 'm', sentAt: '2026-11-11T18:30:00Z' }),
  });

  // The registry starts with the built-in adapters (email): every case starts from an empty one.
  beforeEach(() => resetChannelRegistryForTests());
  afterEach(() => resetChannelRegistryForTests());

  it('returns the adapter registered for a kind', () => {
    const test = adapter('test');
    registerChannel(test);
    expect(channelAdapter('test')).toBe(test);
  });

  it('throws for a kind nothing is registered for', () => {
    expect(() => channelAdapter('email')).toThrow(
      inboxText('error.inbox_channel_unknown', { kind: 'email' }),
    );
  });

  it('throws on a second registration of a kind', () => {
    registerChannel(adapter('email'));
    expect(() => registerChannel(adapter('email'))).toThrow(
      inboxText('error.inbox_channel_registered', { kind: 'email' }),
    );
  });
});

describe('inboxText', () => {
  it('returns the text of a key and fills its values', () => {
    expect(inboxText('channelKind.email')).toBe('Email');
    expect(inboxText('message.attachmentsLeftOut', { count: 3 })).toBe(
      '3 attachments were left out.',
    );
  });

  it('throws for a missing key', () => {
    expect(() => inboxText('error.no_such_code')).toThrow('no text for');
    expect(() => inboxText('error')).toThrow('no text for');
    expect(() => inboxText('constructor')).toThrow('no text for');
  });

  it('throws when a value is missing', () => {
    expect(() => inboxText('message.attachmentsLeftOut')).toThrow('needs the value');
  });

  it('has a name for every channel kind and the texts of the design', () => {
    for (const kind of CHANNEL_KINDS)
      expect(inboxText(`channelKind.${kind}`).length).toBeGreaterThan(0);
    for (const code of [
      'inbox_not_bound',
      'inbox_type_missing',
      'inbox_field_missing',
      'inbox_field_type',
      'inbox_binding_stale',
      'inbox_route_taken',
      'inbox_no_channel',
      'suppressed',
    ]) {
      expect(inboxText(`error.${code}`, { key: 'k' }).length).toBeGreaterThan(0);
    }
    expect(inboxText('conversation.untitled')).not.toBe('');
    expect(inboxText('lead.unknown')).not.toBe('');
  });
});

describe('limits', () => {
  it('keeps the defaults of the spec', () => {
    expect(MAX_CHANNELS_PER_TENANT).toBe(20);
    expect(MAX_OUTBOUND_PER_CHANNEL_PER_DAY).toBe(2000);
  });
});
