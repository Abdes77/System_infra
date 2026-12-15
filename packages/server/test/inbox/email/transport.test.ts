// The email channel's transport (step TINBS06, design part 36 D6, D8, D10): the mailbox and SMTP
// ports over the checked mail socket, against ImapKit and its SMTP listener in the test process
// (./mail-server.ts), and the `email` channel adapter that sends through them. The IMAP and SMTP
// cases of the owner's `adapter.test.ts` (THIRD_PARTY.md); the Gmail and Graph cases are left
// out. No error, result or log line may carry a password, a server's text or an address.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type ImapMessage,
  type ImapSession,
  MAX_MESSAGE_BYTES,
  MailSocketError,
  setMailSocketForTests,
} from '../../../src/adapters/mail-socket.ts';
import {
  CHANNEL_CAPABILITIES,
  type ChannelContext,
  type SendParts,
} from '../../../src/inbox/channels/contract.ts';
import { channelAdapter } from '../../../src/inbox/channels/registry.ts';
import {
  channelLoopToken,
  createEmailAdapter,
  emailAdapter,
} from '../../../src/inbox/email/adapter.ts';
import { LOOP_HEADER } from '../../../src/inbox/email/config.ts';
import {
  checkChannelMail,
  type EmailChannelSecrets,
  MAILBOX_CACHE_BYTES,
  type MailboxMessage,
  mailboxOverSession,
  mailTransport,
  messageIdOfRaw,
  openChannelMailbox,
  setMailTransportForTests,
} from '../../../src/inbox/email/mailbox.ts';
import { parseEmail } from '../../../src/inbox/email/mime/parse.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import {
  CHANNEL_ID,
  CONVERSATION_ID,
  CUSTOMER,
  MAIL_PASSWORD,
  rawEmail,
  TENANT_ID,
} from './fixtures.ts';
import {
  createFakeMailTransport,
  type LocalMailServer,
  startLocalMailServer,
} from './mail-server.ts';

const secrets: EmailChannelSecrets = { imapPassword: MAIL_PASSWORD, smtpPassword: MAIL_PASSWORD };
const wrong: EmailChannelSecrets = {
  imapPassword: 'wrong-password',
  smtpPassword: 'wrong-password',
};
const KEY = 'inbox.send:2d4f6b8c-0e2a-4c4e-b6a8-7b9d1f3a5c07:0';

let server: LocalMailServer;
const logged: unknown[] = [];

beforeAll(async () => {
  server = await startLocalMailServer();
});

afterAll(async () => {
  await server.stop();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  setMailTransportForTests(null);
  setMailSocketForTests(null);
});

/** Records every console line: none may appear, let alone a secret. */
function watchConsole(): void {
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
  }
}

function channel(
  overrides: Partial<ChannelContext> = {},
  credentials: EmailChannelSecrets = secrets,
): ChannelContext {
  return {
    channelId: CHANNEL_ID,
    tenantId: TENANT_ID,
    kind: 'email',
    externalId: server.address,
    credentials,
    settings: { ...server.settings, fromName: 'Acme Roofing' },
    ...overrides,
  };
}

function parts(overrides: Partial<SendParts> = {}): SendParts {
  return {
    message: {
      kind: 'email',
      subject: 'Re: Roof leak',
      text: 'Hi Maria,\n\nThursday at 9 works.\n\nBest,\nSam',
      html: '<div>Hi Maria,</div>',
      cc: [
        { address: 'bob@example.net', name: 'Bob' },
        { address: server.address, name: null },
        { address: CUSTOMER, name: null },
      ],
      fromName: 'Sam at Acme Roofing',
    },
    conversationId: CONVERSATION_ID,
    recipientExternalId: CUSTOMER,
    externalThreadId: 'mid:<m0@example.com>',
    replyToExternalMessageId: '<m1@mail.example.com>',
    window: { open: true, closesAt: null },
    email: {
      inReplyTo: '<m1@mail.example.com>',
      references: ['<m0@example.com>', '<m1@mail.example.com>'],
      subject: 'Re: Roof leak',
    },
    sentByHuman: true,
    ...overrides,
  };
}

