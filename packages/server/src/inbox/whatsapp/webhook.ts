// The WhatsApp Cloud API webhook as the inbox's normalized shapes (docs/design/part-36.md D7, 13
// L2 and L6; QINB.24, QINB.35; TINB2S04). Ported from the owner's repository
// (`packages/channels/whatsapp/src/webhook.ts`, see THIRD_PARTY.md): the source's `contact` is
// `identity` (`identityExternalId` of `human_agent_replied`), `NormalizedInboundMessage` is
// `NormalizedInbound`, a body it cannot read is `ValidationError` of `@erp/db`, the account-level
// changes are mapped by `events.ts`, and the built-in texts (a shared contact card, a failed
// delivery) come from the inbox catalog.
//
// The webhook, as documented at developers.facebook.com/documentation/business-messaging/whatsapp/
// webhooks (read 2026-11-12 by the source):
//
//   { object: "whatsapp_business_account",
//     entry: [{ id: <WABA id>, changes: [{ field: "messages", value: {
//       messaging_product: "whatsapp",
//       metadata: { display_phone_number, phone_number_id },
//       contacts: [{ profile: { name, username? }, wa_id?, user_id? }],
//       messages: [{ from?, from_user_id?, id, timestamp, type, context?, referral?, <type>: {...} }],
//       statuses: [{ id, status, timestamp, recipient_id?, recipient_user_id?, errors? }] } }] }] }
//
// A person is identified by the business-scoped user id (BSUID, `from_user_id`) when Meta gives
// one, else by the `wa_id` (`from`); `from` (the phone number) is left out for people who adopted
// a username and hide their number. The phone, when given, is the E.164 form (`+` and the
// digits): the key WhatsApp proves for the lead (`PROVEN_KEY_KINDS` of `inbox/leads-resolve.ts`).
// The schemas are lenient on purpose (unknown fields pass, most fields optional): Meta adds fields
// without notice, and a webhook that cannot be read in full must still give what it can.
//
// The app secret's signature is checked by the Meta route (TINB2S06) before anything here runs;
// that route calls `parseWhatsAppEntry` per entry. Nothing here writes: the route stages each
// message with `stageInbound`.
import { ValidationError } from '@erp/db';
import { z } from 'zod';
import type {
  AttachmentKind,
  ChannelSignal,
  DeliveryStatusUpdate,
  NormalizedInbound,
  ParsedWebhook,
} from '../channels/contract.ts';
import { inboxText } from '../text.ts';
import { ACCOUNT_EVENT_FIELDS, accountEventSignals, compact } from './events.ts';

const Str = z.string();
const OptStr = z.string().optional();

const MediaObject = z
  .object({
    id: Str.min(1),
    mime_type: OptStr,
    sha256: OptStr,
    caption: OptStr,
    filename: OptStr,
    url: OptStr,
    voice: z.boolean().optional(),
    animated: z.boolean().optional(),
  })
  .passthrough();

const ErrorObject = z
  .object({
    code: z.number().optional(),
    title: OptStr,
    message: OptStr,
    error_data: z.object({ details: OptStr }).passthrough().optional(),
  })
  .passthrough();

const ContactCard = z
  .object({
    name: z.object({ formatted_name: OptStr, first_name: OptStr }).passthrough().optional(),
    phones: z.array(z.object({ phone: OptStr, wa_id: OptStr }).passthrough()).optional(),
  })
  .passthrough();

export const WhatsAppMessage = z
  .object({
    from: OptStr,
    from_user_id: OptStr,
    id: Str.min(1),
    timestamp: Str,
    type: Str,
    context: z
      .object({
        from: OptStr,
        id: OptStr,
        forwarded: z.boolean().optional(),
        frequently_forwarded: z.boolean().optional(),
      })
      .passthrough()
      .optional(),
    referral: z.record(z.string(), z.unknown()).optional(),
    text: z.object({ body: Str }).passthrough().optional(),
    image: MediaObject.optional(),
    video: MediaObject.optional(),
    audio: MediaObject.optional(),
    document: MediaObject.optional(),
    sticker: MediaObject.optional(),
    location: z
      .object({
        latitude: z.number(),
        longitude: z.number(),
        name: OptStr,
        address: OptStr,
        url: OptStr,
      })
      .passthrough()
      .optional(),
    interactive: z
      .object({
        type: Str,
        button_reply: z.object({ id: Str, title: Str }).passthrough().optional(),
        list_reply: z.object({ id: Str, title: Str, description: OptStr }).passthrough().optional(),
      })
      .passthrough()
      .optional(),
    button: z.object({ payload: OptStr, text: OptStr }).passthrough().optional(),
    reaction: z.object({ message_id: Str, emoji: OptStr }).passthrough().optional(),
    contacts: z.array(ContactCard).optional(),
    errors: z.array(ErrorObject).optional(),
  })
  .passthrough();
