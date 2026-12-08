// `sendEmail` with the `EmailMessage` union (design part 9, 2.23 and 4.4): platform mail goes from
// EMAIL_FROM through `emailProvider()`, a provider's refusal is an `EmailSendError` that says
// whether a retry can help, and the type cases that make TypeScript refuse a send that does not
// choose stay in place.
import { readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newId } from '@erp/db/id';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailSendError, readFakeInbox, sendEmail } from '../../src/adapters/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const saved = {
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  FAKE_INBOX_DIR: process.env.FAKE_INBOX_DIR,
  EMAIL_FROM: process.env.EMAIL_FROM,
};

beforeEach(async () => {
  delete process.env.RESEND_API_KEY;
  process.env.FAKE_INBOX_DIR = await mkdtemp(join(tmpdir(), 'inbox-union-'));
  process.env.EMAIL_FROM = 'Platform <platform@example.test>';
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

const content = (to: string) => ({ to, subject: 'Hello', html: '<p>Hi</p>', text: 'Hi' });

const failWith = (status: number) => {
  process.env.RESEND_API_KEY = 're_test_key';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{"message":"no"}', { status })),
  );
};

describe('platform mail', () => {
  it('is sent from EMAIL_FROM, answers sent with no message id and lands in the inbox', async () => {
    const to = `${newId()}@example.test`;
    const result = await sendEmail({ ...content(to), platform: true });
    expect(result).toMatchObject({ status: 'sent', messageId: null });
    expect(result.status === 'sent' && typeof result.providerId).toBe('string');
    const box = await readFakeInbox(to);
    expect(box).toHaveLength(1);
    expect(box[0]).toMatchObject({
      to,
      subject: 'Hello',
      from: 'Platform <platform@example.test>',
      replyTo: null,
      attachments: [],
      tenantId: null,
    });
  });

  it('defaults to the Resend test sender without EMAIL_FROM', async () => {
    delete process.env.EMAIL_FROM;
    const to = `${newId()}@example.test`;
    await sendEmail({ ...content(to), platform: true });
    expect((await readFakeInbox(to))[0]?.from).toBe('onboarding@resend.dev');
  });

  it('keeps the reply address and the attachment names in the inbox record', async () => {
    const to = `${newId()}@example.test`;
    await sendEmail({
      ...content(to),
      platform: true,
      replyTo: 'help@example.test',
      attachments: [
        { filename: 'a.pdf', contentType: 'application/pdf', content: Uint8Array.of(1, 2) },
        { filename: 'b.txt', contentType: 'text/plain', content: Uint8Array.of(3) },
      ],
    });
    const [record] = await readFakeInbox(to);
    expect(record).toMatchObject({ replyTo: 'help@example.test', attachments: ['a.pdf', 'b.txt'] });
  });

  it('sends once for one idempotency key', async () => {
    const to = `${newId()}@example.test`;
    const idempotencyKey = newId();
    const first = await sendEmail({ ...content(to), platform: true, idempotencyKey });
    const second = await sendEmail({ ...content(to), platform: true, idempotencyKey });
    expect(second).toEqual(first);
    expect(await readFakeInbox(to)).toHaveLength(1);
  });
});

describe('tenant mail before the tenant path', () => {
  it('goes the same way and answers sent', async () => {
    const to = `${newId()}@example.test`;
    const usage = vi.fn(async () => {});
    const result = await sendEmail(
      { ...content(to), tenant: { id: 'tenant-1', audience: 'member', kind: 'invitation' } },
      { usage },
    );
    expect(result).toMatchObject({ status: 'sent', messageId: null });
    expect(await readFakeInbox(to)).toHaveLength(1);
    expect(usage).toHaveBeenCalledTimes(1);
  });
});

describe('a refused send', () => {
  it('a provider 500 rejects with a transient EmailSendError naming the status', async () => {
    failWith(500);
    const error = await sendEmail({ ...content(`${newId()}@example.test`), platform: true }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(EmailSendError);
    expect(error).toMatchObject({ transient: true, code: 'provider_500' });
    expect((error as Error).message).toMatch(/Resend answered 500/);
  });

  it('a provider 429 is transient', async () => {
    failWith(429);
    await expect(
      sendEmail({ ...content(`${newId()}@example.test`), platform: true }),
    ).rejects.toMatchObject({ transient: true, code: 'provider_429' });
  });

  it('a provider 422 rejects with a permanent EmailSendError', async () => {
    failWith(422);
    const error = await sendEmail({ ...content(`${newId()}@example.test`), platform: true }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(EmailSendError);
    expect(error).toMatchObject({ transient: false, code: 'provider_422' });
    expect((error as Error).message).toMatch(/Resend answered 422/);
  });

  it('a network error is transient', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );
    await expect(
      sendEmail({ ...content(`${newId()}@example.test`), platform: true }),
    ).rejects.toMatchObject({ name: 'EmailSendError', transient: true, code: 'network_error' });
  });
});

describe('the type cases', () => {
  it('stay in src, with one @ts-expect-error line per refused message', () => {
    const file = readFileSync(join(here, '../../src/adapters/email.type-cases.ts'), 'utf8');
    const lines = file.split('\n').filter((l) => l.trim().startsWith('// @ts-expect-error'));
    expect(lines).toHaveLength(3);
    expect(file).toContain('return sendEmail({ ...content });');
    expect(file).toContain('return sendEmail({ ...content, platform: true, tenant: member });');
    expect(file).toContain("return sendEmail({ ...content, tenant: { id: 't', kind: 'k' } });");
  });
});
