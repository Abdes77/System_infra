// The fake email provider (design part 9, 4.4): one inbox file per message, a repeated
// idempotency key writing nothing (and exactly one message after a send killed midway), a key that
// comes again with another message refused as Resend refuses it, stateless
// domains answered from EMAIL_FAKE_VERIFIED, and delivery events signed and verified in the Svix scheme with the public test secret only in
// the fake.
import { mkdtemp, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FAKE_WEBHOOK_SECRET,
  fakeEmailProvider,
  type ProviderMessage,
  readFakeInbox,
  resendEmailProvider,
  signFakeEvent,
} from '../../src/adapters/index.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const SECRET = `whsec_${Buffer.from('configured-secret-key').toString('base64')}`;

const saved = {
  inbox: process.env.FAKE_INBOX_DIR,
  verified: process.env.EMAIL_FAKE_VERIFIED,
  secret: process.env.EMAIL_WEBHOOK_SECRET,
  appEnv: process.env.APP_ENV,
};
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'fake-provider-'));
  vi.stubEnv('FAKE_INBOX_DIR', dir);
  vi.stubEnv('EMAIL_FAKE_VERIFIED', undefined);
  vi.stubEnv('EMAIL_WEBHOOK_SECRET', undefined);
  vi.stubEnv('APP_ENV', 'test');
});
afterEach(() => {
  for (const [name, value] of [
    ['FAKE_INBOX_DIR', saved.inbox],
    ['EMAIL_FAKE_VERIFIED', saved.verified],
    ['EMAIL_WEBHOOK_SECRET', saved.secret],
    ['APP_ENV', saved.appEnv],
  ] as const) {
    vi.stubEnv(name, value);
  }
});

const message = (over: Partial<ProviderMessage> = {}): ProviderMessage => ({
  from: 'Acme via Platform <mail@fallback.test>',
  to: 'Someone@Example.test',
  replyTo: 'answers@acme.test',
  subject: 'Hello',
  html: '<b>hi</b>',
  text: 'hi',
  attachments: [
    { filename: 'invoice.pdf', contentType: 'application/pdf', content: Buffer.from('%PDF') },
  ],
  headers: { 'x-erp-message': 'm1' },
  idempotencyKey: 'key-a',
  tags: { erp_tenant: 't1', erp_message: 'm1' },
  ...over,
});

/** The refusal of a key that was used with another message, as Resend gives it. */
const usedOtherwise = {
  name: 'EmailProviderError',
  status: 409,
  reason: 'invalid_idempotent_request',
};

const messageFiles = async () => (await readdir(dir)).filter((n) => n.endsWith('.json'));

