// The mailbox and SMTP ports of the email channel (docs/design/part-36.md D6, D9, D10): what the
// poll job (TINBS08), the send job and the channel test procedure use to read a mailbox and send
// from it. Both run over the checked socket of `adapters/mail-socket.ts` (the only file that
// loads `imapflow` and `nodemailer`); `mailTransport()` is the factory, and tests replace it with
// `setMailTransportForTests` (fakes) or reach local servers through the mail socket's own seam.
// Errors are those of the mail socket (`MailSocketError`, `EgressError`): a code, never a
// password or a server's text.
//
// Ported from the owner's customer-support repository (`providers/imap.ts`, IMAP and SMTP parts,
// THIRD_PARTY.md): the sessions are the mail socket's; listing and fetching are split so the poll
// can store one message at a time.
import { z } from 'zod';
import {
  checkSmtp,
  type ImapMessage,
  type ImapSession,
  MAX_MESSAGE_BYTES,
  type MailCredentials,
  type MailServerAddress,
  openImap,
  openSmtp,
} from '../../adapters/mail-socket.ts';
import type { EmailChannelSettings } from './config.ts';
import { normalizeMessageId } from './thread.ts';

/** The secrets of an email channel, sealed with `sealChannelSecrets` (design D8). */
export const EMAIL_SECRET_NAMES = ['imapPassword', 'smtpPassword'] as const;
export const EmailChannelSecrets = z.object({
  imapPassword: z.string().min(1).max(1024),
  smtpPassword: z.string().min(1).max(1024),
});
export type EmailChannelSecrets = z.infer<typeof EmailChannelSecrets>;

export interface MailboxFolder {
  path: string;
  specialUse: string | null;
}

/** The open folder: its UIDVALIDITY (as text, it may exceed 2^53) and the next UID. */
export interface MailboxState {
  uidValidity: string;
  uidNext: number;
}

/** A message the listing found: its UID and size; `tooLarge` above 10 MiB (never downloaded). */
export interface MailboxEntry {
  uid: number;
  size: number;
  tooLarge: boolean;
}

/** One message: the raw bytes, or null when it is over 10 MiB and was not downloaded. */
export interface MailboxMessage {
  uid: number;
  size: number;
  raw: Uint8Array | null;
}

/** One logged-in IMAP session. The caller must `close()` it. */
export interface MailboxPort {
  /** The folders of the mailbox (the connect check looks for `\Sent`). */
  folders(): Promise<MailboxFolder[]>;
  /** Opens a folder read-only (nothing is marked as read) and reads its UIDVALIDITY. */
  open(folder: string): Promise<MailboxState>;
  /** The messages of the open folder with a UID above `afterUid`, oldest first, at most `limit`. */
  listAfter(afterUid: number, limit: number): Promise<MailboxEntry[]>;
  /** One message of the open folder; null when it is no longer there. */
  fetch(uid: number): Promise<MailboxMessage | null>;
  close(): Promise<void>;
}

export interface SmtpEnvelope {
  /** MAIL FROM: the mailbox address. */
  from: string;
  /** RCPT TO: every address the message goes to. */
  recipients: readonly string[];
}

/** The server's answer as data: the recipients it took and refused, and the message's id. */
export interface SmtpSendResult {
  accepted: string[];
  rejected: string[];
  /** The Message-ID header of the raw message sent (`<id@domain>`), null when it has none. */
  messageId: string | null;
}

/** One logged-in SMTP session. The caller must `close()` it. */
export interface SmtpPort {
  /** Sends one raw MIME message with its envelope; a total refusal throws `MailSocketError`. */
  send(envelope: SmtpEnvelope, raw: Uint8Array): Promise<SmtpSendResult>;
  close(): Promise<void>;
}

/** The factory of the ports. */
export interface MailTransport {
  openMailbox(server: MailServerAddress, credentials: MailCredentials): Promise<MailboxPort>;
  openSmtp(server: MailServerAddress, credentials: MailCredentials): Promise<SmtpPort>;
  /** Logs in over SMTP without sending: the connect check. */
  checkSmtp(server: MailServerAddress, credentials: MailCredentials): Promise<void>;
}

/** Downloaded messages a listing keeps for `fetch`, at most this many bytes. */
export const MAILBOX_CACHE_BYTES = 16 * 1024 * 1024;

/**
 * A `MailboxPort` over a mail socket session. The session can only fetch "the next messages
 * after a UID", which downloads them, so the listing steps one message at a time (at most one
 * message of 10 MiB in flight) and keeps the downloaded bytes, up to MAILBOX_CACHE_BYTES, for
 * the `fetch` that follows; a message past that budget is downloaded again by its `fetch`.
 */
/**
 * A message the size listing saw but whose download found nothing (it was expunged in between):
 * the mail socket answers no bytes for a size it would have downloaded. It is gone, not too large.
 */
function vanished(message: ImapMessage): boolean {
  return message.source === null && message.size <= MAX_MESSAGE_BYTES;
}

