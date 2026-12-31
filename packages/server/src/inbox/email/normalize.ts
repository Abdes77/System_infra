// Ported from the owner's repository (packages/channels/email/src/normalize.ts, THIRD_PARTY.md).
// Inbound attachments (TINB2S08b): the poll writes each kept attachment (`selectAttachments`) with
// `storeSystemAttachment`, the one writer of system files (`keepAttachments`), and the message
// carries it as a reference `{ type: 'storage', fileId }`; `inbox.media.fetch` adds it to the
// message record. One the writer refuses (a type the inbox does not keep), or for which the
// workspace has no room under its storage limit (`inboundRoom`, TINB4S08g), is a catalog note in
// the text. The kind is `media` when the email has only attachments.
import type { Actor, TenantDb } from '@erp/db';
import { storeSystemAttachment } from '../../files/system-file.ts';
import type { AttachmentKind, InboundAttachment, NormalizedInbound } from '../channels/contract.ts';
import { inboundRoom } from '../storage.ts';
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

/** The kept attachments of an email as stored: their references, and how many were refused. */
export interface KeptAttachments {
  readonly attachments: readonly InboundAttachment[];
  readonly notStored: number;
}

/**
 * Writes each kept attachment of an email (`selectAttachments`) with `storeSystemAttachment` in
 * the tenant of `db`, its scan queued; answers their references and the number refused, those past
 * the workspace's storage limit among them. The limit is read only when there is one to keep.
 */
export async function keepAttachments(
  db: TenantDb,
  actor: Actor,
  kept: readonly ParsedAttachment[],
): Promise<KeptAttachments> {
  const attachments: InboundAttachment[] = [];
  let notStored = 0;
  const hasRoom = inboundRoom(db);
  for (const attachment of kept.slice(0, MAX_ATTACHMENTS)) {
    if (!(await hasRoom(attachment.bytes.byteLength))) {
      notStored += 1;
      continue;
    }
    const stored = await storeSystemAttachment(db, actor, {
      bytes: attachment.bytes,
      name: attachment.fileName ?? '',
      declaredType: attachment.mimeType,
    });
    if ('refused' in stored) {
      notStored += 1;
      continue;
    }
    attachments.push({
      kind: attachmentKind(attachment.mimeType),
      mimeType: attachment.mimeType,
      fileName: attachment.fileName,
      sizeBytes: attachment.bytes.byteLength,
      source: { type: 'storage', fileId: stored.fileId },
    });
  }
  return { attachments, notStored };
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
  /** The kept attachments as stored (`keepAttachments`): references to their files. */
  readonly attachments: readonly InboundAttachment[];
  /** How many kept attachments were not stored; each is a note in the text. */
  readonly notStored?: number;
  /** When the provider received it; used when the Date header is missing or unreadable. */
  readonly receivedAt: Date;
  readonly metadata: Readonly<Record<string, unknown>>;
}

/** One catalog note per attachment that was not stored. */
function notStoredNotes(count: number): string | null {
  if (count <= 0) return null;
  return Array.from({ length: count }, () => inboxText('message.attachmentNotStored')).join('\n');
}

/**
 * The pipeline's inbound message for one customer email. The sender's address is both the
 * identity's external id and its email: the email channel proves the sender address (design 13
 * L2).
 */
export function toInboundMessage(input: InboundEmailInput): NormalizedInbound {
  const { email } = input;
  const body = input.body.text.length > 0 ? input.body.text : null;
  const notes = notStoredNotes(input.notStored ?? 0);
  const count = input.attachments.length + (input.notStored ?? 0);
  const text = notes === null ? body : [body, notes].filter((x) => x !== null).join('\n\n');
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
    attachments: input.attachments.map((attachment) => ({
      ...attachment,
      source: { ...attachment.source },
    })),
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
