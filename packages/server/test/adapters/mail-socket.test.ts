// The mail socket adapter (step TINBS04, design part 36 D6): IMAP on 993 with TLS, SMTP on 465
// (TLS) and 587 (STARTTLS required), each connected to the address the gate checked, with the
// host name as TLS server name and the certificate checked against it; coded errors without a
// password or server text; the 10 MiB limit; the timeouts; the test seam only under APP_ENV=test.
// The local servers are ImapKit (IMAP) and smtp-server (SMTP) with the certificate of
// ./mail-tls/ (made once with:
//   openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
//     -keyout key.pem -out cert.pem -days 36500 -subj "/CN=erp-mail-socket-test" \
//     -addext "subjectAltName=DNS:mail.example.test,DNS:smtp.example.test"
// ), so the server name check stays on in every test.
import dns from 'node:dns';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import tls from 'node:tls';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { EgressError } from '@erp/egress';
import { createTestSocketResolver, type TestResolveAnswer } from '@erp/egress/testing';
import imapkit from 'imapkit';
import { SMTPServer } from 'smtp-server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  checkImap,
  checkSmtp,
  composeMime,
  MAIL_TIMEOUT_MS,
  MAX_MESSAGE_BYTES,
  MailSocketError,
  openImap,
  openSmtp,
  setMailSocketForTests,
} from '../../src/adapters/mail-socket.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.useRealTimers();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const CERT = readFileSync(new URL('./mail-tls/cert.pem', import.meta.url), 'utf8');
const KEY = readFileSync(new URL('./mail-tls/key.pem', import.meta.url), 'utf8');
const USER = 'office@acme-roofing.example';
const PASSWORD = 'planted-mail-password-7f3a';
const IMAP_HOST = 'mail.example.test';
const SMTP_HOST = 'smtp.example.test';
const credentials = { username: USER, password: PASSWORD };

interface Smtp {
  server: SMTPServer;
  port: number;
  received: string[];
  auths: number;
  connections: number;
}

async function startSmtp(options: { secure: boolean; noStartTls?: boolean }): Promise<Smtp> {
  const state = { received: [] as string[], auths: 0, connections: 0 };
  const server = new SMTPServer({
    secure: options.secure,
    ...(options.noStartTls ? { hideSTARTTLS: true, disabledCommands: ['STARTTLS'] } : {}),
    key: KEY,
    cert: CERT,
    logger: false,
    authMethods: ['PLAIN', 'LOGIN'],
    onConnect(_session, done) {
      state.connections++;
      done();
    },
    onAuth(auth, _session, done) {
      state.auths++;
      if (auth.username === USER && auth.password === PASSWORD) done(null, { user: USER });
      else done(new Error('Invalid username or password'));
    },
    onData(stream, _session, done) {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => {
        state.received.push(Buffer.concat(chunks).toString('utf8'));
        done();
      });
    },
  });
  server.on('error', () => undefined);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.server.address() as AddressInfo).port;
  return {
    server,
    port,
    get received() {
      return state.received;
    },
    get auths() {
      return state.auths;
    },
    get connections() {
      return state.connections;
    },
  };
}

const imap = imapkit({
  plugins: ['ID', 'ENABLE', 'SPECIAL-USE', 'UIDPLUS', 'AUTH-PLAIN', 'SASL-IR'],
  users: { [USER]: { password: PASSWORD } },
  storage: {
    INBOX: {},
    '': {
      separator: '/',
      folders: { Sent: { 'special-use': '\\Sent' } },
    },
  },
  credentials: { key: KEY, cert: CERT },
  tls: { port: 0, host: '127.0.0.1' },
});
let imapsPort = 0;
let imapConnections = 0;
let tlsSmtp: Smtp;
let startTlsSmtp: Smtp;
let plainSmtp: Smtp;

