// The channel adapter contract of the inbox (docs/design/part-36.md D16 and section 11, QINB.6).
// Ported from the owner's repository (packages/core/src/contracts/channel.ts, see THIRD_PARTY.md):
// the source's `contact` is `customer` (or `identity` for a channel identity), `ChannelId` is
// `ChannelKind`, `NormalizedInboundMessage` is `NormalizedInbound`, ids are plain lower-case UUIDs,
// and the adapter has the shape of design 11: `{ kind, capabilities, verify?, parse?, send }`.
//
// An adapter translates between one provider and the normalized shapes below. It holds no tenant
// state and never touches the database: the pipeline resolves the channel, opens its secrets just
// in time and passes them in.
import { z } from 'zod';

export const CHANNEL_KINDS = [
  'whatsapp',
  'instagram',
  'messenger',
  'widget',
  'email',
  'test',
] as const;
export const ChannelKind = z.enum(CHANNEL_KINDS);
export type ChannelKind = z.infer<typeof ChannelKind>;

/** An id made by `newId()`: a lower-case UUID. */
export const Uuid = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
export type Uuid = z.infer<typeof Uuid>;

/** A UTC time or one with an offset, as ISO 8601 text. */
export const IsoDateTime = z.iso.datetime({ offset: true });
export type IsoDateTime = z.infer<typeof IsoDateTime>;

export const ATTACHMENT_KINDS = ['image', 'audio', 'video', 'file'] as const;
export const AttachmentKind = z.enum(ATTACHMENT_KINDS);
export type AttachmentKind = z.infer<typeof AttachmentKind>;

/** Where the bytes of an attachment can be fetched. Downloads happen in a job, not the webhook. */
export const AttachmentSource = z.discriminatedUnion('type', [
  /** Provider media id that needs an authenticated download (WhatsApp, Gmail, Graph). */
  z.object({ type: z.literal('provider_media'), mediaId: z.string().min(1) }),
  /** Short-lived provider URL (Messenger, Instagram). Fetch through the SSRF-safe fetcher. */
  z.object({ type: z.literal('url'), url: z.url() }),
  /**
   * Already in our private storage (widget uploads, email attachments saved at ingest): the
   * `tenant.file_objects` row the system-file writer made. The object store keys bytes by tenant
   * and file id, so no bucket or path is ever named.
   */
  z.object({ type: z.literal('storage'), fileId: Uuid }),
]);
export type AttachmentSource = z.infer<typeof AttachmentSource>;

export const InboundAttachment = z.object({
  kind: AttachmentKind,
  mimeType: z.string().nullable(),
  fileName: z.string().nullable(),
  sizeBytes: z.number().int().nonnegative().nullable(),
  source: AttachmentSource,
});
export type InboundAttachment = z.infer<typeof InboundAttachment>;

export const EmailAddress = z.object({
  address: z.email(),
  name: z.string().nullable(),
});
export type EmailAddress = z.infer<typeof EmailAddress>;

/** Headers needed to thread a reply correctly (RFC 5322). Present only on the email channel. */
export const EmailEnvelope = z.object({
  messageIdHeader: z.string().min(1),
  inReplyTo: z.string().nullable(),
  references: z.array(z.string()),
  subject: z.string(),
  from: EmailAddress,
  to: z.array(EmailAddress),
  cc: z.array(EmailAddress),
});
export type EmailEnvelope = z.infer<typeof EmailEnvelope>;

export const INBOUND_MESSAGE_KINDS = [
  'text',
  'media',
  'location',
  'interactive_reply',
  'story_reply',
  'reaction',
  'unsupported',
] as const;
export const InboundMessageKind = z.enum(INBOUND_MESSAGE_KINDS);
export type InboundMessageKind = z.infer<typeof InboundMessageKind>;

