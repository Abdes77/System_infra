// What the Send API (`POST /{page-id}/messages`, Messenger and Instagram accounts linked to a
// Page) is given for one part (docs/design/part-36.md D7; QINB.27, QINB.35; TINB2S05): the text
// with its quick replies and our marker, the messaging type, and sender actions. Ported from the
// owner's repository (`packages/channels/messenger-instagram/src/send.ts` and `messagingTypeFor`
// of its `adapter.ts`, see THIRD_PARTY.md). Pure functions, tested without a network. The input
// is handed to the `meta_messaging` connector's `send_message`, which checks it again and builds
// the envelope (`recipient`, `messaging_type`, the `HUMAN_AGENT` tag) from the source's same
// shapes (`RESPONSE`, `HUMAN_AGENT_TAG`, reused here).
//
// Not ported: `attachmentBody` and `MEDIA_LIMITS` (outbound media uploads are out of scope; a media
// message fails with `media_unavailable`), `appendOptions` (the send job's `optionsAsText` is the
// same rule and is reused) and `senderActionBody` (the connector builds it from `senderAction`).
//
// As documented (read 2026-11-12 by the source): `RESPONSE` inside the standard window,
// `MESSAGE_TAG` with `HUMAN_AGENT` for a person's reply after it (up to seven days); at most 13
// quick replies of 20 characters; Messenger text up to 2,000 characters, Instagram 1,000 bytes.
import type { JsonObject } from '@erp/config';
import { HUMAN_AGENT_TAG, RESPONSE } from '../../connectors/types/meta-messaging.ts';
import {
  CHANNEL_CAPABILITIES,
  type OutboundMessage,
  type SendParts,
} from '../channels/contract.ts';
import { optionsAsText } from '../send/prepare.ts';
import type { MetaMessagingChannel } from './events.ts';

export { HUMAN_AGENT_TAG, RESPONSE };

export type MessagingType = typeof RESPONSE | typeof HUMAN_AGENT_TAG;

/** At most 13 quick replies, titles up to 20 characters (both platforms). */
export const QUICK_REPLY_LIMITS = { maxOptions: 13, maxTitle: 20 } as const;

/** Messenger: 2,000 characters. Instagram: 1,000 characters and 1,000 bytes of UTF-8. */
export const TEXT_LIMITS: Readonly<
  Record<MetaMessagingChannel, { readonly chars: number; readonly bytes: number | null }>
> = {
  messenger: { chars: CHANNEL_CAPABILITIES.messenger.maxTextLength, bytes: null },
  instagram: { chars: CHANNEL_CAPABILITIES.instagram.maxTextLength, bytes: 1000 },
};

/** The most characters of the `metadata` Meta keeps with a message. */
const MAX_METADATA = 1000;

const HOUR_MS = 3_600_000;

const length = (text: string) => [...text].length;
const bytes = (text: string) => new TextEncoder().encode(text).byteLength;

/**
 * Cuts text to the platform's limit (characters, and bytes on Instagram), ending with an ellipsis.
 * The send job already splits at `maxTextLength`; this only guards the rare text whose characters
 * take more than one byte each.
 */
export function fitText(text: string, channel: MetaMessagingChannel): string {
  const limit = TEXT_LIMITS[channel];
  let chars = [...text];
  if (chars.length > limit.chars) chars = [...chars.slice(0, limit.chars - 1), '…'];
  if (limit.bytes !== null) {
    while (chars.length > 1 && bytes(chars.join('')) > limit.bytes) {
      chars = [...chars.slice(0, chars.length - 2), '…'];
    }
  }
  return chars.join('');
}

/**
 * The messaging type of one send. The bot always answers inside the standard window (the
 * pipeline refuses to send otherwise). A person's reply after the standard window has closed
 * goes out with the `HUMAN_AGENT` tag, which allows seven days. `standardWindowOpen` is the
 * pipeline's answer (TINB2S07); without it, the standard window is worked out from the
 * human-agent window's end in `window.closesAt`, and without an end from `window.open`.
 */
export function messagingTypeFor(parts: SendParts, now: Date): MessagingType {
  if (!parts.sentByHuman) return RESPONSE;
  let standardOpen = parts.standardWindowOpen;
  if (standardOpen === undefined) {
    const policy = CHANNEL_CAPABILITIES.messenger.messagingWindow;
    const closesAt = parts.window.closesAt === null ? null : Date.parse(parts.window.closesAt);
    // No end known (the send job before TINB2S07): the window's `open` decides.
    standardOpen =
      closesAt === null || Number.isNaN(closesAt)
        ? parts.window.open
        : now.getTime() < closesAt - (policy.humanAgentHours - policy.hours) * HOUR_MS;
  }
  return standardOpen ? RESPONSE : HUMAN_AGENT_TAG;
}

/**
 * The `message` of a text: the options as quick replies when they all fit, otherwise as lines
 * under the text; the text fitted to the platform; our marker as `metadata`.
 */
export function textMessage(
  channel: MetaMessagingChannel,
  message: Extract<OutboundMessage, { kind: 'text' }>,
  metadata: string,
): JsonObject {
  const options = (message.quickReplies ?? [])
    .map((option) => option.trim())
    .filter((option) => option.length > 0);
  const fits =
    options.length > 0 &&
    options.length <= QUICK_REPLY_LIMITS.maxOptions &&
    new Set(options).size === options.length &&
    options.every((option) => length(option) <= QUICK_REPLY_LIMITS.maxTitle);
  const text = fitText(
    options.length > 0 && !fits ? optionsAsText(message.text, options) : message.text,
    channel,
  );
  return {
    text,
    ...(fits
      ? {
          quick_replies: options.map((title, index) => ({
            content_type: 'text',
            title,
            payload: `qr_${index + 1}`,
          })),
        }
      : {}),
    metadata: metadata.slice(0, MAX_METADATA),
  };
}

/** The `send_message` input of a message to `recipientId` with the messaging type `type`. */
export function sendInput(
  recipientId: string,
  type: MessagingType,
  message: JsonObject,
): JsonObject {
  return { recipientId, message, humanAgent: type === HUMAN_AGENT_TAG };
}

/** The `send_message` input of a sender action (typing, seen). */
export function senderActionInput(
  recipientId: string,
  action: 'typing_on' | 'typing_off' | 'mark_seen',
): JsonObject {
  return { recipientId, senderAction: action };
}