export type WhatsAppMessage = z.infer<typeof WhatsAppMessage>;

const WhatsAppStatus = z
  .object({
    id: Str.min(1),
    status: Str,
    timestamp: Str,
    recipient_id: OptStr,
    recipient_user_id: OptStr,
    errors: z.array(ErrorObject).optional(),
  })
  .passthrough();

const Echo = z
  .object({
    from: OptStr,
    to: OptStr,
    to_user_id: OptStr,
    id: Str.min(1),
    timestamp: Str,
    type: OptStr,
    text: z.object({ body: Str }).passthrough().optional(),
  })
  .passthrough();

const ContactProfile = z
  .object({
    profile: z.object({ name: OptStr, username: OptStr }).passthrough().optional(),
    wa_id: OptStr,
    user_id: OptStr,
  })
  .passthrough();
type ContactProfile = z.infer<typeof ContactProfile>;

const MessagesValue = z
  .object({
    metadata: z.object({ phone_number_id: Str.min(1), display_phone_number: OptStr }).passthrough(),
    contacts: z.array(ContactProfile).optional(),
    messages: z.array(z.unknown()).optional(),
    statuses: z.array(z.unknown()).optional(),
    message_echoes: z.array(z.unknown()).optional(),
    errors: z.array(ErrorObject).optional(),
  })
  .passthrough();

/** One `entry` of the webhook: the business account's id and its changes. */
export const WhatsAppEntry = z
  .object({
    id: z.union([z.string(), z.number()]).transform(String),
    time: z.number().optional(),
    changes: z.array(z.object({ field: Str, value: z.unknown() }).passthrough()).default([]),
  })
  .passthrough();

const Envelope = z.object({ object: Str, entry: z.array(z.unknown()) });

/** The `object` of a WhatsApp webhook; other objects are answered with nothing. */
export const WHATSAPP_OBJECT = 'whatsapp_business_account';

/** Seconds since the epoch as an ISO date; a bad value becomes the receiving time. */
function isoFromSeconds(value: string | number | undefined, fallback: Date): string {
  const seconds = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return fallback.toISOString();
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? fallback.toISOString() : date.toISOString();
}

/** "16505551234" → "+16505551234"; anything that is not a phone number → null. */
export function e164(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  const digits = raw.replace(/[\s()+-]/g, '');
  return /^\d{7,15}$/.test(digits) ? `+${digits}` : null;
}

const MEDIA_KINDS: Readonly<Record<string, AttachmentKind>> = {
  image: 'image',
  sticker: 'image',
  video: 'video',
  audio: 'audio',
  document: 'file',
};

/** The most characters of a shared contact card's text. */
const MAX_CONTACT_TEXT = 1000;

function contactCardText(cards: z.infer<typeof ContactCard>[]): string {
  const lines = cards.slice(0, 5).map((card) => {
    const name =
      card.name?.formatted_name ?? card.name?.first_name ?? inboxText('whatsapp.contactUnnamed');
    const phones = (card.phones ?? [])
      .map((phone) => phone.phone)
      .filter((phone): phone is string => typeof phone === 'string' && phone.length > 0)
      .slice(0, 3);
    return phones.length > 0 ? `${name}: ${phones.join(', ')}` : name;
  });
  const key = cards.length === 1 ? 'whatsapp.sharedContact' : 'whatsapp.sharedContacts';
  return inboxText(key, { list: lines.join('; ') }).slice(0, MAX_CONTACT_TEXT);
}

const REFERRAL_KEYS = [
  'source_url',
  'source_id',
  'source_type',
  'headline',
  'body',
  'media_type',
  'ctwa_clid',
] as const;

/** The ad referral's text fields, each at most 500 characters. */
function referralOf(
  referral: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (referral === undefined) return undefined;
  const picked: Record<string, unknown> = {};
  for (const key of REFERRAL_KEYS) {
    const value = referral[key];
    if (typeof value === 'string') picked[key] = value.slice(0, 500);
  }
  return picked;
}

/**
 * One customer message → the normalized shape. Null for what is not a customer message (a
 * `system` notice) or carries no sender.
 */