/** The single inbound message shape for every channel. Adapters must produce exactly this. */
export const NormalizedInbound = z.object({
  channel: ChannelKind,
  /** The receiving account at the provider: phone number id, Page id, Instagram account id,
   * inbox address or widget public key. Used to find the channel connection and the tenant. */
  externalAccountId: z.string().min(1),
  /** Provider message id. Unique per connection; the idempotency key for storage. */
  externalMessageId: z.string().min(1),
  /** Provider thread key when one customer can have several threads (email), otherwise null. */
  externalThreadId: z.string().min(1).nullable(),
  sender: z.object({
    /** Stable provider identity: wa_id, PSID, IGSID, widget visitor id or lower-cased email. */
    externalId: z.string().min(1),
    displayName: z.string().nullable(),
    /** E.164 when the channel reveals it. */
    phone: z.string().nullable(),
    email: z.email().nullable(),
  }),
  /** When the customer sent it, according to the provider. */
  sentAt: IsoDateTime,
  kind: InboundMessageKind,
  /** Plain text: the body, a caption, the title of a tapped button, or the cleaned email body. */
  text: z.string().nullable(),
  attachments: z.array(InboundAttachment),
  location: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      name: z.string().nullable(),
      address: z.string().nullable(),
    })
    .nullable(),
  /** A tapped button or list row: `id` is what we sent, `title` is what the customer saw. */
  interactiveReply: z.object({ id: z.string(), title: z.string() }).nullable(),
  reaction: z
    .object({
      targetExternalMessageId: z.string().min(1),
      emoji: z.string().nullable(),
      removed: z.boolean(),
    })
    .nullable(),
  replyToExternalMessageId: z.string().nullable(),
  email: EmailEnvelope.nullable(),
  /** Small channel-specific extras (ad referral, story id). Never credentials. */
  metadata: z.record(z.string(), z.unknown()),
});
export type NormalizedInbound = z.infer<typeof NormalizedInbound>;

export const DELIVERY_STATUSES = ['sent', 'delivered', 'read', 'failed'] as const;
export const DeliveryStatus = z.enum(DELIVERY_STATUSES);
export type DeliveryStatus = z.infer<typeof DeliveryStatus>;

