// Messenger (`object: "page"`) and Instagram Direct (`object: "instagram"`) webhooks of the
// Messenger Platform as the inbox's normalized shapes (docs/design/part-36.md D7, 13 L2; QINB.27,
// QINB.35; TINB2S05). Ported from the owner's repository
// (`packages/channels/messenger-instagram/src/webhook.ts`, see THIRD_PARTY.md): the source's
// `contactExternalId` is `identityExternalId`, `NormalizedInboundMessage` is `NormalizedInbound`, a
// body it cannot read is `ValidationError` of `@erp/db`, the `policy_enforcement` case is mapped by
// `events.ts`, and a per-entry `parseMetaMessagingEntry` serves the Meta route (TINB2S06).
//
// The webhooks, as documented at developers.facebook.com/documentation/business-messaging/
// messenger-platform/webhooks and .../instagram-messaging/webhooks (read 2026-11-12 by the source):
//
//   { object, entry: [{ id: <Page id | Instagram account id>, time, messaging: [event],
//                       standby?: [event] }] }
//   event = { sender: { id }, recipient: { id }, timestamp (ms), message | postback |
//             reaction | delivery | read | policy_enforcement | ... }
//
// Customers are identified by their Page-scoped id (PSID) on Messenger and their Instagram-scoped
// id (IGSID) on Instagram; neither proves a phone or an address (`PROVEN_KEY_KINDS`). Messages the
// business sends come back as echoes (`message.is_echo`): Messenger's carry the sending app's id,
// Instagram's do not. Events in `standby` arrive while another app controls the conversation
// (Conversation Routing): they are marked `standby` in `metadata`, for the guard (`guard.ts`). The
// schemas are lenient on purpose: Meta adds fields without notice, and what cannot be read is
// skipped, never guessed. The app secret's signature is checked by the Meta route before anything
// here runs; nothing here writes.
import { ValidationError } from '@erp/db';
import { z } from 'zod';
import type {
  AttachmentKind,
  ChannelSignal,
  DeliveryStatusUpdate,
  InboundAttachment,
  NormalizedInbound,
  ParsedWebhook,
} from '../channels/contract.ts';
import { compact } from '../whatsapp/events.ts';
import { PAGE_INBOX_APP_IDS, SEND_METADATA_PREFIX } from './credentials.ts';
import { type MetaMessagingChannel, policyEnforcementSignal } from './events.ts';

export type { MetaMessagingChannel };

/** The `object` of each platform's webhook. */
export const OBJECT_OF: Readonly<Record<MetaMessagingChannel, string>> = {
  messenger: 'page',
  instagram: 'instagram',
};

const Str = z.string();
const OptStr = z.string().optional();
const Id = z.union([z.string(), z.number()]).transform(String);

