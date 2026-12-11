// Ported from the owner's repository (packages/channels/email/src/normalize.ts, THIRD_PARTY.md).
// Inbound attachments are not stored in this track: the message carries none, its kind is `media`
// when the email has only attachments, and the text says how many were left out.
import type { AttachmentKind, NormalizedInbound } from '../channels/contract.ts';
import { inboxText } from '../text.ts';
import type { CleanedBody } from './body/clean.ts';
import type { ParsedAddress, ParsedAttachment, ParsedEmail } from './mime/parse.ts';

/** At most this many attachments of one email are kept. */
export const MAX_ATTACHMENTS = 10;
/** Larger files are not kept (a link to the inbox is the way to see them). */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
/** Images embedded in the HTML below this size are logos and signature icons. */
export const MIN_EMBEDDED_IMAGE_BYTES = 20 * 1024;

const SKIPPED_TYPES =
  /^(?:application\/(?:pkcs7-signature|x-pkcs7-signature|pgp-signature|pgp-keys|ms-tnef)|message\/(?:delivery-status|disposition-notification|global-delivery-status)|text\/(?:rfc822-headers|x-vcard|vcard))$/;

export function attachmentKind(mimeType: string): AttachmentKind {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (mimeType.startsWith('video/')) return 'video';
  return 'file';
}

/**
 * The attachments worth keeping: real files and photos, not the logo of a signature, a
 * tracking pixel, a digital signature or a calendar's technical parts.
 */
export function selectAttachments(email: ParsedEmail): ParsedAttachment[] {
  const kept: ParsedAttachment[] = [];
  for (const attachment of email.attachments) {
    if (kept.length >= MAX_ATTACHMENTS) break;
    if (SKIPPED_TYPES.test(attachment.mimeType)) continue;
    if (attachment.bytes.byteLength === 0 || attachment.bytes.byteLength > MAX_ATTACHMENT_BYTES)
      continue;
    const embedded =
      attachment.related || (attachment.disposition === 'inline' && attachment.contentId !== null);
    if (
      embedded &&
      attachment.mimeType.startsWith('image/') &&
      attachment.bytes.byteLength < MIN_EMBEDDED_IMAGE_BYTES
    ) {
      continue;
    }
    kept.push(attachment);
  }
  return kept;
}

export interface InboundEmailInput {
  readonly email: ParsedEmail;
  /** The inbox address: the connection's external account id. */
  readonly inboxAddress: string;
  readonly externalMessageId: string;
  readonly threadKey: string | null;
  /** Who the bot answers (`replyAddressOf`). */
  readonly sender: ParsedAddress;
  readonly body: CleanedBody;
  /** The attachments of the email worth keeping (`selectAttachments`); they are counted, not stored. */
  readonly attachments: readonly ParsedAttachment[];
  /** When the provider received it; used when the Date header is missing or unreadable. */
  readonly receivedAt: Date;
  readonly metadata: Readonly<Record<string, unknown>>;
}

/** The note that says how many attachments were left out. */
function attachmentsNote(count: number): string {
  return count === 1
    ? inboxText('message.attachmentLeftOut')
    : inboxText('message.attachmentsLeftOut', { count });
}

/**
 * The pipeline's inbound message for one customer email. The sender's address is both the
 * identity's external id and its email: the email channel proves the sender address (design 13
 * L2).
 */
export function toInboundMessage(input: InboundEmailInput): NormalizedInbound {
  const { email } = input;
  const body = input.body.text.length > 0 ? input.body.text : null;
  const count = input.attachments.length;
  const text =
    count === 0 ? body : [body, attachmentsNote(count)].filter((x) => x !== null).join('\n\n');
  const headerDate = email.date === null ? null : new Date(email.date);
  // A Date header in the future (a wrong clock) never moves the conversation ahead.
  const sentAt =
    headerDate !== null && headerDate.getTime() <= input.receivedAt.getTime()
      ? headerDate
      : input.receivedAt;
  return {
    channel: 'email',
    externalAccountId: input.inboxAddress,
    externalMessageId: input.externalMessageId,
    externalThreadId: input.threadKey,
    sender: {
      externalId: input.sender.address,
      displayName: input.sender.name,
      phone: null,
      email: input.sender.address,
    },
    sentAt: sentAt.toISOString(),
    kind: body === null && count > 0 ? 'media' : 'text',
    text,
    attachments: [],
    location: null,
    interactiveReply: null,
    reaction: null,
    replyToExternalMessageId: email.inReplyTo,
    email: {
      messageIdHeader: input.externalMessageId,
      inReplyTo: email.inReplyTo,
      references: [...email.references],
      subject: email.subject,
      from: { address: input.sender.address, name: input.sender.name },
      to: email.to.map((item) => ({ address: item.address, name: item.name })),
      cc: email.cc.map((item) => ({ address: item.address, name: item.name })),
    },
    metadata: { ...input.metadata },
  };
}

/** The name the steps that wire the email channel in use. */
export const normalize = toInboundMessage;