export const DeliveryStatusUpdate = z.object({
  channel: ChannelKind,
  externalAccountId: z.string().min(1),
  externalMessageId: z.string().min(1),
  status: DeliveryStatus,
  occurredAt: IsoDateTime,
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
export type DeliveryStatusUpdate = z.infer<typeof DeliveryStatusUpdate>;

/** Provider events that are not customer messages but change conversation or connection state. */
export const ChannelSignal = z.discriminatedUnion('type', [
  /** A person at the business replied from the provider's own inbox: the bot must hand over. */
  z.object({
    type: z.literal('human_agent_replied'),
    channel: ChannelKind,
    externalAccountId: z.string().min(1),
    identityExternalId: z.string().min(1),
    externalMessageId: z.string().min(1),
    text: z.string().nullable(),
    occurredAt: IsoDateTime,
    /**
     * `external` (the default): the provider says the message came from somewhere else
     * than this app (WhatsApp's coexistence echoes, a Messenger echo with another app id).
     * `unverified`: an echo of a message the business sent that may be one of our own sends
     * (Instagram echoes carry no app id); the pipeline matches it against what it sent
     * before treating it as a person's reply.
     */
    attribution: z.enum(['external', 'unverified']).optional(),
    /**
     * The thread the reply belongs to, on channels where one identity can hold several
     * conversations (email). Absent: the identity's most recent open conversation.
     */
    externalThreadId: z.string().min(1).nullable().optional(),
  }),
  /**
   * The customer's app reported that every message the business sent before `watermark`
   * was delivered or read (Messenger reports deliveries and reads this way, without message
   * ids). The pipeline applies it to the outbound messages of that identity on that account.
   */
  z.object({
    type: z.literal('delivery_watermark'),
    channel: ChannelKind,
    externalAccountId: z.string().min(1),
    identityExternalId: z.string().min(1),
    status: z.enum(['delivered', 'read']),
    watermark: IsoDateTime,
    occurredAt: IsoDateTime,
  }),
  /** The business removed our access (deauthorized app, revoked token, deleted inbox). */
  z.object({
    type: z.literal('connection_revoked'),
    channel: ChannelKind,
    externalAccountId: z.string().min(1),
    reason: z.string(),
    occurredAt: IsoDateTime,
  }),
  /**
   * Anything else the provider reports about an account that the pipeline itself does not
   * act on (a template was approved, the number's quality rating changed, the business
   * removed the app from its WhatsApp account). Handed to the `ProviderEventHandler`
   * registered for the channel. `externalAccountId` is the account the event names, which
   * may be a group account (a WhatsApp Business Account id) rather than a connection's own
   * id. `data` holds ids and classifications only, never customer content or credentials.
   */
  z.object({
    type: z.literal('provider_event'),
    channel: ChannelKind,
    externalAccountId: z.string().min(1),
    event: z.string().min(1).max(100),
    data: z.record(z.string(), z.unknown()),
    occurredAt: IsoDateTime,
  }),
]);
export type ChannelSignal = z.infer<typeof ChannelSignal>;

export const ParsedWebhook = z.object({
  messages: z.array(NormalizedInbound),
  statuses: z.array(DeliveryStatusUpdate),
  signals: z.array(ChannelSignal),
});
export type ParsedWebhook = z.infer<typeof ParsedWebhook>;

/** Framework-free view of an HTTP request so adapters can be tested with recorded fixtures. */
export interface WebhookRequest {
  readonly method: 'GET' | 'POST';
  /** Full request URL; some providers sign it. */
  readonly url: string;
  /** Header names are lower-cased. */
  readonly headers: Readonly<Record<string, string>>;
  readonly query: Readonly<Record<string, string>>;
  /** The exact body text. Signatures are computed over this, never over re-serialized JSON. */
  readonly rawBody: string;
}

export type WebhookVerification =
  | { readonly outcome: 'verified' }
  /** Subscription handshake: answer with this response and do nothing else. */
  | {
      readonly outcome: 'challenge';
      readonly status: number;
      readonly contentType: string;
      readonly body: string;
    }
  /** Bad signature, stale timestamp or wrong verify token. The route answers 401. */
  | { readonly outcome: 'rejected'; readonly reason: string };

export type MessagingWindowPolicy =
  | { readonly type: 'none' }
  | {
      readonly type: 'rolling';
      /** Free-form replies are allowed for this long after the customer's last message. */
      readonly hours: number;
      /** What is possible once the window has closed. */
      readonly outside: 'template_only' | 'human_agent_tag' | 'blocked';
      /** Extended window for tagged human-agent replies, when the platform has one. */
      readonly humanAgentHours: number | null;
    };

export interface ChannelCapabilities {
  /** Drives formatting: short chat messages or a proper email. */
  readonly format: 'chat' | 'email';
  /** Longest text the provider accepts in one message; the pipeline splits longer replies. */
  readonly maxTextLength: number;
  readonly richText: 'none' | 'whatsapp_markdown' | 'html';
  readonly inboundMedia: readonly AttachmentKind[];
  readonly outboundMedia: readonly AttachmentKind[];
  readonly quickReplies: {
    readonly maxOptions: number;
    readonly maxTitleLength: number;
  } | null;
  readonly typingIndicator: boolean;
  readonly readReceipts: boolean;
  readonly deliveryStatus: boolean;
  readonly messagingWindow: MessagingWindowPolicy;
  /** "threads" when one customer can hold several separate conversations (email). */
  readonly threading: 'single' | 'threads';
}

export const WebhookRequestSchema: z.ZodType<WebhookRequest> = z.object({
  method: z.enum(['GET', 'POST']),
  url: z.string().min(1),
  headers: z.record(z.string(), z.string()),
  query: z.record(z.string(), z.string()),
  rawBody: z.string(),
});

export const WebhookVerificationSchema: z.ZodType<WebhookVerification> = z.discriminatedUnion(
  'outcome',
  [
    z.object({ outcome: z.literal('verified') }),
    z.object({
      outcome: z.literal('challenge'),
      status: z.number().int(),
      contentType: z.string(),
      body: z.string(),
    }),
    z.object({ outcome: z.literal('rejected'), reason: z.string() }),
  ],
);

export const ChannelCapabilitiesSchema: z.ZodType<ChannelCapabilities> = z.object({
  format: z.enum(['chat', 'email']),
  maxTextLength: z.number().int().positive(),
  richText: z.enum(['none', 'whatsapp_markdown', 'html']),
  inboundMedia: z.array(AttachmentKind),
  outboundMedia: z.array(AttachmentKind),
  quickReplies: z
    .object({
      maxOptions: z.number().int().positive(),
      maxTitleLength: z.number().int().positive(),
    })
    .nullable(),
  typingIndicator: z.boolean(),
  readReceipts: z.boolean(),
  deliveryStatus: z.boolean(),
  messagingWindow: z.discriminatedUnion('type', [
    z.object({ type: z.literal('none') }),
    z.object({
      type: z.literal('rolling'),
      hours: z.number().positive(),
      outside: z.enum(['template_only', 'human_agent_tag', 'blocked']),
      humanAgentHours: z.number().positive().nullable(),
    }),
  ]),
  threading: z.enum(['single', 'threads']),
});

/**
 * Baseline capabilities per channel, used by the engine and the evaluation harness without
 * importing an adapter. Adapters export their own `capabilities` built from these; the adapters
 * verify every number against the vendor's current documentation.
 */
export const CHANNEL_CAPABILITIES = {
  whatsapp: {
    format: 'chat',
    maxTextLength: 4096,
    richText: 'whatsapp_markdown',
    inboundMedia: ['image', 'audio', 'video', 'file'],
    outboundMedia: ['image', 'audio', 'video', 'file'],
    quickReplies: { maxOptions: 3, maxTitleLength: 20 },
    typingIndicator: true,
    readReceipts: true,
    deliveryStatus: true,
    messagingWindow: {
      type: 'rolling',
      hours: 24,
      outside: 'template_only',
      humanAgentHours: null,
    },
    threading: 'single',
  },
  instagram: {
    format: 'chat',
    maxTextLength: 1000,
    richText: 'none',
    inboundMedia: ['image', 'audio', 'video', 'file'],
    outboundMedia: ['image'],
    quickReplies: { maxOptions: 13, maxTitleLength: 20 },
    typingIndicator: true,
    readReceipts: true,
    deliveryStatus: true,
    messagingWindow: {
      type: 'rolling',
      hours: 24,
      outside: 'human_agent_tag',
      humanAgentHours: 168,
    },
    threading: 'single',
  },
  messenger: {
    format: 'chat',
    maxTextLength: 2000,
    richText: 'none',
    inboundMedia: ['image', 'audio', 'video', 'file'],
    outboundMedia: ['image', 'file'],
    quickReplies: { maxOptions: 13, maxTitleLength: 20 },
    typingIndicator: true,
    readReceipts: true,
    deliveryStatus: true,
    messagingWindow: {
      type: 'rolling',
      hours: 24,
      outside: 'human_agent_tag',
      humanAgentHours: 168,
    },
    threading: 'single',
  },
  widget: {
    format: 'chat',
    maxTextLength: 2000,
    richText: 'none',
    inboundMedia: ['image'],
    outboundMedia: ['image'],
    quickReplies: { maxOptions: 4, maxTitleLength: 40 },
    typingIndicator: true,
    readReceipts: false,
    deliveryStatus: false,
    messagingWindow: { type: 'none' },
    threading: 'single',
  },
  email: {
    format: 'email',
    maxTextLength: 100_000,
    richText: 'html',
    inboundMedia: ['image', 'audio', 'video', 'file'],
    outboundMedia: ['image', 'file'],
    quickReplies: null,
    typingIndicator: false,
    readReceipts: false,
    deliveryStatus: false,
    messagingWindow: { type: 'none' },
    threading: 'threads',
  },
  test: {
    format: 'chat',
    maxTextLength: 2000,
    richText: 'none',
    inboundMedia: ['image'],
    outboundMedia: ['image'],
    quickReplies: { maxOptions: 4, maxTitleLength: 40 },
    typingIndicator: true,
    readReceipts: true,
    deliveryStatus: true,
    messagingWindow: { type: 'none' },
    threading: 'single',
  },
} as const satisfies Record<ChannelKind, ChannelCapabilities>;

/** Whether free-form sending is allowed right now, computed by the pipeline per conversation. */
export const MessagingWindowState = z.object({
  open: z.boolean(),
  /** Null when the channel has no window. */
  closesAt: IsoDateTime.nullable(),
});
export type MessagingWindowState = z.infer<typeof MessagingWindowState>;

/**
 * A stored channel with its secrets opened for the duration of one call. The pipeline builds it
 * from the channel record, its settings and its sealed secrets; the adapter never reads the
 * database.
 */
export interface ChannelContext<TCredentials = unknown, TSettings = unknown> {
  readonly channelId: Uuid;
  readonly tenantId: Uuid;
  readonly kind: ChannelKind;
  /** The receiving account at the provider (the same value as `externalAccountId` inbound). */
  readonly externalId: string;
  /** Opened secrets. Never log, never return to a browser, never put in a job payload. */
  readonly credentials: TCredentials;
  readonly settings: TSettings;
}

export const OutboundMessage = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text'),
    text: z.string(),
    /** Rendered as buttons where the channel supports them, otherwise appended as text. */
    quickReplies: z.array(z.string()).optional(),
  }),
  z.object({
    kind: z.literal('media'),
    mediaKind: AttachmentKind,
    /** Location in our private storage; the adapter uploads or signs a URL as needed. */
    storage: z.object({ bucket: z.string().min(1), path: z.string().min(1) }),
    mimeType: z.string(),
    caption: z.string().nullable(),
  }),
  z.object({
    /** Pre-approved template, used when the messaging window is closed (WhatsApp). */
    kind: z.literal('template'),
    templateName: z.string().min(1),
    languageCode: z.string().min(1),
    /** Positional body parameters ({{1}}, {{2}}...), in order. */
    variables: z.array(z.string()),
    /** Named body parameters ({{first_name}}); used instead of `variables` when present. */
    namedVariables: z.record(z.string(), z.string()).optional(),
  }),
  z.object({
    kind: z.literal('email'),
    subject: z.string(),
    text: z.string(),
    html: z.string(),
    /** Others to copy (reply to all); never the customer or the inbox itself. */
    cc: z.array(EmailAddress).optional(),
    /** The sender's display name. */
    fromName: z.string().nullable().optional(),
  }),
]);
export type OutboundMessage = z.infer<typeof OutboundMessage>;