/** Points the seam at the local servers; `answer` is what the gate's one lookup answers. */
function seam(answer: TestResolveAnswer = ['127.0.0.1'], ca: string = CERT) {
  setMailSocketForTests({
    resolve: createTestSocketResolver({
      resolve: {
        [IMAP_HOST]: answer,
        [SMTP_HOST]: answer,
        'other.example.test': ['127.0.0.1'],
      },
      allowAddresses: ['127.0.0.1'],
      ports: { 993: imapsPort, 465: tlsSmtp.port, 587: startTlsSmtp.port },
    }),
    ca,
  });
}

async function failure(work: Promise<unknown>): Promise<Error> {
  try {
    await work;
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a failure');
}

/** Every text an error carries: message, fields and its JSON. */
function textOf(error: Error): string {
  return [error.message, error.stack ?? '', JSON.stringify(error), String(error.cause ?? '')].join(
    '\n',
  );
}

const saved = { ...process.env };

beforeAll(async () => {
  await imap.start(0, '127.0.0.1');
  const listener = imap.tlsServer;
  if (listener === null) throw new Error('the IMAPS listener did not start');
  imapsPort = (listener.address() as AddressInfo).port;
  listener.on('connection', () => {
    imapConnections++;
  });
  tlsSmtp = await startSmtp({ secure: true });
  startTlsSmtp = await startSmtp({ secure: false });
  plainSmtp = await startSmtp({ secure: false, noStartTls: true });
});

afterAll(async () => {
  await imap.stop();
  for (const s of [tlsSmtp, startTlsSmtp, plainSmtp]) {
    await new Promise<void>((resolve) => s.server.close(() => resolve()));
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const name of ['APP_ENV', 'APP_DOMAIN']) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  setMailSocketForTests(null);
});

describe('IMAP', () => {
  it('logs in on 993 with TLS, finds the Sent folder and opens INBOX', async () => {
    seam();
    const result = await checkImap({ host: IMAP_HOST, port: 993 }, credentials);
    expect(result.sentFolder).toBe('Sent');
    expect(result.inbox.uidValidity).toMatch(/^\d+$/);
    expect(result.inbox.uidNext).toBeGreaterThan(0);
  });

  it('connects to the checked address: one lookup per session, never one by the client', async () => {
    let lookups = 0;
    // The first answer is the checked one; any later lookup would point somewhere else.
    seam(() => (++lookups === 1 ? ['127.0.0.1'] : ['93.184.216.34']));
    const systemLookup = vi.spyOn(dns, 'lookup');
    const before = imapConnections;
    const session = await openImap({ host: IMAP_HOST, port: 993 }, credentials);
    try {
      await session.open('INBOX');
      await session.folders();
    } finally {
      await session.close();
    }
    expect(lookups).toBe(1);
    expect(imapConnections).toBe(before + 1);
    expect(systemLookup.mock.calls.filter(([host]) => host === IMAP_HOST)).toEqual([]);
  });

  it('fetches new messages oldest first and does not download one over 10 MiB', async () => {
    seam();
    const session = await openImap({ host: IMAP_HOST, port: 993 }, credentials);
    try {
      const { uidNext } = await session.open('INBOX');
      const small = `From: a@example.net\r\nTo: ${USER}\r\nSubject: Hello\r\n\r\nShort body\r\n`;
      const big = `From: b@example.net\r\nTo: ${USER}\r\nSubject: Big\r\n\r\n${'x'.repeat(MAX_MESSAGE_BYTES + 10)}\r\n`;
      imap.control.addMessage('INBOX', { raw: small });
      imap.control.addMessage('INBOX', { raw: big });
      await session.close();
      const again = await openImap({ host: IMAP_HOST, port: 993 }, credentials);
      try {
        await again.open('INBOX');
        const messages = await again.fetchAfter(uidNext - 1, 10);
        expect(messages.map((m) => m.uid)).toEqual([uidNext, uidNext + 1]);
        expect(Buffer.from(messages[0]?.source ?? new Uint8Array()).toString('utf8')).toContain(
          'Short body',
        );
        expect(messages[1]?.size).toBeGreaterThan(MAX_MESSAGE_BYTES);
        expect(messages[1]?.source).toBeNull();
        expect(await again.fetchAfter(uidNext + 1, 10)).toEqual([]);
        expect((await again.fetchAfter(uidNext - 1, 1)).map((m) => m.uid)).toEqual([uidNext]);
      } finally {
        await again.close();
      }
    } finally {
      await session.close();
    }
  });

  it('refuses a certificate that does not name the host, or that no trusted authority signed', async () => {
    seam();
    const before = imapConnections;
    const wrongName = await failure(
      checkImap({ host: 'other.example.test', port: 993 }, credentials),
    );
    expect(wrongName).toBeInstanceOf(MailSocketError);
    expect((wrongName as MailSocketError).code).toBe('tls');
    // The system authorities only (the CA of the egress tests is not this certificate's).
    const otherCa = readFileSync(
      new URL('../../../egress/src/testing/cert.pem', import.meta.url),
      'utf8',
    );
    seam(['127.0.0.1'], otherCa);
    const untrusted = await failure(checkImap({ host: IMAP_HOST, port: 993 }, credentials));
    expect((untrusted as MailSocketError).code).toBe('tls');
    expect(imapConnections).toBeGreaterThan(before);
    // The process-wide switch does not turn the check off: rejectUnauthorized is said outright.
    vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');
    seam();
    const switchedOff = await failure(
      checkImap({ host: 'other.example.test', port: 993 }, credentials),
    );
    expect((switchedOff as MailSocketError).code).toBe('tls');
    const smtpSwitchedOff = await failure(
      checkSmtp({ host: 'other.example.test', port: 465 }, credentials),
    );
    expect((smtpSwitchedOff as MailSocketError).code).toBe('tls');
  });

  it('answers a wrong password with auth_failed and never repeats the password', async () => {
    seam();
    const error = await failure(
      checkImap({ host: IMAP_HOST, port: 993 }, { username: USER, password: 'wrong-pass-91c2' }),
    );
    expect(error).toBeInstanceOf(MailSocketError);
    expect((error as MailSocketError).code).toBe('auth_failed');
    expect((error as MailSocketError).retryable).toBe(false);
    expect(textOf(error)).not.toContain('wrong-pass-91c2');
    expect(textOf(error)).not.toContain(USER);
  });

  it('refuses every port but 993, IP literals and private hosts before any connection', async () => {
    seam();
    const before = imapConnections;
    for (const [server, code] of [
      [{ host: IMAP_HOST, port: 143 }, 'port'],
      [{ host: IMAP_HOST, port: 465 }, 'port'],
      [{ host: '127.0.0.1', port: 993 }, 'ip_literal'],
      [{ host: '[::1]', port: 993 }, 'ip_literal'],
      [{ host: '2130706433', port: 993 }, 'ip_literal'],
      [{ host: 'localhost', port: 993 }, 'host_blocked'],
      [{ host: 'mail.internal', port: 993 }, 'host_blocked'],
    ] as const) {
      const error = await failure(checkImap(server, credentials));
      expect(error, server.host).toBeInstanceOf(EgressError);
      expect((error as EgressError).code, server.host).toBe(code);
    }
    expect(imapConnections).toBe(before);
  });

  it('refuses a name with one private address among public ones', async () => {
    seam(['127.0.0.1', '10.0.0.7']);
    const before = imapConnections;
    const error = await failure(checkImap({ host: IMAP_HOST, port: 993 }, credentials));
    expect((error as EgressError).code).toBe('address_not_public');
    expect(imapConnections).toBe(before);
  });

  it(
    'gives up on a server that never greets after the greeting timeout',
    async () => {
      // A TLS server that completes the handshake and then says nothing.
      let secured: () => void = () => undefined;
      const handshake = new Promise<void>((resolve) => {
        secured = resolve;
      });
      const silent = tls.createServer({ key: KEY, cert: CERT }, () => secured());
      await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', () => resolve()));
      const port = (silent.address() as AddressInfo).port;
      try {
        setMailSocketForTests({
          resolve: createTestSocketResolver({
            resolve: { [IMAP_HOST]: ['127.0.0.1'] },
            allowAddresses: ['127.0.0.1'],
            ports: { 993: port },
          }),
          ca: CERT,
        });
        // The greeting timer is the client's own `setTimeout` of MAIL_TIMEOUT_MS; it runs on a
        // fake clock (with `Date`), moved on by MAIL_TIMEOUT_MS once the handshake is done (the
        // client arms the timer when its side of the handshake ends, before the server's side;
        // one more turn of the event loop, `setImmediate` is not faked, leaves it room).
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        const started = Date.now();
        const answer = failure(checkImap({ host: IMAP_HOST, port: 993 }, credentials));
        await handshake;
        await new Promise<void>((resolve) => setImmediate(resolve));
        await vi.advanceTimersByTimeAsync(MAIL_TIMEOUT_MS);
        const error = await answer;
        expect((error as MailSocketError).code).toBe('timeout');
        expect(Date.now() - started).toBeLessThan(MAIL_TIMEOUT_MS + 5_000);
      } finally {
        vi.useRealTimers();
        silent.close();
      }
    },
    MAIL_TIMEOUT_MS + 10_000,
  );
});

describe('SMTP', () => {
  const raw = Buffer.from(
    `From: ${USER}\r\nTo: lead@example.net\r\nSubject: Quote\r\n\r\nYour quote is ready.\r\n`,
  );

  it('sends on 465 with TLS and on 587 with STARTTLS, logging in on each', async () => {
    seam();
    for (const [port, server] of [
      [465, tlsSmtp],
      [587, startTlsSmtp],
    ] as const) {
      await checkSmtp({ host: SMTP_HOST, port }, credentials);
      const session = await openSmtp({ host: SMTP_HOST, port }, credentials);
      try {
        const result = await session.send({ from: USER, recipients: ['lead@example.net'], raw });
        expect(result.accepted).toEqual(['lead@example.net']);
      } finally {
        session.close();
      }
      expect(server.received.at(-1)).toContain('Your quote is ready.');
    }
  });

  it('keeps one checked address for every message of a session', async () => {
    let lookups = 0;
    seam(() => (++lookups === 1 ? ['127.0.0.1'] : ['93.184.216.34']));
    const systemLookup = vi.spyOn(dns, 'lookup');
    const session = await openSmtp({ host: SMTP_HOST, port: 587 }, credentials);
    try {
      await session.send({ from: USER, recipients: ['lead@example.net'], raw });
      await session.send({ from: USER, recipients: ['lead@example.net'], raw });
    } finally {
      session.close();
    }
    expect(lookups).toBe(1);
    expect(systemLookup.mock.calls.filter(([host]) => host === SMTP_HOST)).toEqual([]);
  });

  it('refuses 587 without STARTTLS and never sends the password in clear', async () => {
    setMailSocketForTests({
      resolve: createTestSocketResolver({
        resolve: { [SMTP_HOST]: ['127.0.0.1'] },
        allowAddresses: ['127.0.0.1'],
        ports: { 587: plainSmtp.port },
      }),
      ca: CERT,
    });
    const error = await failure(checkSmtp({ host: SMTP_HOST, port: 587 }, credentials));
    expect(error).toBeInstanceOf(MailSocketError);
    expect((error as MailSocketError).code).toBe('tls');
    expect(plainSmtp.connections).toBeGreaterThan(0);
    expect(plainSmtp.auths).toBe(0);
  });

  it('refuses a certificate for another name', async () => {
    setMailSocketForTests({
      resolve: createTestSocketResolver({
        resolve: { 'other.example.test': ['127.0.0.1'] },
        allowAddresses: ['127.0.0.1'],
        ports: { 465: tlsSmtp.port, 587: startTlsSmtp.port },
      }),
      ca: CERT,
    });
    for (const port of [465, 587]) {
      const error = await failure(checkSmtp({ host: 'other.example.test', port }, credentials));
      expect((error as MailSocketError).code, String(port)).toBe('tls');
    }
  });

  it('answers a wrong password with auth_failed and no server text', async () => {
    seam();
    const error = await failure(
      checkSmtp({ host: SMTP_HOST, port: 465 }, { username: USER, password: 'wrong-pass-44d0' }),
    );
    expect((error as MailSocketError).code).toBe('auth_failed');
    expect((error as MailSocketError).responseCode).toBe(535);
    expect(textOf(error)).not.toContain('wrong-pass-44d0');
    expect(textOf(error)).not.toContain('Invalid username');
  });

  it('refuses ports 25 and 2525 and an IP literal before any connection', async () => {
    seam();
    const before = tlsSmtp.connections + startTlsSmtp.connections;
    for (const [server, code] of [
      [{ host: SMTP_HOST, port: 25 }, 'port'],
      [{ host: SMTP_HOST, port: 2525 }, 'port'],
      [{ host: SMTP_HOST, port: 993 }, 'port'],
      [{ host: '127.0.0.1', port: 587 }, 'ip_literal'],
      [{ host: '0x7f.1', port: 465 }, 'ip_literal'],
    ] as const) {
      const error = await failure(checkSmtp(server, credentials));
      expect((error as EgressError).code, `${server.host}:${server.port}`).toBe(code);
    }
    expect(tlsSmtp.connections + startTlsSmtp.connections).toBe(before);
  });
});

describe('the test seam', () => {
  it('is refused outside APP_ENV=test', () => {
    for (const env of ['production', 'development', '', 'TEST-like']) {
      process.env.APP_ENV = env;
      expect(() => setMailSocketForTests(null)).toThrow(/only with APP_ENV=test/);
    }
  });

  it('is ignored once APP_ENV is no longer test: the production gate decides', async () => {
    seam();
    process.env.APP_ENV = 'production';
    // The production resolver refuses the platform's own domain without a lookup; the seam
    // would have let the name through to the local server.
    process.env.APP_DOMAIN = 'example.test';
    const before = imapConnections;
    const error = await failure(checkImap({ host: IMAP_HOST, port: 993 }, credentials));
    expect((error as EgressError).code).toBe('self_host');
    expect(imapConnections).toBe(before);
    process.env.APP_ENV = 'test';
  });
});

describe('composeMime', () => {
  it('builds the raw message with threading headers and byte attachments', async () => {
    const raw = await composeMime({
      from: { name: 'Acme Roofing', address: USER },
      to: ['lead@example.net'],
      cc: [{ name: 'Sam', address: 'sam@example.net' }],
      subject: 'Re: Quote',
      text: 'Thanks for your message.',
      html: '<p>Thanks for your message.</p>',
      messageId: '<m1@acme-roofing.example>',
      inReplyTo: '<m0@example.net>',
      references: ['<m0@example.net>'],
      date: new Date('2026-12-01T10:00:00Z'),
      headers: { 'X-Auto-Response-Suppress': 'OOF, AutoReply' },
      attachments: [
        { filename: 'quote.txt', contentType: 'text/plain', content: Buffer.from('total 42') },
      ],
    });
    const text = raw.toString('utf8');
    expect(text).toContain('Message-ID: <m1@acme-roofing.example>');
    expect(text).toContain('In-Reply-To: <m0@example.net>');
    expect(text).toContain('References: <m0@example.net>');
    expect(text).toContain('Subject: Re: Quote');
    expect(text).toContain('X-Auto-Response-Suppress: OOF, AutoReply');
    expect(text).toContain('filename=quote.txt');
    expect(text).toContain('Content-Type: multipart/mixed');
  });
});