const Attachment = z
  .object({
    type: Str,
    title: z.string().nullable().optional(),
    url: z.string().nullable().optional(),
    payload: z
      .object({
        url: z.string().nullable().optional(),
        title: z.string().nullable().optional(),
        sticker_id: Id.optional(),
        id: Id.optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();

const Message = z
  .object({
    mid: OptStr,
    text: OptStr,
    is_echo: z.boolean().optional(),
    is_deleted: z.boolean().optional(),
    is_unsupported: z.boolean().optional(),
    is_self: z.boolean().optional(),
    app_id: Id.optional(),
    metadata: OptStr,
    quick_reply: z.object({ payload: Id.optional() }).passthrough().optional(),
    reply_to: z
      .object({
        mid: OptStr,
        story: z.object({ url: OptStr, id: Id.optional() }).passthrough().optional(),
      })
      .passthrough()
      .optional(),
    attachments: z.array(z.unknown()).optional(),
    referral: z.record(z.string(), z.unknown()).optional(),
    admin_text: OptStr,
  })
  .passthrough();
type Message = z.infer<typeof Message>;

const Party = z.object({ id: Id.optional(), user_ref: OptStr }).passthrough();
const MetaTime = z.union([z.number(), z.string()]);

const Event = z
  .object({
    sender: Party.optional(),
    recipient: Party.optional(),
    timestamp: MetaTime.optional(),
    message: z.unknown().optional(),
    postback: z
      .object({ mid: OptStr, title: OptStr, payload: OptStr, referral: z.unknown().optional() })
      .passthrough()
      .optional(),
    reaction: z
      .object({ mid: Str.min(1), action: OptStr, reaction: OptStr, emoji: OptStr })
      .passthrough()
      .optional(),
    delivery: z
      .object({ mids: z.array(Str).optional(), watermark: MetaTime.optional() })
      .passthrough()
      .optional(),
    read: z.object({ mid: OptStr, watermark: MetaTime.optional() }).passthrough().optional(),
    policy_enforcement: z.unknown().optional(),
  })
  .passthrough();
type Event = z.infer<typeof Event>;

/** One `entry` of the webhook: the Page's or the account's id and its events. */
export const MetaMessagingEntry = z
  .object({
    id: Id,
    time: MetaTime.optional(),
    messaging: z.array(z.unknown()).optional(),
    standby: z.array(z.unknown()).optional(),
  })
  .passthrough();

const Envelope = z.object({ object: Str, entry: z.array(z.unknown()) });

/**
 * Meta's timestamps are milliseconds (seconds in a few older payloads, and strings in the
 * postback reference). A bad value becomes the receiving time.
 */
export function isoFromMetaTime(value: string | number | undefined, fallback: Date): string {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number) || number <= 0) return fallback.toISOString();
  const ms = number < 1e12 ? number * 1000 : number;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? fallback.toISOString() : date.toISOString();
}

/** Thumbs-up stickers (Messenger's "like" button sends one of these). */
const LIKE_STICKERS: ReadonlySet<string> = new Set([
  '369239263222822',
  '369239343222814',
  '369239383222810',
]);

const MEDIA_KINDS: Readonly<Partial<Record<string, AttachmentKind>>> = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  file: 'file',
  sticker: 'image',
};

/** Shared content: a link, a post, a reel. Recorded as metadata, never downloaded. */
const SHARE_TYPES: ReadonlySet<string> = new Set([
  'fallback',
  'share',
  'post',
  'ig_post',
  'reel',
  'ig_reel',
  'template',
  'media',
]);

/** The most attachments read of one message. */
const MAX_ATTACHMENTS = 10;

function httpsUrl(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined || raw.length === 0 || raw.length > 4000) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/** The ad or link referral's text fields, each at most 300 characters. */
function referralOf(raw: unknown): Record<string, unknown> | undefined {
  if (raw === null || typeof raw !== 'object') return undefined;
  const referral = raw as Record<string, unknown>;
  const picked: Record<string, unknown> = {};
  for (const key of ['ref', 'ad_id', 'source', 'type']) {
    const value = referral[key];
    if (typeof value === 'string' || typeof value === 'number') {
      picked[key] = String(value).slice(0, 300);
    }
  }
  const context = referral.ads_context_data;
  if (context !== null && typeof context === 'object') {
    const title = (context as Record<string, unknown>).ad_title;
    if (typeof title === 'string') picked.ad_title = title.slice(0, 300);
  }
  return Object.keys(picked).length > 0 ? picked : undefined;
}

interface ReadAttachments {
  attachments: InboundAttachment[];
  shares: { type: string; url: string | null; title: string | null }[];
  likeSticker: boolean;
  sticker: boolean;
  storyMention: string | null;
  ephemeral: boolean;
}

function addMedia(list: InboundAttachment[], kind: AttachmentKind, url: string): void {
  list.push({
    kind,
    mimeType: null,
    fileName: null,
    sizeBytes: null,
    source: { type: 'url', url },
  });
}

function readAttachments(raw: readonly unknown[]): ReadAttachments {
  const parsed = raw.flatMap((item) => {
    const one = Attachment.safeParse(item);
    return one.success ? [one.data] : [];
  });
  // Until the sticker transition ends, a sticker comes as both `sticker` and `image`.
  const stickerIds = new Set(
    parsed
      .filter((item) => item.type === 'sticker')
      .map((item) => item.payload?.sticker_id)
      .filter((id): id is string => id !== undefined),
  );
  const result: ReadAttachments = {
    attachments: [],
    shares: [],
    likeSticker: false,
    sticker: false,
    storyMention: null,
    ephemeral: false,
  };
  for (const item of parsed.slice(0, MAX_ATTACHMENTS)) {
    const url = httpsUrl(item.payload?.url ?? item.url);
    const stickerId = item.payload?.sticker_id;
    if (item.type === 'image' && stickerId !== undefined && stickerIds.has(stickerId)) continue;
    if (stickerId !== undefined && LIKE_STICKERS.has(stickerId)) {
      result.likeSticker = true;
      continue;
    }
    if (item.type === 'ephemeral') {
      result.ephemeral = true;
      continue;
    }
    if (item.type === 'story_mention' || item.type === 'story' || item.type === 'ig_story') {
      result.storyMention = url;
      if (url !== null) addMedia(result.attachments, 'image', url);
      continue;
    }
    const kind = MEDIA_KINDS[item.type];
    if (kind !== undefined && url !== null) {
      if (item.type === 'sticker' || stickerId !== undefined) result.sticker = true;
      addMedia(result.attachments, kind, url);
      continue;
    }
    if (SHARE_TYPES.has(item.type) || kind !== undefined) {
      result.shares.push({
        type: item.type,
        url: url === null ? null : url.slice(0, 500),
        title: (item.payload?.title ?? item.title ?? null)?.slice(0, 200) ?? null,
      });
    }
  }
  return result;
}

interface ParseContext {
  readonly channel: MetaMessagingChannel;
  /** Our Meta app id (`META_APP_ID`): echoes with it are our own sends. */
  readonly appId: string | null;
  readonly now: Date;
}

interface Collected {
  messages: NormalizedInbound[];
  statuses: DeliveryStatusUpdate[];
  signals: ChannelSignal[];
}

const empty = (): Collected => ({ messages: [], statuses: [], signals: [] });

function baseMessage(
  ctx: ParseContext,
  accountId: string,
  senderId: string,
  externalMessageId: string,
  sentAt: string,
  metadata: Record<string, unknown>,
): NormalizedInbound {
  return {
    channel: ctx.channel,
    externalAccountId: accountId,
    externalMessageId,
    externalThreadId: null,
    sender: { externalId: senderId, displayName: null, phone: null, email: null },
    sentAt,
    kind: 'text',
    text: null,
    attachments: [],
    location: null,
    interactiveReply: null,
    reaction: null,
    replyToExternalMessageId: null,
    email: null,
    metadata: compact(metadata),
  };
}

/**
 * An echo of a message the business sent: ours (skipped), or a person's reply from Meta's inbox.
 * An echo whose `app_id` is another app's than `META_APP_ID` is `external`; an echo without an
 * app id (Instagram), or with one we cannot judge because `META_APP_ID` is not set, is
 * `unverified` (the pipeline matches it against what it sent), except the Page inbox's own ids.
 */
function readEcho(
  ctx: ParseContext,
  accountId: string,
  event: Event,
  message: Message,
  occurredAt: string,
  out: Collected,
): void {
  const identity = event.recipient?.id;
  const mid = message.mid;
  if (identity === undefined || identity.length === 0 || mid === undefined || mid.length === 0) {
    return;
  }
  const appId = message.app_id ?? null;
  const ourMetadata = message.metadata?.startsWith(SEND_METADATA_PREFIX) === true;
  // Our own send: the app id says so, or our marker came back and no app id contradicts it.
  if (appId !== null && ctx.appId !== null && appId === ctx.appId) return;
  if (ourMetadata && (appId === null || ctx.appId === null)) return;
  const attribution: 'external' | 'unverified' =
    appId !== null && (ctx.appId !== null || PAGE_INBOX_APP_IDS.has(appId))
      ? 'external'
      : 'unverified';
  out.signals.push({
    type: 'human_agent_replied',
    channel: ctx.channel,
    externalAccountId: accountId,
    identityExternalId: identity,
    externalMessageId: mid,
    text: message.text !== undefined && message.text.length > 0 ? message.text : null,
    occurredAt,
    attribution,
  });
}

function readMessage(
  ctx: ParseContext,
  accountId: string,
  event: Event,
  standby: boolean,
  out: Collected,
): void {
  const parsed = Message.safeParse(event.message);
  if (!parsed.success) return;
  const message = parsed.data;
  const occurredAt = isoFromMetaTime(event.timestamp, ctx.now);
  if (message.is_echo === true) {
    readEcho(ctx, accountId, event, message, occurredAt, out);
    return;
  }
  const senderId = event.sender?.id;
  const mid = message.mid;
  // A handoff notice (admin_text only), a deleted message or a test message to oneself is not
  // something a customer said.
  if (
    senderId === undefined ||
    senderId.length === 0 ||
    mid === undefined ||
    mid.length === 0 ||
    message.is_deleted === true ||
    message.is_self === true ||
    senderId === accountId
  ) {
    return;
  }
  const read = readAttachments(message.attachments ?? []);
  const text = message.text !== undefined && message.text.trim().length > 0 ? message.text : null;
  const story = message.reply_to?.story;
  const base = baseMessage(ctx, accountId, senderId, mid, occurredAt, {
    standby: standby ? true : undefined,
    referral: referralOf(message.referral),
    shares: read.shares.length > 0 ? read.shares : undefined,
    sticker: read.sticker || read.likeSticker ? true : undefined,
    story:
      story !== undefined
        ? compact({ reply: true, id: story.id })
        : read.storyMention !== null
          ? { mention: true }
          : undefined,
  });
  const withReply: NormalizedInbound = {
    ...base,
    replyToExternalMessageId: message.reply_to?.mid ?? null,
  };

  if (message.quick_reply !== undefined && text !== null) {
    const payload = message.quick_reply.payload ?? text;
    out.messages.push({
      ...withReply,
      kind: 'interactive_reply',
      text,
      interactiveReply: { id: payload.slice(0, 1000), title: text.slice(0, 200) },
    });
    return;
  }
  if (story !== undefined || read.storyMention !== null) {
    out.messages.push({ ...withReply, kind: 'story_reply', text, attachments: read.attachments });
    return;
  }
  if (read.attachments.length > 0) {
    out.messages.push({ ...withReply, kind: 'media', text, attachments: read.attachments });
    return;
  }
  if (text !== null) {
    out.messages.push({ ...withReply, kind: 'text', text });
    return;
  }
  if (read.likeSticker) {
    out.messages.push({ ...withReply, kind: 'text', text: '👍' });
    return;
  }
  // A share without words, disappearing media, or something the API cannot show: stored and
  // shown in the inbox, and the bot can ask the customer to describe it.
  out.messages.push({
    ...withReply,
    kind: 'unsupported',
    metadata: compact({
      ...withReply.metadata,
      ephemeral: read.ephemeral ? true : undefined,
      unsupported: message.is_unsupported === true ? true : undefined,
    }),
  });
}

function readEvent(
  ctx: ParseContext,
  accountId: string,
  raw: unknown,
  standby: boolean,
  out: Collected,
): void {
  const checked = Event.safeParse(raw);
  if (!checked.success) return;
  const event = checked.data;
  const occurredAt = isoFromMetaTime(event.timestamp, ctx.now);
  const customer = event.sender?.id;

  if (event.message !== undefined) {
    readMessage(ctx, accountId, event, standby, out);
    return;
  }
  if (event.postback !== undefined) {
    // A Get Started button, a persistent menu item or an ice breaker. Without a sender id (a
    // `user_ref` from a plugin) there is nobody to answer.
    if (customer === undefined || customer.length === 0 || customer === accountId) return;
    const title = event.postback.title ?? event.postback.payload ?? '';
    if (title.length === 0) return;
    const mid = event.postback.mid ?? `postback:${customer}:${String(event.timestamp ?? '')}`;
    const message = baseMessage(ctx, accountId, customer, mid, occurredAt, {
      standby: standby ? true : undefined,
      postback: true,
      referral: referralOf(event.postback.referral),
    });
    out.messages.push({
      ...message,
      kind: 'interactive_reply',
      text: title.slice(0, 1000),
      interactiveReply: {
        id: (event.postback.payload ?? title).slice(0, 1000),
        title: title.slice(0, 200),
      },
    });
    return;
  }
  if (event.reaction !== undefined) {
    if (customer === undefined || customer.length === 0 || customer === accountId) return;
    const removed = event.reaction.action === 'unreact';
    const emoji = event.reaction.emoji ?? null;
    // A reaction has no id of its own: one per message, person, time and action.
    const id = `reaction:${event.reaction.mid}:${customer}:${String(event.timestamp ?? '')}:${removed ? 'u' : 'r'}`;
    const message = baseMessage(ctx, accountId, customer, id.slice(0, 500), occurredAt, {
      standby: standby ? true : undefined,
      reaction: event.reaction.reaction,
    });
    out.messages.push({
      ...message,
      kind: 'reaction',
      reaction: {
        targetExternalMessageId: event.reaction.mid,
        emoji: removed || emoji === null || emoji.length === 0 ? null : emoji,
        removed,
      },
    });
    return;
  }
  if (event.delivery !== undefined) {
    for (const mid of event.delivery.mids ?? []) {
      if (mid.length === 0) continue;
      out.statuses.push({
        channel: ctx.channel,
        externalAccountId: accountId,
        externalMessageId: mid,
        status: 'delivered',
        occurredAt,
        error: null,
      });
    }
    if (customer !== undefined && customer.length > 0 && event.delivery.watermark !== undefined) {
      out.signals.push({
        type: 'delivery_watermark',
        channel: ctx.channel,
        externalAccountId: accountId,
        identityExternalId: customer,
        status: 'delivered',
        watermark: isoFromMetaTime(event.delivery.watermark, ctx.now),
        occurredAt,
      });
    }
    return;
  }
  if (event.read !== undefined) {
    if (event.read.mid !== undefined && event.read.mid.length > 0) {
      // Instagram's messaging_seen names the message.
      out.statuses.push({
        channel: ctx.channel,
        externalAccountId: accountId,
        externalMessageId: event.read.mid,
        status: 'read',
        occurredAt,
        error: null,
      });
    }
    if (customer !== undefined && customer.length > 0 && event.read.watermark !== undefined) {
      out.signals.push({
        type: 'delivery_watermark',
        channel: ctx.channel,
        externalAccountId: accountId,
        identityExternalId: customer,
        status: 'read',
        watermark: isoFromMetaTime(event.read.watermark, ctx.now),
        occurredAt,
      });
    }
    return;
  }
  if (event.policy_enforcement !== undefined) {
    const signal = policyEnforcementSignal(
      ctx.channel,
      accountId,
      event.policy_enforcement,
      occurredAt,
    );
    if (signal !== null) out.signals.push(signal);
  }
  // Referrals without a message, opt-ins, handovers, edits: nothing for the inbox to do.
}

export interface MetaMessagingParseOptions {
  readonly channel: MetaMessagingChannel;
  /** Our Meta app id (`META_APP_ID`); null when it is not set. */
  readonly appId?: string | null;
  readonly now: Date;
}

/**
 * One `entry` of a verified Messenger or Instagram webhook (the Meta route calls this per entry):
 * its messages, statuses and signals, `standby` events marked. An entry it cannot read gives
 * nothing; it never throws.
 */
export function parseMetaMessagingEntry(
  entry: unknown,
  options: MetaMessagingParseOptions,
): ParsedWebhook {
  const out = empty();
  const parsed = MetaMessagingEntry.safeParse(entry);
  if (!parsed.success) return out;
  const ctx: ParseContext = {
    channel: options.channel,
    appId: options.appId ?? null,
    now: options.now,
  };
  for (const event of parsed.data.messaging ?? [])
    readEvent(ctx, parsed.data.id, event, false, out);
  for (const event of parsed.data.standby ?? []) readEvent(ctx, parsed.data.id, event, true, out);
  return out;
}

/**
 * Parses a verified webhook body for one channel. Throws `ValidationError` for a body that is not
 * a Messenger Platform webhook at all (the route answers 400); a webhook of the other platform's
 * object gives nothing; entries it cannot read are skipped.
 */
export function parseMetaMessagingWebhook(
  rawBody: string,
  options: MetaMessagingParseOptions,
): ParsedWebhook {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    throw new ValidationError([{ path: 'body', code: 'not_json' }]);
  }
  const envelope = Envelope.safeParse(json);
  if (!envelope.success) {
    throw new ValidationError([{ path: 'body', code: 'not_meta_messaging_webhook' }]);
  }
  const out = empty();
  if (envelope.data.object !== OBJECT_OF[options.channel]) return out;
  for (const entry of envelope.data.entry) {
    const one = parseMetaMessagingEntry(entry, options);
    out.messages.push(...one.messages);
    out.statuses.push(...one.statuses);
    out.signals.push(...one.signals);
  }
  return out;
}