/**
 * What `send` is given for one provider message (design 11's `parts`): the message and where it
 * goes. Splitting long text is the send job's work, so one `SendParts` is one provider message.
 */
export const SendParts = z.object({
  message: OutboundMessage,
  conversationId: Uuid,
  /** The customer's identity at the provider (the same value as `sender.externalId` inbound). */
  recipientExternalId: z.string().min(1),
  externalThreadId: z.string().nullable(),
  replyToExternalMessageId: z.string().nullable(),
  window: MessagingWindowState,
  /** Threading headers for replies on the email channel. */
  email: EmailEnvelope.pick({
    inReplyTo: true,
    references: true,
    subject: true,
  }).nullable(),
  /** True when a person, not the bot, wrote the message (enables the human-agent tag). */
  sentByHuman: z.boolean(),
  /**
   * Whether the channel's standard window (without the human-agent extension) is open now.
   * Absent: the adapter decides from `window`.
   */
  standardWindowOpen: z.boolean().optional(),
});
export type SendParts = z.infer<typeof SendParts>;

export const SendFailure = z.object({
  /** Provider error code when there is one, otherwise a short stable slug. */
  code: z.string().min(1),
  message: z.string(),
  retryable: z.boolean(),
  retryAfterSeconds: z.number().nonnegative().nullable(),
  /** True when the provider refused because the messaging window is closed. */
  windowClosed: z.boolean(),
});
export type SendFailure = z.infer<typeof SendFailure>;

