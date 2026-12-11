// A real IMAP and SMTP server in the test process, for the email channel's ports and the jobs
// that use them (TINBS06, TINBS08, TINBS09, TINBS11): ImapKit (an RFC-strict in-memory IMAP
// server from the authors of imapflow) served with TLS from the start (like port 993) and its
// SMTP listener (smtp-server) with STARTTLS (like port 587), which delivers every message it
// accepts into the INBOX. Both use the certificate of ../../adapters/mail-tls (names
// mail.example.test and smtp.example.test), so the mail socket checks the server name as in
// production. `use()` points the mail socket's test seam at them: the gate's checks run, only
// the lookup answers 127.0.0.1 and ports 993 and 587 are mapped to the local listeners.
// The SMTP listener is made to check the IMAP user's password and to refuse chosen recipients.
// `createFakeMailTransport` is the in-memory stand-in for `setMailTransportForTests`.
//
// Ported from the owner's customer-support repository (`testing/mail-server.ts`, THIRD_PARTY.md).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createTestSocketResolver } from '@erp/egress/testing';
import imapkit from 'imapkit';
import type { SMTPServer } from 'smtp-server';
import {
  type MailCredentials,
  type MailServerAddress,
  MailSocketError,
  setMailSocketForTests,
} from '../../../src/adapters/mail-socket.ts';
import type { EmailChannelSettings } from '../../../src/inbox/email/config.ts';
import {
  type MailboxPort,
  type MailTransport,
  messageIdOfRaw,
  type SmtpEnvelope,
} from '../../../src/inbox/email/mailbox.ts';
import { IMAP_HOST, INBOX, MAIL_PASSWORD, SMTP_HOST } from './fixtures.ts';

const CERT = readFileSync(new URL('../../adapters/mail-tls/cert.pem', import.meta.url), 'utf8');
const KEY = readFileSync(new URL('../../adapters/mail-tls/key.pem', import.meta.url), 'utf8');

export interface LocalMailServer {
  readonly address: string;
  readonly password: string;
  /** The settings of an email channel on these servers (IMAP 993, SMTP 587). */
  readonly settings: EmailChannelSettings;
  /** Points the mail socket's test seam at these servers. */
  use(): void;
  /** Puts a message in a folder, as a delivery would. */
  deliver(raw: string, folder?: string): { readonly uid: number };
  /** The messages of a folder, oldest first. */
  messages(folder?: string): { readonly uid: number; readonly raw: string }[];
  /** RCPT TO of this address is answered with 550 (the reply text quotes the address), or again
   * accepted with `refuse` false. */
  refuseRecipient(address: string, refuse?: boolean): void;
  /** SMTP logins so far, with their outcome. */
  readonly smtpLogins: readonly { user: string; ok: boolean }[];
  stop(): Promise<void>;
}

/** Starts ImapKit with its SMTP listener on 127.0.0.1 (free ports). */
export async function startLocalMailServer(
  options: { readonly address?: string; readonly password?: string } = {},
): Promise<LocalMailServer> {
  const address = options.address ?? INBOX;
  const password = options.password ?? MAIL_PASSWORD;
  const server = imapkit({
    plugins: ['ID', 'ENABLE', 'IDLE', 'SPECIAL-USE', 'UIDPLUS', 'MOVE', 'AUTH-PLAIN', 'SASL-IR'],
    users: { [address]: { password } },
    storage: {
      INBOX: {},
      '': {
        separator: '/',
        folders: { Sent: { 'special-use': '\\Sent' }, Drafts: { 'special-use': '\\Drafts' } },
      },
    },
    credentials: { key: KEY, cert: CERT },
    smtp: { port: 0, host: '127.0.0.1' },
    tls: { port: 0, host: '127.0.0.1' },
  });
  await server.start(0, '127.0.0.1');
  const imapsPort = (server.tlsServer?.address() as AddressInfo | null)?.port;
  const smtp = server.smtpServer as unknown as SMTPServer | null;
  const smtpPort = (smtp?.server.address() as AddressInfo | null)?.port;
  if (smtp === null || imapsPort === undefined || smtpPort === undefined) {
    await server.stop();
    throw new Error('the local mail server did not start');
  }
  // ImapKit's listener takes any password and any recipient: make it check both.
  const refused = new Set<string>();
  const logins: { user: string; ok: boolean }[] = [];
  smtp.options.authOptional = false;
  smtp.onAuth = (auth, _session, done) => {
    const ok = auth.username === address && auth.password === password;
    logins.push({ user: auth.username ?? '', ok });
    if (ok) done(null, { user: address });
    else done(Object.assign(new Error('Invalid username or password'), { responseCode: 535 }));
  };
  smtp.onRcptTo = (rcpt, _session, done) => {
    if (refused.has(rcpt.address.toLowerCase())) {
      done(
        Object.assign(new Error(`Mailbox unavailable: ${rcpt.address} does not exist`), {
          responseCode: 550,
        }),
      );
    } else done();
  };
  return {
    address,
    password,
    settings: {
      imap: { host: IMAP_HOST, port: 993, username: address },
      smtp: { host: SMTP_HOST, port: 587, username: address },
      fromName: null,
      folder: 'INBOX',
    },
    use() {
      setMailSocketForTests({
        resolve: createTestSocketResolver({
          resolve: { [IMAP_HOST]: ['127.0.0.1'], [SMTP_HOST]: ['127.0.0.1'] },
          allowAddresses: ['127.0.0.1'],
          ports: { 993: imapsPort, 587: smtpPort },
        }),
        ca: CERT,
      });
    },
    deliver(raw, folder = 'INBOX') {
      return server.control.addMessage(folder, { raw });
    },
    messages(folder = 'INBOX') {
      return server.control
        .listMessages(folder, { raw: true })
        .map((message) => ({ uid: message.uid, raw: message.raw?.toString('utf8') ?? '' }));
    },
    refuseRecipient(rcpt, refuse = true) {
      if (refuse) refused.add(rcpt.toLowerCase());
      else refused.delete(rcpt.toLowerCase());
    },
    get smtpLogins() {
      return logins;
    },
    stop: () => server.stop(),
  };
}