export function normalizeMessage(
  raw: WhatsAppMessage,
  phoneNumberId: string,
  contacts: readonly ContactProfile[],
  now: Date,
): NormalizedInbound | null {
  const senderId = raw.from_user_id ?? raw.from;
  if (senderId === undefined || senderId.length === 0 || raw.type === 'system') return null;
  const profile =
    contacts.find(
      (person) =>
        (raw.from_user_id !== undefined && person.user_id === raw.from_user_id) ||
        (raw.from !== undefined && person.wa_id === raw.from),
    ) ?? (contacts.length === 1 ? contacts[0] : undefined);
  const forwarded = raw.context?.forwarded === true || raw.context?.frequently_forwarded === true;

  const base: NormalizedInbound = {
    channel: 'whatsapp',
    externalAccountId: phoneNumberId,
    externalMessageId: raw.id,
    externalThreadId: null,
    sender: {
      externalId: senderId,
      displayName: profile?.profile?.name ?? null,
      phone: e164(raw.from ?? profile?.wa_id),
      email: null,
    },
    sentAt: isoFromSeconds(raw.timestamp, now),
    kind: 'text',
    text: null,
    attachments: [],
    location: null,
    interactiveReply: null,
    reaction: null,
    // A forwarded message also has a context, without the id of one of our messages.
    replyToExternalMessageId: raw.context?.id ?? null,
    email: null,
    metadata: compact({
      type: raw.type,
      forwarded: forwarded ? true : undefined,
      frequentlyForwarded: raw.context?.frequently_forwarded === true ? true : undefined,
      referral: referralOf(raw.referral),
      username: profile?.profile?.username,
      errorCode: raw.errors?.[0]?.code,
    }),
  };

  const mediaKind = MEDIA_KINDS[raw.type];
  if (mediaKind !== undefined) {
    const media = raw[raw.type as 'image' | 'video' | 'audio' | 'document' | 'sticker'];
    if (media === undefined) return { ...base, kind: 'unsupported' };
    return {
      ...base,
      kind: 'media',
      text: media.caption !== undefined && media.caption.length > 0 ? media.caption : null,
      attachments: [
        {
          kind: mediaKind,
          mimeType: media.mime_type?.split(';')[0]?.trim() ?? null,
          fileName: media.filename ?? null,
          sizeBytes: null,
          source: { type: 'provider_media', mediaId: media.id },
        },
      ],
      metadata: compact({
        ...base.metadata,
        voice: raw.type === 'audio' && media.voice === true ? true : undefined,
        sticker: raw.type === 'sticker' ? true : undefined,
      }),
    };
  }

  switch (raw.type) {
    case 'text':
      return { ...base, kind: 'text', text: raw.text?.body ?? null };
    case 'location': {
      const location = raw.location;
      if (location === undefined) return { ...base, kind: 'unsupported' };
      return {
        ...base,
        kind: 'location',
        location: {
          latitude: Math.max(-90, Math.min(90, location.latitude)),
          longitude: Math.max(-180, Math.min(180, location.longitude)),
          name: location.name ?? null,
          address: location.address ?? null,
        },
      };
    }
    case 'interactive': {
      const choice = raw.interactive?.button_reply ?? raw.interactive?.list_reply;
      if (choice === undefined) return { ...base, kind: 'unsupported' };
      return {
        ...base,
        kind: 'interactive_reply',
        text: choice.title,
        interactiveReply: { id: choice.id, title: choice.title },
      };
    }
    case 'button': {
      // A quick-reply button of a template: `payload` is what we set, `text` what they saw.
      const title = raw.button?.text ?? raw.button?.payload ?? '';
      return {
        ...base,
        kind: 'interactive_reply',
        text: title.length > 0 ? title : null,
        interactiveReply: { id: raw.button?.payload ?? title, title },
      };
    }
    case 'reaction': {
      if (raw.reaction === undefined) return { ...base, kind: 'unsupported' };
      const emoji = raw.reaction.emoji ?? '';
      return {
        ...base,
        kind: 'reaction',
        reaction: {
          targetExternalMessageId: raw.reaction.message_id,
          emoji: emoji.length > 0 ? emoji : null,
          removed: emoji.length === 0,
        },
      };
    }
    case 'contacts':
      return {
        ...base,
        kind: 'text',
        text:
          raw.contacts !== undefined && raw.contacts.length > 0
            ? contactCardText(raw.contacts)
            : null,
      };
    default:
      // "unsupported", "order", "unknown" and anything Meta adds later: stored and shown.
      return { ...base, kind: 'unsupported' };
  }
}