export const SendResult = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    externalMessageId: z.string().min(1),
    sentAt: IsoDateTime,
    /**
     * The provider's own id of what was sent, when it differs from `externalMessageId` (Gmail's
     * message id, while the email is known by its Message-ID). Recorded with the message, so the
     * channel can recognize its own sent copy even if the provider rewrote the headers.
     */
    providerMessageId: z.string().min(1).optional(),
  }),
  z.object({ ok: z.literal(false), error: SendFailure }),
]);
export type SendResult = z.infer<typeof SendResult>;

export interface ChannelAdapter {
  readonly kind: ChannelKind;
  readonly capabilities: ChannelCapabilities;

  /**
   * Checks the signature or handshake. Must use a constant-time comparison. A bad request is
   * answered with `rejected` (the route returns 401), never by throwing. `ctx` is the channel
   * when the route knows it before verifying, null when one app-wide webhook serves many
   * channels (the secret is then the platform's).
   */
  verify?(req: WebhookRequest, ctx: ChannelContext | null): Promise<WebhookVerification>;

  /**
   * Turns a verified payload into normalized messages, delivery statuses and signals. Throws a
   * `ValidationError` for a payload it cannot read (400); anything else thrown is a 500, so the
   * provider retries.
   */
  parse?(req: WebhookRequest): Promise<ParsedWebhook>;

  /**
   * Sends exactly one provider message. `idempotencyKey` is `inbox.send:<message_id>:<part>`;
   * pass it to providers that accept one. Report failures in the `SendResult`; anything thrown
   * is treated as a retryable failure.
   */
  send(channel: ChannelContext, parts: SendParts, idempotencyKey: string): Promise<SendResult>;

  /** Shows or hides the typing indicator, where the channel has one. */
  sendTyping?(channel: ChannelContext, parts: SendParts, state: 'on' | 'off'): Promise<void>;

  /** Marks a customer message as read, where the channel has read receipts. */
  markRead?(channel: ChannelContext, parts: SendParts, externalMessageId: string): Promise<void>;

  /**
   * The person's name at the provider, for a new identity whose messages carry none (Messenger
   * and Instagram send only an id). Null when the provider gives none or refuses. The ingest
   * calls it at most once per new identity of a channel with a connection, with no transaction
   * open; a failure leaves the name empty and never stops the ingest (TINB2S05).
   */
  profileName?(channel: ChannelContext, identityExternalId: string): Promise<string | null>;

  /** Downloads an inbound attachment that is not yet in our storage. */
  fetchAttachment?(
    channel: ChannelContext,
    source: AttachmentSource,
  ): Promise<{ readonly bytes: Uint8Array; readonly mimeType: string }>;
}