/** Every text an error carries: message, fields, stack and JSON. */
function textOf(value: unknown): string {
  if (value instanceof Error) {
    return [
      value.message,
      value.stack ?? '',
      JSON.stringify(value),
      String(value.cause ?? ''),
    ].join('\n');
  }
  return JSON.stringify(value);
}

/** The bytes of a fetched message; fails the test when there are none. */
function bytes(message: MailboxMessage | null): Uint8Array {
  if (message?.raw == null) throw new Error('expected the bytes of a message');
  return message.raw;
}

async function failure(work: Promise<unknown>): Promise<Error> {
  try {
    await work;
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a failure');
}

describe('the mailbox port over IMAP (TLS, like 993)', () => {
  it('logs in, finds the Sent folder, opens the folder read-only and logs in over SMTP', async () => {
    server.use();
    const checked = await checkChannelMail(server.settings, secrets);
    expect(checked.sentFolder).toBe('Sent');
    expect(checked.folder.uidValidity).toMatch(/^\d+$/);
    expect(checked.folder.uidNext).toBeGreaterThan(0);
    expect(server.smtpLogins.at(-1)).toEqual({ user: server.address, ok: true });
  });

  it('answers a wrong password with the code auth_failed, without the password or server text', async () => {
    server.use();
    const imap = await failure(openChannelMailbox(server.settings, wrong));
    expect(imap).toBeInstanceOf(MailSocketError);
    expect(imap).toMatchObject({ code: 'auth_failed', protocol: 'imap', retryable: false });
    const smtp = await failure(
      checkChannelMail(server.settings, { ...secrets, smtpPassword: 'wrong-password' }),
    );
    expect(smtp).toMatchObject({ code: 'auth_failed', protocol: 'smtp', retryable: false });
    expect(server.smtpLogins.at(-1)).toEqual({ user: server.address, ok: false });
    for (const error of [imap, smtp]) {
      expect(textOf(error)).not.toContain('wrong-password');
      expect(textOf(error)).not.toContain(MAIL_PASSWORD);
      expect(textOf(error)).not.toMatch(/Invalid username|AUTHENTICATIONFAILED/i);
    }
  });

  it('lists the UIDs after a cursor, oldest first, at most the limit, and fetches each one', async () => {
    server.use();
    const first = server.deliver(rawEmail({ messageId: '<first@example.com>' }));
    const second = server.deliver(rawEmail({ messageId: '<second@example.com>' }));
    const third = server.deliver(rawEmail({ messageId: '<third@example.com>' }));
    const mailbox = await openChannelMailbox(server.settings, secrets);
    try {
      const state = await mailbox.open('INBOX');
      expect(state.uidNext).toBe(third.uid + 1);
      const listed = await mailbox.listAfter(first.uid - 1, 2);
      expect(listed.map((entry) => entry.uid)).toEqual([first.uid, second.uid]);
      expect(listed.every((entry) => !entry.tooLarge && entry.size > 0)).toBe(true);
      const fetched = await mailbox.fetch(second.uid);
      expect(fetched?.raw).not.toBeNull();
      expect((await parseEmail(bytes(fetched))).messageId).toBe('<second@example.com>');
      // Not kept by the listing (past the limit): downloaded on its own.
      const later = await mailbox.fetch(third.uid);
      expect(messageIdOfRaw(bytes(later))).toBe('<third@example.com>');
      expect(await mailbox.listAfter(third.uid, 10)).toEqual([]);
      expect(await mailbox.fetch(third.uid + 100)).toBeNull();
      await expect(mailbox.listAfter(-1, 10)).rejects.toBeInstanceOf(TypeError);
    } finally {
      await mailbox.close();
    }
  });

  it('lists a message over 10 MiB as too large and never downloads it', async () => {
    server.use();
    const small = server.deliver(rawEmail({ messageId: '<small@example.com>' }));
    const big = server.deliver(
      `From: b@example.net\r\nTo: ${server.address}\r\nSubject: Big\r\nMessage-ID: <big@example.net>\r\n\r\n${'x'.repeat(MAX_MESSAGE_BYTES + 10)}\r\n`,
    );
    const mailbox = await openChannelMailbox(server.settings, secrets);
    try {
      await mailbox.open('INBOX');
      const listed = await mailbox.listAfter(small.uid - 1, 10);
      expect(listed.map((entry) => [entry.uid, entry.tooLarge])).toEqual([
        [small.uid, false],
        [big.uid, true],
      ]);
      expect(listed[1]?.size).toBeGreaterThan(MAX_MESSAGE_BYTES);
      expect(await mailbox.fetch(big.uid)).toEqual({
        uid: big.uid,
        size: listed[1]?.size,
        raw: null,
      });
      expect(messageIdOfRaw(bytes(await mailbox.fetch(small.uid)))).toBe('<small@example.com>');
    } finally {
      await mailbox.close();
    }
    expect(MAILBOX_CACHE_BYTES).toBeLessThan(2 * MAX_MESSAGE_BYTES);
  });

  it('leaves out a message expunged between its listing and its download, not as too large', async () => {
    // The mail socket answers no bytes for a message whose download found nothing; under
    // 10 MiB that message is gone (expunged), so it is neither listed nor fetched.
    const bytesOf = (text: string) => new TextEncoder().encode(text);
    const folder: ImapMessage[] = [
      { uid: 4, size: 120, source: bytesOf('Message-ID: <four@example.com>\r\n\r\nx') },
      { uid: 5, size: 120, source: null },
      { uid: 6, size: MAX_MESSAGE_BYTES + 1, source: null },
      { uid: 7, size: 120, source: bytesOf('Message-ID: <seven@example.com>\r\n\r\nx') },
    ];
    const session: ImapSession = {
      folders: async () => [],
      open: async () => ({ uidValidity: '9', uidNext: 8 }),
      fetchAfter: async (afterUid, limit) =>
        folder.filter((m) => m.uid > afterUid).slice(0, Math.max(0, limit)),
      append: async () => undefined,
      close: async () => undefined,
    };
    const mailbox = mailboxOverSession(session);
    await mailbox.open('INBOX');
    expect(await mailbox.listAfter(3, 10)).toEqual([
      { uid: 4, size: 120, tooLarge: false },
      { uid: 6, size: MAX_MESSAGE_BYTES + 1, tooLarge: true },
      { uid: 7, size: 120, tooLarge: false },
    ]);
    expect(await mailbox.fetch(5)).toBeNull();
    expect(await mailbox.fetch(6)).toEqual({ uid: 6, size: MAX_MESSAGE_BYTES + 1, raw: null });
    expect(messageIdOfRaw(bytes(await mailbox.fetch(7)))).toBe('<seven@example.com>');
    // The limit counts listed messages only: the gone one takes no place.
    expect((await mailbox.listAfter(3, 2)).map((entry) => entry.uid)).toEqual([4, 6]);
    await mailbox.close();
  });

  it('is refused by the gate for a host it refuses, before any connection', async () => {
    server.use();
    const settings = { ...server.settings, imap: { ...server.settings.imap, host: '127.0.0.1' } };
    const error = await failure(openChannelMailbox(settings, secrets));
    expect(error).toMatchObject({ name: 'EgressError', code: 'ip_literal' });
    const result = await emailAdapter.send(
      channel({ settings: { ...settings, smtp: { ...settings.smtp, host: '127.0.0.1' } } }),
      parts(),
      KEY,
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'mail_host_ip_literal', retryable: false },
    });
  });
});

