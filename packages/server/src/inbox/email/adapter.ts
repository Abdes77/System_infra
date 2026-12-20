// The channel adapter of kind `email` (docs/design/part-36.md D10 and section 11). Inbound mail
// does not come through a webhook: the poll job (TINBS08) reads the mailbox through
// `MailboxPort`. `send` turns one outbound message into an RFC 5322 email in the customer's
// thread (In-Reply-To, References, our Message-ID derived from the idempotency key, so a retried
// send carries the same id) and sends it through the channel's own SMTP (`SmtpPort`), never
// through the platform's email provider. A failure is a `SendResult` with a code and a catalog
// text: no password, no server text (which may quote customer data) and no address is logged,
// thrown or returned.
//
// Ported from the owner's customer-support repository (`packages/channels/email/src/adapter.ts`,
// THIRD_PARTY.md): the IMAP and SMTP parts only; Gmail and Microsoft Graph are left out, and so
// is the copy into Sent (the channel's settings have no Sent folder).
import { createHash } from 'node:crypto';
import { EgressError } from '@erp/egress';
import { MailSocketError } from '../../adapters/mail-socket.ts';
import {
  CHANNEL_CAPABILITIES,
  type ChannelAdapter,
  type ChannelContext,
  type SendFailure,
  type SendParts,
  type SendResult,
} from '../channels/contract.ts';
import { inboxText } from '../text.ts';
import { domainOf, normalizeAddress } from './addresses.ts';
import { emailChannelSettingsSchema } from './config.ts';
import { EmailChannelSecrets, openChannelSmtp } from './mailbox.ts';
import { buildEmail, type OutgoingAttachment } from './mime/build.ts';
import { outboundMessageId, replySubject } from './thread.ts';

/**
 * Reads the file of an outbound attachment from the platform's storage (injected, like the
 * source's media reader). Without one, a media message is refused (`media_unavailable`).
 */
export type EmailMediaReader = (
  channel: ChannelContext,
  location: { readonly bucket: string; readonly path: string },
) => Promise<{ readonly bytes: Uint8Array; readonly mimeType: string; readonly fileName: string }>;

export interface EmailAdapterDeps {
  readonly media?: EmailMediaReader;
  readonly clock?: () => Date;
}

/**
 * The loop token of a channel: its settings' token, else one derived from the channel id. It
 * marks every email the channel sends (header `X-HSRB-Loop`), so the poll knows its own mail.
 */