// ---- the in-memory transport ----

export interface FakeSentMail {
  server: MailServerAddress;
  username: string;
  envelope: SmtpEnvelope;
  raw: string;
}

export interface FakeMailTransport extends MailTransport {
  /** The one folder every open shows. */
  readonly folder: { uidValidity: string; messages: { uid: number; raw: string; size?: number }[] };
  readonly sent: FakeSentMail[];
  /** A failure to throw at the next call of that step (then cleared). */
  readonly fail: Partial<Record<'openMailbox' | 'openSmtp' | 'checkSmtp' | 'send', Error>>;
  /** Recipients the fake SMTP refuses (answered in `rejected`). */
  readonly refused: Set<string>;
  /** The password every login must give; a wrong one throws `auth_failed`. */
  password: string;
}

/** A `MailTransport` in memory: one folder, every message sent recorded. */
export function createFakeMailTransport(password = MAIL_PASSWORD): FakeMailTransport {
  const fake: FakeMailTransport = {
    folder: { uidValidity: '1', messages: [] },
    sent: [],
    fail: {},
    refused: new Set(),
    password,
    async openMailbox(_server, credentials) {
      step('openMailbox', 'imap', credentials);
      let opened = false;
      const encoder = new TextEncoder();
      const mailbox: MailboxPort = {
        folders: async () => [
          { path: 'INBOX', specialUse: null },
          { path: 'Sent', specialUse: '\\Sent' },
        ],
        async open() {
          opened = true;
          const last = fake.folder.messages.at(-1)?.uid ?? 0;
          return { uidValidity: fake.folder.uidValidity, uidNext: last + 1 };
        },
        async listAfter(afterUid, limit) {
          if (!opened) throw new TypeError('listAfter: no folder is open');
          return fake.folder.messages
            .filter((m) => m.uid > afterUid)
            .slice(0, limit)
            .map((m) => {
              const size = m.size ?? encoder.encode(m.raw).byteLength;
              return { uid: m.uid, size, tooLarge: size > 10 * 1024 * 1024 };
            });
        },
        async fetch(uid) {
          const found = fake.folder.messages.find((m) => m.uid === uid);
          if (found === undefined) return null;
          const bytes = encoder.encode(found.raw);
          const size = found.size ?? bytes.byteLength;
          return { uid, size, raw: size > 10 * 1024 * 1024 ? null : bytes };
        },
        async close() {
          opened = false;
        },
      };
      return mailbox;
    },
    async openSmtp(server, credentials) {
      step('openSmtp', 'smtp', credentials);
      return {
        async send(envelope, raw) {
          const failure = fake.fail.send;
          if (failure !== undefined) {
            delete fake.fail.send;
            throw failure;
          }
          const rejected = envelope.recipients.filter((r) => fake.refused.has(r));
          const accepted = envelope.recipients.filter((r) => !fake.refused.has(r));
          if (accepted.length === 0) {
            throw new MailSocketError('smtp', 'server_error', {
              retryable: false,
              responseCode: 550,
            });
          }
          fake.sent.push({
            server,
            username: credentials.username,
            envelope: { from: envelope.from, recipients: [...envelope.recipients] },
            raw: Buffer.from(raw).toString('utf8'),
          });
          return { accepted, rejected, messageId: messageIdOfRaw(raw) };
        },
        async close() {},
      };
    },
    async checkSmtp(_server, credentials) {
      step('checkSmtp', 'smtp', credentials);
    },
  };
  function step(
    name: 'openMailbox' | 'openSmtp' | 'checkSmtp',
    protocol: 'imap' | 'smtp',
    credentials: MailCredentials,
  ): void {
    const failure = fake.fail[name];
    if (failure !== undefined) {
      delete fake.fail[name];
      throw failure;
    }
    if (credentials.password !== fake.password) {
      throw new MailSocketError(protocol, 'auth_failed', { retryable: false });
    }
  }
  return fake;
}