describe('send', () => {
  it('writes one inbox file in the format of today, with sender, reply, attachment names and tags', async () => {
    const before = Date.now();
    const { providerId } = await fakeEmailProvider().send(message());
    const files = await messageFiles();
    expect(files).toHaveLength(1);
    const name = files[0] as string;
    const [stamp, ...rest] = name.replace(/\.json$/, '').split('-');
    expect(Number(stamp)).toBeGreaterThanOrEqual(before);
    expect(rest.join('-')).toBe(providerId);
    const stored = JSON.parse(await readFile(join(dir, name), 'utf8'));
    expect(stored).toEqual({
      id: providerId,
      to: 'Someone@Example.test',
      subject: 'Hello',
      html: '<b>hi</b>',
      text: 'hi',
      sentAt: expect.any(String),
      from: 'Acme via Platform <mail@fallback.test>',
      replyTo: 'answers@acme.test',
      attachments: ['invoice.pdf'],
      tags: { erp_tenant: 't1', erp_message: 'm1' },
    });
    expect(Date.parse(stored.sentAt)).toBeGreaterThanOrEqual(before);
    // Today's reader still finds it.
    const inbox = await readFakeInbox('someone@example.test');
    expect(inbox.map((m) => m.id)).toEqual([providerId]);
  });

  it('writes a message without the optional members', async () => {
    await fakeEmailProvider().send(
      message({ replyTo: undefined, attachments: undefined, tags: {}, headers: {} }),
    );
    const [name] = await messageFiles();
    const stored = JSON.parse(await readFile(join(dir, name as string), 'utf8'));
    expect(stored).toMatchObject({ replyTo: null, attachments: [], tags: {} });
  });

  it('answers the first provider id for a repeated key and writes no second file', async () => {
    const first = await fakeEmailProvider().send(message());
    // Another instance, as after a crash and a retry in a new process.
    const again = await fakeEmailProvider().send(message());
    expect(again.providerId).toBe(first.providerId);
    expect(await messageFiles()).toHaveLength(1);
    // With another subject it is another message: refused, and nothing is written.
    await expect(
      fakeEmailProvider().send(message({ subject: 'Hello again' })),
    ).rejects.toMatchObject(usedOtherwise);
    expect(await messageFiles()).toHaveLength(1);
    const other = await fakeEmailProvider().send(message({ idempotencyKey: 'key-b' }));
    expect(other.providerId).not.toBe(first.providerId);
    expect(await messageFiles()).toHaveLength(2);
  });

  it('writes one file when two sends with one key race', async () => {
    const p = fakeEmailProvider();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => p.send(message({ idempotencyKey: 'key-race' }))),
    );
    expect(new Set(results.map((r) => r.providerId)).size).toBe(1);
    expect(await messageFiles()).toHaveLength(1);
  });

  it('after a kill between claiming a key and writing its message, the next send writes exactly one message', async () => {
    // The state a SIGKILL leaves after the claim: the key's marker is in place, the inbox holds
    // no message for it, only the dead send's temporary file, which no reader lists.
    const first = await fakeEmailProvider().send(message({ idempotencyKey: 'key-killed' }));
    const [name] = (await messageFiles()) as [string];
    await rename(join(dir, name), join(dir, `.${name}.tmp`));
    expect(await readdir(join(dir, '.keys'))).toHaveLength(1);
    expect(await messageFiles()).toHaveLength(0);

    // The retry, in a new process: exactly one message, the one the dead send claimed.
    // Another subject is refused, and the dead send's message is put back all the same.
    const retries = await Promise.allSettled(
      Array.from({ length: 3 }, () =>
        fakeEmailProvider().send(message({ idempotencyKey: 'key-killed', subject: 'Retry' })),
      ),
    );
    expect(retries).toEqual(
      Array.from({ length: 3 }, () => ({
        status: 'rejected',
        reason: expect.objectContaining(usedOtherwise),
      })),
    );
    expect(await messageFiles()).toEqual([name]);
    const inbox = await readFakeInbox('someone@example.test');
    expect(inbox.map((m) => [m.id, m.subject])).toEqual([[first.providerId, 'Hello']]);

    // A further send writes none.
    const further = await fakeEmailProvider().send(message({ idempotencyKey: 'key-killed' }));
    expect(further).toEqual({ providerId: first.providerId, repeated: true });
    expect(await messageFiles()).toEqual([name]);
  });

  it('after a kill before the claim, the next send claims the key and writes one message', async () => {
    // A send killed while writing its temporary file claimed nothing.
    await writeFile(join(dir, `.${Date.now()}-dead.json.tmp`), '{"id":"half', 'utf8');
    const sent = await fakeEmailProvider().send(message({ idempotencyKey: 'key-early' }));
    expect(sent.repeated).toBeUndefined();
    expect(await messageFiles()).toHaveLength(1);
    const again = await fakeEmailProvider().send(message({ idempotencyKey: 'key-early' }));
    expect(again).toEqual({ providerId: sent.providerId, repeated: true });
    expect(await messageFiles()).toHaveLength(1);
  });
});

describe('domains', () => {
  it('answers fake_<domain> and three records under the domain, the same in two instances', async () => {
    const a = await fakeEmailProvider().createDomain('acme.test', { region: 'eu-west-1' });
    const b = await fakeEmailProvider().createDomain('acme.test', { region: 'eu-west-1' });
    expect(a.providerId).toBe('fake_acme.test');
    expect(b).toEqual(a);
    expect(a.records.map((r) => [r.type, r.name])).toEqual([
      ['TXT', 'resend._domainkey.acme.test'],
      ['MX', 'send.acme.test'],
      ['TXT', 'send.acme.test'],
    ]);
    expect(a.records.every((r) => r.status === 'pending' && r.value !== '')).toBe(true);
    expect(a.records[1]?.priority).toBe(10);
  });

  it('reads verified from EMAIL_FAKE_VERIFIED in another instance than the one that created it', async () => {
    const { providerId } = await fakeEmailProvider().createDomain('acme.test', {
      region: 'eu-west-1',
    });
    const reader = fakeEmailProvider();
    await reader.verifyDomain(providerId);
    expect((await reader.getDomain(providerId)).status).toBe('pending');
    vi.stubEnv('EMAIL_FAKE_VERIFIED', 'other.test, ACME.test');
    const got = await fakeEmailProvider().getDomain(providerId);
    expect(got.status).toBe('verified');
    expect(got.records.every((r) => r.status === 'verified')).toBe(true);
    expect((await fakeEmailProvider().getDomain('fake_third.test')).status).toBe('pending');
  });

  it('refuses an id it did not give', async () => {
    await expect(fakeEmailProvider().getDomain('d_123')).rejects.toThrow(/no such domain/);
  });

  it('lists no domains unless a test gives some; removing takes one off that list', async () => {
    expect(await fakeEmailProvider().listDomains()).toEqual([]);
    await fakeEmailProvider().removeDomain('fake_acme.test');
    const p = fakeEmailProvider({ domains: ['a.test', 'b.test'] });
    expect(await p.listDomains()).toEqual([
      { providerId: 'fake_a.test', domain: 'a.test' },
      { providerId: 'fake_b.test', domain: 'b.test' },
    ]);
    await p.removeDomain('fake_a.test');
    expect(await p.listDomains()).toEqual([{ providerId: 'fake_b.test', domain: 'b.test' }]);
  });
});