export function mailboxOverSession(session: ImapSession): MailboxPort {
  const cache = new Map<number, MailboxMessage>();
  let cached = 0;
  const forget = () => {
    cache.clear();
    cached = 0;
  };
  return {
    folders: () => session.folders(),
    async open(folder) {
      forget();
      return session.open(folder);
    },
    async listAfter(afterUid, limit) {
      if (!Number.isSafeInteger(afterUid) || afterUid < 0) {
        throw new TypeError('listAfter: the cursor is a UID of 0 or more');
      }
      forget();
      const out: MailboxEntry[] = [];
      let cursor = afterUid;
      while (out.length < Math.max(0, limit)) {
        const [next] = await session.fetchAfter(cursor, 1);
        if (next === undefined || next.uid <= cursor) break;
        cursor = next.uid;
        if (vanished(next)) continue;
        const tooLarge = next.source === null || next.size > MAX_MESSAGE_BYTES;
        out.push({ uid: next.uid, size: next.size, tooLarge });
        if (
          !tooLarge &&
          next.source !== null &&
          cached + next.source.byteLength <= MAILBOX_CACHE_BYTES
        ) {
          cache.set(next.uid, { uid: next.uid, size: next.size, raw: next.source });
          cached += next.source.byteLength;
        }
      }
      return out;
    },
    async fetch(uid) {
      if (!Number.isSafeInteger(uid) || uid < 1) throw new TypeError('fetch: a UID of 1 or more');
      const hit = cache.get(uid);
      if (hit !== undefined) {
        cache.delete(uid);
        cached -= hit.raw?.byteLength ?? 0;
        return hit;
      }
      const [found] = await session.fetchAfter(uid - 1, 1);
      if (found === undefined || found.uid !== uid || vanished(found)) return null;
      return {
        uid,
        size: found.size,
        raw: found.size > MAX_MESSAGE_BYTES ? null : found.source,
      };
    },
    async close() {
      forget();
      await session.close();
    },
  };
}

/** The Message-ID header of a raw message (its header section only), normalized; else null. */
export function messageIdOfRaw(raw: Uint8Array): string | null {
  const text = Buffer.from(raw.subarray(0, Math.min(raw.byteLength, 256 * 1024))).toString(
    'latin1',
  );
  const end = text.search(/\r?\n\r?\n/);
  const head = (end < 0 ? text : text.slice(0, end)).replace(/\r?\n[ \t]+/g, ' ');
  for (const line of head.split(/\r?\n/)) {
    const match = /^message-id\s*:\s*(.*)$/i.exec(line);
    if (match) return normalizeMessageId(match[1]);
  }
  return null;
}

/** The ports over the real mail socket. */
const socketTransport: MailTransport = {
  async openMailbox(server, credentials) {
    return mailboxOverSession(await openImap(server, credentials));
  },
  async openSmtp(server, credentials) {
    const session = await openSmtp(server, credentials);
    return {
      async send(envelope, raw) {
        const answer = await session.send({
          from: envelope.from,
          recipients: [...envelope.recipients],
          raw,
        });
        return { ...answer, messageId: messageIdOfRaw(raw) };
      },
      async close() {
        session.close();
      },
    };
  },
  checkSmtp: (server, credentials) => checkSmtp(server, credentials),
};

let override: MailTransport | null = null;

function isTestEnv(): boolean {
  return (process.env.APP_ENV ?? '').trim().toLowerCase() === 'test';
}

/**
 * Test seam: `next` replaces the ports (a fake transport); `null` restores the mail socket.
 * Refused unless APP_ENV is `test`.
 */
export function setMailTransportForTests(next: MailTransport | null): void {
  if (!isTestEnv()) throw new Error('setMailTransportForTests: only with APP_ENV=test');
  override = next;
}

/** The ports in use: the mail socket, or a test's fake while APP_ENV is still `test`. */
export function mailTransport(): MailTransport {
  return override !== null && isTestEnv() ? override : socketTransport;
}

// ---- a channel's settings and secrets as server addresses and credentials ----

export function imapServerOf(settings: EmailChannelSettings): MailServerAddress {
  return { host: settings.imap.host, port: settings.imap.port };
}

export function smtpServerOf(settings: EmailChannelSettings): MailServerAddress {
  return { host: settings.smtp.host, port: settings.smtp.port };
}

/** Opens the channel's mailbox with its IMAP user and password. */
export function openChannelMailbox(
  settings: EmailChannelSettings,
  secrets: EmailChannelSecrets,
): Promise<MailboxPort> {
  return mailTransport().openMailbox(imapServerOf(settings), {
    username: settings.imap.username,
    password: secrets.imapPassword,
  });
}

/** Opens the channel's SMTP session with its SMTP user and password. */
export function openChannelSmtp(
  settings: EmailChannelSettings,
  secrets: EmailChannelSecrets,
): Promise<SmtpPort> {
  return mailTransport().openSmtp(smtpServerOf(settings), {
    username: settings.smtp.username,
    password: secrets.smtpPassword,
  });
}

/** What the connect check found: the Sent folder and the polled folder's state. */
export interface MailboxCheck {
  sentFolder: string | null;
  folder: MailboxState;
}

/**
 * The connect check of a channel (TINBS11): IMAP login, the folders, the polled folder opened
 * read-only, then the SMTP login. Throws the first failure's coded error.
 */
export async function checkChannelMail(
  settings: EmailChannelSettings,
  secrets: EmailChannelSecrets,
): Promise<MailboxCheck> {
  const mailbox = await openChannelMailbox(settings, secrets);
  let result: MailboxCheck;
  try {
    const folders = await mailbox.folders();
    const sentFolder = folders.find((f) => f.specialUse === '\\Sent')?.path ?? null;
    result = { sentFolder, folder: await mailbox.open(settings.folder) };
  } finally {
    await mailbox.close();
  }
  await mailTransport().checkSmtp(smtpServerOf(settings), {
    username: settings.smtp.username,
    password: secrets.smtpPassword,
  });
  return result;
}
