// Mail socket adapter (docs/design/part-36.md D6): the only file that imports `imapflow` and
// `nodemailer` (`pnpm check` egress-only). A tenant types its mail server's host, so every
// connection goes through the gate's socket check first: `resolveSocketTarget` refuses IP
// literals, private names, the platform's own hosts and private addresses, and returns the one
// checked address. The clients get that address, never the name (no second lookup), with the name
// as TLS server name and the certificate checked against it. IMAP is 993 with TLS only; SMTP is
// 465 with TLS or 587 with STARTTLS required. Connect, greeting and command timeouts are 10
// seconds; a message over 10 MiB is not downloaded. Errors carry a code, never a password or a
// server's text.
//
// Ported from the owner's customer-support repository (`providers/imap.ts`, THIRD_PARTY.md).
import type { LookupFunction } from 'node:net';
import { isIP } from 'node:net';
import {
  EgressError,
  resolveSocketTarget,
  type SocketTarget,
  type SocketTargetResolver,
} from '@erp/egress';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';

/** Connect, greeting and command timeouts. */
export const MAIL_TIMEOUT_MS = 10_000;
/** A message bigger than this is not downloaded. */
export const MAX_MESSAGE_BYTES = 10 * 1024 * 1024;
export const IMAP_PORTS: readonly number[] = [993];
export const SMTP_PORTS: readonly number[] = [465, 587];

/** A mail server as a tenant configured it; the port decides TLS or STARTTLS. */
export interface MailServerAddress {
  host: string;
  port: number;
}

export interface MailCredentials {
  username: string;
  password: string;
}

export type MailSocketErrorCode =
  | 'auth_failed'
  | 'tls'
  | 'timeout'
  | 'connect_failed'
  | 'server_error'
  | 'message_too_large';

/** A failure of a mail server conversation: a code, never the server's text or a password. */
export class MailSocketError extends Error {
  readonly code: MailSocketErrorCode;
  readonly protocol: 'imap' | 'smtp';
  readonly retryable: boolean;
  /** The SMTP reply code (a number only), when the server answered with one. */
  readonly responseCode?: number;

  constructor(
    protocol: 'imap' | 'smtp',
    code: MailSocketErrorCode,
    options: { retryable: boolean; responseCode?: number },
  ) {
    super(`mail ${protocol}: ${code}`);
    this.name = 'MailSocketError';
    this.protocol = protocol;
    this.code = code;
    this.retryable = options.retryable;
    if (options.responseCode !== undefined) this.responseCode = options.responseCode;
  }
}

export interface ImapFolderInfo {
  path: string;
  specialUse: string | null;
}

export interface ImapMessage {
  uid: number;
  size: number;
  /** Null when the message is bigger than MAX_MESSAGE_BYTES and was not downloaded. */
  source: Uint8Array | null;
}