describe('events', () => {
  const body = JSON.stringify({ type: 'email.bounced', data: { email_id: 'p1' } });
  const now = 1_800_000_000;

  it('signs and verifies with the public test secret when EMAIL_WEBHOOK_SECRET is unset', () => {
    const fake = fakeEmailProvider();
    const headers = signFakeEvent(body, undefined, now);
    expect(Object.keys(headers).sort()).toEqual(['svix-id', 'svix-signature', 'svix-timestamp']);
    expect(headers['svix-timestamp']).toBe(String(now));
    expect(headers['svix-signature']).toMatch(/^v1,[A-Za-z0-9+/]+=*$/);
    expect(fake.verifyEvent(headers, body, now)).toBe(true);
    expect(fake.verifyEvent(signFakeEvent(body, FAKE_WEBHOOK_SECRET, now), body, now)).toBe(true);
    expect(fake.verifyEvent(headers, body.replace('p1', 'p2'), now)).toBe(false);
    expect(fake.verifyEvent(headers, body, now + 301)).toBe(false);
    expect(fake.parseEvent(body)).toEqual({ providerId: 'p1', status: 'bounced' });
  });

  it('signs with now by default', () => {
    const headers = signFakeEvent(body);
    const nowSeconds = Math.floor(Date.now() / 1000);
    expect(Math.abs(Number(headers['svix-timestamp']) - nowSeconds)).toBeLessThanOrEqual(1);
    expect(fakeEmailProvider().verifyEvent(headers, body, nowSeconds)).toBe(true);
  });

  it('uses EMAIL_WEBHOOK_SECRET when it is set, and then not the public one', () => {
    vi.stubEnv('EMAIL_WEBHOOK_SECRET', SECRET);
    const fake = fakeEmailProvider();
    const configured = signFakeEvent(body, undefined, now);
    expect(fake.verifyEvent(configured, body, now)).toBe(true);
    expect(fake.verifyEvent(signFakeEvent(body, SECRET, now), body, now)).toBe(true);
    expect(fake.verifyEvent(signFakeEvent(body, FAKE_WEBHOOK_SECRET, now), body, now)).toBe(false);
  });

  it('takes the public test secret only with APP_ENV development or test', () => {
    const headers = signFakeEvent(body, FAKE_WEBHOOK_SECRET, now);
    vi.stubEnv('APP_ENV', 'development');
    expect(fakeEmailProvider().verifyEvent(headers, body, now)).toBe(true);
    vi.stubEnv('APP_ENV', 'production');
    expect(fakeEmailProvider().verifyEvent(headers, body, now)).toBe(false);
    vi.stubEnv('APP_ENV', undefined);
    expect(fakeEmailProvider().verifyEvent(headers, body, now)).toBe(false);
  });

  it('the Resend driver never accepts the public test secret', () => {
    const resend = resendEmailProvider({ apiKey: 're_dummy', fetch: async () => new Response() });
    const headers = signFakeEvent(body, FAKE_WEBHOOK_SECRET, now);
    // Unset: every event is refused, whatever signed it.
    expect(resend.verifyEvent(headers, body, now)).toBe(false);
    expect(resend.verifyEvent(signFakeEvent(body, SECRET, now), body, now)).toBe(false);
    // Set to the public secret itself: still refused.
    vi.stubEnv('EMAIL_WEBHOOK_SECRET', FAKE_WEBHOOK_SECRET);
    expect(resend.verifyEvent(headers, body, now)).toBe(false);
    // Set to the public key without its prefix: still refused.
    vi.stubEnv('EMAIL_WEBHOOK_SECRET', FAKE_WEBHOOK_SECRET.slice('whsec_'.length));
    expect(resend.verifyEvent(headers, body, now)).toBe(false);
    // Set to a real secret: that one works, the public one does not.
    vi.stubEnv('EMAIL_WEBHOOK_SECRET', SECRET);
    expect(resend.verifyEvent(signFakeEvent(body, SECRET, now), body, now)).toBe(true);
    expect(resend.verifyEvent(headers, body, now)).toBe(false);
  });
});