export function channelLoopToken(channel: { channelId: string; settings: unknown }): string {
  const parsed = emailChannelSettingsSchema.safeParse(channel.settings);
  if (parsed.success && parsed.data.loopToken !== undefined) return parsed.data.loopToken;
  return createHash('sha256')
    .update(`inbox.email.loop:${channel.channelId}`)
    .digest('hex')
    .slice(0, 32);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Plain text as HTML; `dir="auto"` lets the reader's program pick the direction. */
function plainHtml(text: string): string {
  const body = text
    .split(/\n\s*\n/)
    .map((block) => `<div>${escapeHtml(block.trim()).replace(/\n/g, '<br>')}</div>`)
    .join('<div><br></div>');
  return `<div dir="auto" style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222222">${body}</div>`;
}

function failure(code: string, textKey: string, retryable: boolean): SendResult {
  const error: SendFailure = {
    code,
    message: inboxText(textKey),
    retryable,
    retryAfterSeconds: null,
    windowClosed: false,
  };
  return { ok: false, error };
}

const RETRYABLE_EGRESS = new Set(['dns_failed', 'timeout', 'connect_failed']);

/** The coded failure of a thrown error; nothing of its text is kept. */
function asFailure(error: unknown): SendResult {
  if (error instanceof MailSocketError) {
    if (error.code === 'auth_failed') return failure('auth_failed', 'error.login_failed', false);
    if (error.responseCode !== undefined) {
      return failure(`smtp_${error.responseCode}`, 'error.send_failed', error.retryable);
    }
    const reach = ['tls', 'timeout', 'connect_failed'].includes(error.code);
    return failure(
      `smtp_${error.code}`,
      reach ? 'error.connection_failed' : 'error.send_failed',
      error.retryable,
    );
  }
  if (error instanceof EgressError) {
    return failure(
      `mail_host_${error.code}`,
      'error.connection_failed',
      RETRYABLE_EGRESS.has(error.code),
    );
  }
  return failure('send_error', 'error.send_failed', true);
}

/** The email channel's adapter; `deps` are for the app (media) and tests (clock). */
export function createEmailAdapter(deps: EmailAdapterDeps = {}): ChannelAdapter {
  const clock = deps.clock ?? (() => new Date());

  async function send(
    channel: ChannelContext,
    parts: SendParts,
    idempotencyKey: string,
  ): Promise<SendResult> {
    const settings = emailChannelSettingsSchema.safeParse(channel.settings);
    const secrets = EmailChannelSecrets.safeParse(channel.credentials);
    const inbox = normalizeAddress(channel.externalId);
    if (!settings.success || !secrets.success || inbox === null) {
      return failure('not_connected', 'error.email_not_connected', false);
    }
    const recipient = normalizeAddress(parts.recipientExternalId);
    if (recipient === null) {
      return failure('invalid_recipient', 'error.email_recipient_invalid', false);
    }
    if (idempotencyKey.length === 0) throw new TypeError('send: an idempotency key is required');

    const message = parts.message;
    let subject = replySubject(parts.email?.subject ?? null);
    let text: string;
    let html: string | null;
    let cc: { address: string; name: string | null }[] = [];
    let fromName = settings.data.fromName;
    const attachments: OutgoingAttachment[] = [];
    switch (message.kind) {
      case 'email':
        subject = message.subject.trim().length > 0 ? message.subject : subject;
        text = message.text;
        html = message.html.length > 0 ? message.html : plainHtml(message.text);
        cc = (message.cc ?? []).map((item) => ({ address: item.address, name: item.name }));
        fromName = message.fromName ?? fromName;
        break;
      case 'text':
        text = message.text;
        html = plainHtml(message.text);
        break;
      case 'media': {
        if (deps.media === undefined) {
          return failure('media_unavailable', 'error.email_media_unavailable', false);
        }
        try {
          const file = await deps.media(channel, message.storage);
          attachments.push({ fileName: file.fileName, mimeType: file.mimeType, bytes: file.bytes });
        } catch {
          return failure('media_missing', 'error.email_media_unavailable', false);
        }
        text = message.caption ?? '';
        html = text.length > 0 ? plainHtml(text) : null;
        break;
      }
      case 'template':
        return failure('unsupported', 'error.email_unsupported', false);
    }

    const messageId = outboundMessageId({
      connectionId: channel.channelId,
      idempotencyKey,
      domain: domainOf(inbox) ?? 'localhost',
    });
    // Never copy the inbox itself or the customer twice; one copy per address.
    const copied: { address: string; name: string | null }[] = [];
    for (const item of cc) {
      const address = normalizeAddress(item.address);
      if (address === null || address === recipient || address === inbox) continue;
      if (copied.some((c) => c.address === address)) continue;
      copied.push({ address, name: item.name });
    }
    let raw: Buffer;
    try {
      raw = await buildEmail({
        from: { address: inbox, name: fromName },
        to: [{ address: recipient, name: null }],
        cc: copied,
        subject,
        text,
        html,
        messageId,
        inReplyTo: parts.email?.inReplyTo ?? null,
        references: parts.email?.references ?? [],
        date: clock(),
        loopToken: channelLoopToken(channel),
        attachments,
      });
    } catch {
      return failure('invalid_message', 'error.send_failed', false);
    }

    try {
      const smtp = await openChannelSmtp(settings.data, secrets.data);
      try {
        const answer = await smtp.send(
          { from: inbox, recipients: [recipient, ...copied.map((item) => item.address)] },
          raw,
        );
        // The customer refused while a copy went out: not sent to the customer, not retried.
        const refused = answer.rejected.map((a) => normalizeAddress(a));
        if (refused.includes(recipient)) {
          return failure('recipient_refused', 'error.email_recipient_refused', false);
        }
      } finally {
        await smtp.close();
      }
    } catch (error) {
      return asFailure(error);
    }
    return { ok: true, externalMessageId: messageId, sentAt: clock().toISOString() };
  }

  return { kind: 'email', capabilities: CHANNEL_CAPABILITIES.email, send };
}

/** The adapter the registry holds (no media reader yet: media messages are refused). */
export const emailAdapter: ChannelAdapter = createEmailAdapter();