export interface ImapSession {
  folders(): Promise<ImapFolderInfo[]>;
  /** Opens a folder read-only (nothing is marked as read). */
  open(path: string): Promise<{ uidValidity: string; uidNext: number }>;
  /** Messages of the open folder with a UID above `afterUid`, oldest first, at most `limit`. */
  fetchAfter(afterUid: number, limit: number): Promise<ImapMessage[]>;
  append(path: string, raw: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

export interface SmtpSendInput {
  from: string;
  recipients: readonly string[];
  raw: Uint8Array;
}

export interface SmtpSession {
  /** Sends one prepared message; answers the recipients the server took and refused. */
  send(input: SmtpSendInput): Promise<{ accepted: string[]; rejected: string[] }>;
  close(): void;
}

// ---- the test seam ----

interface MailSocketSeam {
  /** A resolver from `createTestSocketResolver` of `@erp/egress/testing`. */
  resolve: SocketTargetResolver;
  /** The certificate authority of the local test servers (replaces the system ones). */
  ca: string | Buffer;
}

let seam: MailSocketSeam | null = null;

/**
 * Test seam (like `setEgressForTests`): the given resolver and certificate authority let tests
 * reach the local fake mail servers; `null` removes them. Refused unless APP_ENV is `test`. The
 * certificate is still checked against the host name.
 */
export function setMailSocketForTests(next: MailSocketSeam | null): void {
  if ((process.env.APP_ENV ?? '').trim().toLowerCase() !== 'test') {
    throw new Error('setMailSocketForTests: only with APP_ENV=test');
  }
  seam = next;
}

/** The seam only while APP_ENV is still `test`; production never sees it. */
function activeSeam(): MailSocketSeam | null {
  if (seam === null) return null;
  return (process.env.APP_ENV ?? '').trim().toLowerCase() === 'test' ? seam : null;
}

// ---- connecting ----

/** Checks the host and port with the gate and returns the address to connect to. */
async function target(server: MailServerAddress, ports: readonly number[]): Promise<SocketTarget> {
  const active = activeSeam();
  const policy = { ports };
  const checked = active
    ? await active.resolve(server.host, server.port, policy)
    : await resolveSocketTarget(server.host, server.port, policy);
  // Whatever answered, the socket only ever gets an address.
  if (isIP(checked.address) === 0) throw new EgressError('dns_failed');
  return checked;
}

/** A lookup that can only answer the checked address (the client libraries get no name). */
function pinnedLookup(address: string): LookupFunction {
  const family = isIP(address) === 6 ? 6 : 4;
  return ((_host: string, options: { all?: boolean }, callback: unknown) => {
    const cb = callback as (
      err: Error | null,
      address: string | { address: string; family: number }[],
      family?: number,
    ) => void;
    if (options?.all) cb(null, [{ address, family }]);
    else cb(null, address, family);
  }) as unknown as LookupFunction;
}

/** TLS settings: the host name as server name, the certificate checked, TLS 1.2 or later. */
function tlsOptions(checked: SocketTarget) {
  const ca = activeSeam()?.ca;
  return {
    servername: checked.host,
    // Said outright: NODE_TLS_REJECT_UNAUTHORIZED=0 only changes the default.
    rejectUnauthorized: true,
    minVersion: 'TLSv1.2' as const,
    lookup: pinnedLookup(checked.address),
    ...(ca === undefined ? {} : { ca }),
  };
}

const TLS_CODE = /CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_|EPROTO|ALTNAME|HOSTNAME_MISMATCH/;
const TIMEOUT_CODE = /TIMEOUT|ETIMEDOUT|ETIMEOUT/i;
const CONNECT_CODE =
  /^(ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|EPIPE|ECONNECTION|ENOTFOUND|EAI_AGAIN|EDNS|NoConnection|EConnectionClosed|ConnectionClosed|ESOCKET)$/i;

/** The coded form of a client error; no text of it is kept. */
function mailError(protocol: 'imap' | 'smtp', error: unknown): Error {
  if (error instanceof MailSocketError || error instanceof EgressError) return error;
  const record = (error ?? {}) as Record<string, unknown>;
  const code = typeof record.code === 'string' ? record.code : '';
  const responseCode = typeof record.responseCode === 'number' ? record.responseCode : undefined;
  const withCode = (c: MailSocketErrorCode, retryable: boolean) =>
    new MailSocketError(protocol, c, {
      retryable,
      ...(responseCode === undefined ? {} : { responseCode }),
    });
  const authFailed =
    record.authenticationFailed === true ||
    code === 'EAUTH' ||
    code === 'AUTHENTICATIONFAILED' ||
    record.serverResponseCode === 'AUTHENTICATIONFAILED' ||
    responseCode === 535;
  if (authFailed) return withCode('auth_failed', false);
  if (code === 'LiteralTooLarge') return withCode('message_too_large', false);
  // nodemailer keeps the socket's own code in `originalCode`; imapflow may wrap it in `_err`.
  const cause = (record.cause ?? record._err ?? {}) as Record<string, unknown>;
  const causeCode =
    typeof record.originalCode === 'string'
      ? record.originalCode
      : typeof cause.code === 'string'
        ? cause.code
        : '';
  if (code === 'ETLS' || TLS_CODE.test(code) || TLS_CODE.test(causeCode)) {
    return withCode('tls', false);
  }
  if (TIMEOUT_CODE.test(code)) return withCode('timeout', true);
  if (responseCode !== undefined) return withCode('server_error', responseCode < 500);
  if (CONNECT_CODE.test(code) || CONNECT_CODE.test(causeCode)) {
    return withCode('connect_failed', true);
  }
  // A tagged NO or BAD, or anything else the server answered.
  return withCode('server_error', record.permanent !== true);
}

/** Runs one client step and turns its failure into a coded error. */
async function guarded<T>(protocol: 'imap' | 'smtp', step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    throw mailError(protocol, error);
  }
}

// ---- IMAP ----

/** Opens an IMAP session on port 993 with TLS. The caller must `close()` it. */
export async function openImap(
  server: MailServerAddress,
  credentials: MailCredentials,
): Promise<ImapSession> {
  const checked = await target(server, IMAP_PORTS);
  const client = new ImapFlow({
    host: checked.address,
    port: checked.port,
    secure: true,
    servername: checked.host,
    auth: { user: credentials.username, pass: credentials.password },
    tls: tlsOptions(checked),
    logger: false,
    emitLogs: false,
    disableAutoIdle: true,
    connectionTimeout: MAIL_TIMEOUT_MS,
    greetingTimeout: MAIL_TIMEOUT_MS,
    socketTimeout: MAIL_TIMEOUT_MS,
    maxLiteralSize: MAX_MESSAGE_BYTES,
  });
  // A dropped connection must not crash the process.
  client.on('error', () => undefined);
  try {
    await client.connect();
  } catch (error) {
    client.close();
    throw mailError('imap', error);
  }
  let opened = false;
  return {
    folders: () =>
      guarded('imap', async () => {
        const list = await client.list();
        return list.map((item) => ({ path: item.path, specialUse: item.specialUse ?? null }));
      }),
    open: (path) =>
      guarded('imap', async () => {
        const box = await client.mailboxOpen(path, { readOnly: true });
        opened = true;
        return { uidValidity: box.uidValidity.toString(), uidNext: box.uidNext };
      }),
    fetchAfter: (afterUid, limit) =>
      guarded('imap', async () => {
        if (!opened) throw new TypeError('fetchAfter: no folder is open');
        // "n:*" also answers the newest message when its UID is below n: filter again.
        const sizes: { uid: number; size: number }[] = [];
        for await (const message of client.fetch(
          `${afterUid + 1}:*`,
          { uid: true, size: true },
          { uid: true },
        )) {
          if (message.uid > afterUid) sizes.push({ uid: message.uid, size: message.size ?? 0 });
        }
        sizes.sort((a, b) => a.uid - b.uid);
        const out: ImapMessage[] = [];
        for (const item of sizes.slice(0, Math.max(0, limit))) {
          if (item.size > MAX_MESSAGE_BYTES) {
            out.push({ uid: item.uid, size: item.size, source: null });
            continue;
          }
          const message = await client.fetchOne(
            String(item.uid),
            { uid: true, source: true },
            { uid: true },
          );
          const source = message === false ? undefined : message.source;
          out.push({
            uid: item.uid,
            size: item.size,
            source:
              source === undefined || source.byteLength > MAX_MESSAGE_BYTES
                ? null
                : new Uint8Array(source),
          });
        }
        return out;
      }),
    append: (path, raw) =>
      guarded('imap', async () => {
        await client.append(path, Buffer.from(raw), ['\\Seen']);
      }),
    async close() {
      try {
        await client.logout();
      } catch {
        client.close();
      }
    },
  };
}

/** Logs in over IMAP, lists the folders and opens INBOX: the connect check. */
export async function checkImap(
  server: MailServerAddress,
  credentials: MailCredentials,
): Promise<{ sentFolder: string | null; inbox: { uidValidity: string; uidNext: number } }> {
  const session = await openImap(server, credentials);
  try {
    const folders = await session.folders();
    const sent = folders.find((folder) => folder.specialUse === '\\Sent')?.path ?? null;
    const inbox = await session.open('INBOX');
    return { sentFolder: sent, inbox };
  } finally {
    await session.close();
  }
}

// ---- SMTP ----

function smtpTransport(
  server: MailServerAddress,
  credentials: MailCredentials,
  checked: SocketTarget,
) {
  // 465 is TLS from the start; 587 must upgrade with STARTTLS or fail.
  const implicit = server.port === 465;
  return nodemailer.createTransport({
    host: checked.address,
    port: checked.port,
    secure: implicit,
    requireTLS: !implicit,
    ignoreTLS: false,
    opportunisticTLS: false,
    servername: checked.host,
    auth: { user: credentials.username, pass: credentials.password },
    tls: tlsOptions(checked),
    connectionTimeout: MAIL_TIMEOUT_MS,
    greetingTimeout: MAIL_TIMEOUT_MS,
    socketTimeout: MAIL_TIMEOUT_MS,
    disableFileAccess: true,
    disableUrlAccess: true,
    logger: false,
    debug: false,
  });
}

/**
 * An SMTP session on port 465 (TLS) or 587 (STARTTLS required): the host is checked once, every
 * message of the session goes to that address.
 */
export async function openSmtp(
  server: MailServerAddress,
  credentials: MailCredentials,
): Promise<SmtpSession> {
  const checked = await target(server, SMTP_PORTS);
  const transport = smtpTransport(server, credentials, checked);
  return {
    send: (input) =>
      guarded('smtp', async () => {
        const info = await transport.sendMail({
          envelope: { from: input.from, to: [...input.recipients] },
          raw: Buffer.from(input.raw),
        });
        const list = (value: unknown) =>
          Array.isArray(value)
            ? value.map((item) => (typeof item === 'string' ? item : String(item?.address ?? '')))
            : [];
        return { accepted: list(info.accepted), rejected: list(info.rejected) };
      }),
    close() {
      transport.close();
    },
  };
}

/** Logs in over SMTP without sending: the connect check. */
export async function checkSmtp(
  server: MailServerAddress,
  credentials: MailCredentials,
): Promise<void> {
  const checked = await target(server, SMTP_PORTS);
  const transport = smtpTransport(server, credentials, checked);
  try {
    await guarded('smtp', () => transport.verify());
  } finally {
    transport.close();
  }
}

// ---- MIME ----

export type MimeAddress = string | { name: string; address: string };

export interface MimeAttachment {
  filename: string;
  contentType: string;
  content: Uint8Array;
}

/** The message `composeMime` builds; contents are given as bytes or text only. */
export interface ComposeMimeOptions {
  from: MimeAddress;
  to: readonly MimeAddress[];
  cc?: readonly MimeAddress[];
  replyTo?: MimeAddress;
  subject: string;
  text: string;
  html?: string;
  messageId?: string;
  inReplyTo?: string;
  references?: readonly string[];
  date?: Date;
  headers?: Readonly<Record<string, string>>;
  attachments?: readonly MimeAttachment[];
}

const mimeAddress = (a: MimeAddress) =>
  typeof a === 'string' ? a : { name: a.name, address: a.address };

/**
 * The raw RFC 5322 message, built by nodemailer's MailComposer. Nothing is read from disk or the
 * network: file and URL access are off and attachments are bytes.
 */
export async function composeMime(options: ComposeMimeOptions): Promise<Buffer> {
  const composer = new MailComposer({
    from: mimeAddress(options.from),
    to: options.to.map(mimeAddress),
    ...(options.cc && options.cc.length > 0 ? { cc: options.cc.map(mimeAddress) } : {}),
    ...(options.replyTo === undefined ? {} : { replyTo: mimeAddress(options.replyTo) }),
    subject: options.subject,
    text: options.text,
    ...(options.html === undefined ? {} : { html: options.html }),
    ...(options.messageId === undefined ? {} : { messageId: options.messageId }),
    ...(options.inReplyTo === undefined ? {} : { inReplyTo: options.inReplyTo }),
    ...(options.references && options.references.length > 0
      ? { references: [...options.references] }
      : {}),
    ...(options.date === undefined ? {} : { date: options.date }),
    ...(options.headers === undefined ? {} : { headers: { ...options.headers } }),
    attachments: (options.attachments ?? []).map((item) => ({
      filename: item.filename,
      contentType: item.contentType,
      // Said for every kind: nodemailer shows a `message/…` part inline by itself.
      contentDisposition: 'attachment' as const,
      content: Buffer.from(item.content),
    })),
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return composer.compile().build();
}