describe('the email adapter over SMTP (STARTTLS, like 587)', () => {
  it('is the registered adapter of kind email, with the email capabilities', () => {
    expect(channelAdapter('email')).toBe(emailAdapter);
    expect(emailAdapter.capabilities).toEqual(CHANNEL_CAPABILITIES.email);
    expect(emailAdapter.verify).toBeUndefined();
    expect(emailAdapter.parse).toBeUndefined();
  });

  it('sends one email in the customer thread with the threading headers and our Message-ID', async () => {
    server.use();
    watchConsole();
    const adapter = createEmailAdapter({ clock: () => new Date('2026-11-11T21:00:00Z') });
    const before = server.messages('INBOX').length;
    const result = await adapter.send(channel(), parts(), KEY);
    expect(result).toMatchObject({ ok: true, sentAt: '2026-11-11T21:00:00.000Z' });
    // The listener delivers what it accepts (one copy per recipient) into the INBOX.
    const delivered = server.messages('INBOX').slice(before);
    expect(delivered.length).toBeGreaterThan(0);
    const sent = await parseEmail(delivered[0]?.raw ?? '');
    expect(result.ok && result.externalMessageId).toBe(sent.messageId);
    expect(sent.messageId).toMatch(/@acme-roofing\.com>$/);
    expect(sent.from).toEqual({ address: server.address, name: 'Sam at Acme Roofing' });
    expect(sent.to.map((item) => item.address)).toEqual([CUSTOMER]);
    expect(sent.cc.map((item) => item.address)).toEqual(['bob@example.net']);
    expect(sent.inReplyTo).toBe('<m1@mail.example.com>');
    expect(sent.references).toEqual(['<m0@example.com>', '<m1@mail.example.com>']);
    expect(sent.subject).toBe('Re: Roof leak');
    expect(sent.headers.get(LOOP_HEADER)).toEqual([
      channelLoopToken({ channelId: CHANNEL_ID, settings: server.settings }),
    ]);
    expect(sent.html).toContain('Hi Maria');
    // A retried send carries the same id; a text message gets an HTML part and a reply subject.
    const again = await adapter.send(
      channel(),
      parts({ message: { kind: 'text', text: 'Hi\n\nSee you' } }),
      KEY,
    );
    expect(again.ok && again.externalMessageId).toBe(sent.messageId);
    const retried = await parseEmail(server.messages('INBOX').at(-1)?.raw ?? '');
    expect(retried.subject).toBe('Re: Roof leak');
    expect(retried.html).toContain('dir="auto"');
    expect(logged).toEqual([]);
  });

  it('answers a refused recipient with its SMTP code, and nothing of the server text', async () => {
    server.use();
    watchConsole();
    server.refuseRecipient(CUSTOMER);
    const only = await emailAdapter.send(
      channel(),
      parts({ message: { kind: 'text', text: 'Hi' } }),
      KEY,
    );
    expect(only).toEqual({
      ok: false,
      error: {
        code: 'smtp_550',
        message: inboxText('error.send_failed'),
        retryable: false,
        retryAfterSeconds: null,
        windowClosed: false,
      },
    });
    // A copy that went out does not make the customer's refusal a success.
    const withCopy = await emailAdapter.send(channel(), parts(), KEY);
    expect(withCopy).toMatchObject({
      ok: false,
      error: { code: 'recipient_refused', retryable: false },
    });
    for (const result of [only, withCopy]) {
      expect(textOf(result)).not.toContain(CUSTOMER);
      expect(textOf(result)).not.toMatch(/Mailbox unavailable|does not exist/);
    }
    expect(logged).toEqual([]);
    server.refuseRecipient(CUSTOMER, false);
  });

  it('answers a wrong SMTP password with auth_failed, without the password', async () => {
    server.use();
    const result = await emailAdapter.send(
      channel({}, { ...secrets, smtpPassword: 'wrong-password' }),
      parts(),
      KEY,
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'auth_failed', retryable: false, message: inboxText('error.login_failed') },
    });
    expect(textOf(result)).not.toContain('wrong-password');
  });

  it('refuses what it cannot send before any connection', async () => {
    const fake = createFakeMailTransport();
    setMailTransportForTests(fake);
    const send = (ctx: ChannelContext, p: SendParts) => emailAdapter.send(ctx, p, KEY);
    expect(await send(channel({ credentials: {} }), parts())).toMatchObject({
      ok: false,
      error: { code: 'not_connected', retryable: false },
    });
    expect(await send(channel({ settings: { imap: {} } }), parts())).toMatchObject({
      ok: false,
      error: { code: 'not_connected' },
    });
    expect(await send(channel(), parts({ recipientExternalId: 'not an address' }))).toMatchObject({
      ok: false,
      error: { code: 'invalid_recipient', retryable: false },
    });
    const template = {
      kind: 'template' as const,
      templateName: 'x',
      languageCode: 'en_US',
      variables: [],
    };
    expect(await send(channel(), parts({ message: template }))).toMatchObject({
      ok: false,
      error: { code: 'unsupported' },
    });
    const media = {
      kind: 'media' as const,
      mediaKind: 'file' as const,
      storage: { bucket: 'b', path: 'p' },
      mimeType: 'application/pdf',
      caption: null,
    };
    expect(await send(channel(), parts({ message: media }))).toMatchObject({
      ok: false,
      error: { code: 'media_unavailable' },
    });
    expect(fake.sent).toEqual([]);
  });

  it('sends through the transport the factory returns (the fake of later steps)', async () => {
    const fake = createFakeMailTransport();
    setMailTransportForTests(fake);
    expect(mailTransport()).toBe(fake);
    const adapter = createEmailAdapter({
      media: async () => ({
        bytes: new TextEncoder().encode('%PDF-1.7'),
        mimeType: 'application/pdf',
        fileName: 'quote.pdf',
      }),
    });
    const result = await adapter.send(
      channel(),
      parts({
        message: {
          kind: 'media',
          mediaKind: 'file',
          storage: { bucket: 'b', path: 'p' },
          mimeType: 'application/pdf',
          caption: 'The quote',
        },
      }),
      KEY,
    );
    expect(result.ok).toBe(true);
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]?.server).toEqual({ host: 'smtp.example.test', port: 587 });
    expect(fake.sent[0]?.envelope).toEqual({ from: server.address, recipients: [CUSTOMER] });
    const sent = await parseEmail(fake.sent[0]?.raw ?? '');
    expect(sent.attachments.map((a) => a.fileName)).toEqual(['quote.pdf']);
    expect(result.ok && result.externalMessageId).toBe(sent.messageId);

    fake.fail.openSmtp = new MailSocketError('smtp', 'timeout', { retryable: true });
    expect(await adapter.send(channel(), parts(), KEY)).toMatchObject({
      ok: false,
      error: {
        code: 'smtp_timeout',
        retryable: true,
        message: inboxText('error.connection_failed'),
      },
    });
    fake.fail.send = new Error(`550 ${CUSTOMER} ${MAIL_PASSWORD}`);
    const thrown = await adapter.send(channel(), parts(), KEY);
    expect(thrown).toMatchObject({ ok: false, error: { code: 'send_error', retryable: true } });
    expect(textOf(thrown)).not.toContain(MAIL_PASSWORD);
    expect(textOf(thrown)).not.toContain(CUSTOMER);
  });

  it('keeps the test seam to APP_ENV=test', () => {
    vi.stubEnv('APP_ENV', 'production');
    expect(() => setMailTransportForTests(createFakeMailTransport())).toThrow(
      /only with APP_ENV=test/,
    );
    expect(mailTransport()).not.toHaveProperty('sent');
  });
});