const STATUSES: ReadonlySet<string> = new Set(['sent', 'delivered', 'read', 'failed']);
/** The most characters of a failed delivery's message. */
const MAX_STATUS_MESSAGE = 500;

/** The result of a webhook with nothing in it. */
const empty = (): {
  messages: NormalizedInbound[];
  statuses: DeliveryStatusUpdate[];
  signals: ChannelSignal[];
} => ({ messages: [], statuses: [], signals: [] });

/** A `messages` or `smb_message_echoes` change: messages, statuses and coexistence echoes. */
function readMessagesChange(value: unknown, now: Date, into: ReturnType<typeof empty>): void {
  const parsed = MessagesValue.safeParse(value);
  if (!parsed.success) return;
  const phoneNumberId = parsed.data.metadata.phone_number_id;
  const contacts = parsed.data.contacts ?? [];
  for (const item of parsed.data.messages ?? []) {
    const message = WhatsAppMessage.safeParse(item);
    if (!message.success) continue;
    const normalized = normalizeMessage(message.data, phoneNumberId, contacts, now);
    if (normalized !== null) into.messages.push(normalized);
  }
  for (const item of parsed.data.statuses ?? []) {
    const status = WhatsAppStatus.safeParse(item);
    if (!status.success || !STATUSES.has(status.data.status)) continue;
    const error = status.data.errors?.[0];
    into.statuses.push({
      channel: 'whatsapp',
      externalAccountId: phoneNumberId,
      externalMessageId: status.data.id,
      status: status.data.status as DeliveryStatusUpdate['status'],
      occurredAt: isoFromSeconds(status.data.timestamp, now),
      error:
        status.data.status === 'failed'
          ? {
              code: error?.code === undefined ? 'provider_failed' : `meta_${error.code}`,
              message: (
                error?.error_data?.details ??
                error?.message ??
                error?.title ??
                inboxText('whatsapp.notDelivered')
              ).slice(0, MAX_STATUS_MESSAGE),
            }
          : null,
    });
  }
  // Coexistence: a person at the business answered from the WhatsApp Business app.
  for (const item of parsed.data.message_echoes ?? []) {
    const echo = Echo.safeParse(item);
    if (!echo.success) continue;
    const identity = echo.data.to_user_id ?? echo.data.to;
    if (identity === undefined || identity.length === 0) continue;
    into.signals.push({
      type: 'human_agent_replied',
      channel: 'whatsapp',
      externalAccountId: phoneNumberId,
      identityExternalId: identity,
      externalMessageId: echo.data.id,
      text: echo.data.text?.body ?? null,
      occurredAt: isoFromSeconds(echo.data.timestamp, now),
    });
  }
}

const isAccountField = (field: string): boolean =>
  (ACCOUNT_EVENT_FIELDS as readonly string[]).includes(field);

/**
 * One `entry` of a verified WhatsApp webhook (the Meta route calls this per entry): its messages,
 * delivery statuses and signals. An entry or a change it cannot read gives nothing, never a
 * guess; it never throws.
 */
export function parseWhatsAppEntry(entry: unknown, now: Date): ParsedWebhook {
  const result = empty();
  const parsed = WhatsAppEntry.safeParse(entry);
  if (!parsed.success) return result;
  const occurredAt = isoFromSeconds(parsed.data.time, now);
  for (const change of parsed.data.changes) {
    if (change.field === 'messages' || change.field === 'smb_message_echoes') {
      readMessagesChange(change.value, now, result);
    } else if (isAccountField(change.field)) {
      result.signals.push(
        ...accountEventSignals(change.field, change.value, parsed.data.id, occurredAt),
      );
    }
  }
  return result;
}

/**
 * Parses a verified webhook body. Throws `ValidationError` for a body that is not a webhook at
 * all (the route answers 400); a webhook of another `object` gives nothing; entries it cannot read
 * are skipped.
 */
export function parseWhatsAppWebhook(rawBody: string, now: Date): ParsedWebhook {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    throw new ValidationError([{ path: 'body', code: 'not_json' }]);
  }
  const envelope = Envelope.safeParse(json);
  if (!envelope.success) {
    throw new ValidationError([{ path: 'body', code: 'not_whatsapp_webhook' }]);
  }
  const result = empty();
  if (envelope.data.object !== WHATSAPP_OBJECT) return result;
  for (const entry of envelope.data.entry) {
    const one = parseWhatsAppEntry(entry, now);
    result.messages.push(...one.messages);
    result.statuses.push(...one.statuses);
    result.signals.push(...one.signals);
  }
  return result;
}
