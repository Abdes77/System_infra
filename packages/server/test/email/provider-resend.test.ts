// The Resend driver of the email provider (design part 9, 4.4 and 2.30) against a local stub:
// the requests it makes, the members it leaves out, its errors, the domain list across pages and
// the Svix signature check of delivery events.
import { createHmac } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EmailProviderError,
  emailProvider,
  type ProviderMessage,
  resendEmailProvider,
  signFakeEvent,
} from '../../src/adapters/index.ts';
import { type ResendStub, startResendStub } from './resend-stub.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const KEY = 're_test_key_123';
const SECRET = `whsec_${Buffer.from('resend-test-secret-key-bytes').toString('base64')}`;
const OTHER_SECRET = `whsec_${Buffer.from('another-secret-key-bytes').toString('base64')}`;

const message = (over: Partial<ProviderMessage> = {}): ProviderMessage => ({
  from: 'Acme <mail@acme.test>',
  to: 'someone@example.test',
  subject: 'Hello',
  html: '<b>hi</b>',
  text: 'hi',
  headers: {},
  idempotencyKey: 'key-1',
  tags: {},
  ...over,
});

let stub: ResendStub;
const saved = {
  key: process.env.RESEND_API_KEY,
  secret: process.env.EMAIL_WEBHOOK_SECRET,
  region: process.env.EMAIL_REGION,
};

beforeAll(async () => {
  stub = await startResendStub();
});
afterAll(async () => {
  await stub.close();
});
beforeEach(() => {
  stub.requests.length = 0;
  stub.answer(() => ({ status: 200, json: {} }));
  vi.stubEnv('EMAIL_WEBHOOK_SECRET', undefined);
  vi.stubEnv('EMAIL_REGION', undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const [name, value] of [
    ['RESEND_API_KEY', saved.key],
    ['EMAIL_WEBHOOK_SECRET', saved.secret],
    ['EMAIL_REGION', saved.region],
  ] as const) {
    vi.stubEnv(name, value);
  }
});

const provider = () => resendEmailProvider({ apiKey: KEY, baseUrl: stub.baseUrl });

describe('choosing the driver', () => {
  it('is Resend with RESEND_API_KEY, else the fake', () => {
    vi.stubEnv('RESEND_API_KEY', KEY);
    expect(emailProvider().name).toBe('resend');
    vi.stubEnv('RESEND_API_KEY', undefined);
    expect(emailProvider().name).toBe('fake');
  });
});

describe('send', () => {
  it('posts the message with the key and the idempotency key, and answers the id', async () => {
    stub.answer(() => ({ json: { id: 'email_1' } }));
    const result = await provider().send(message());
    expect(result).toEqual({ providerId: 'email_1' });
    const [request] = stub.requests;
    expect(request?.method).toBe('POST');
    expect(request?.path).toBe('/emails');
    expect(request?.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(request?.headers['idempotency-key']).toBe('key-1');
    expect(request?.headers['content-type']).toBe('application/json');
    // Empty optional members are left out: exactly the five of today's body.
    expect(request?.body).toEqual({
      from: 'Acme <mail@acme.test>',
      to: ['someone@example.test'],
      subject: 'Hello',
      html: '<b>hi</b>',
      text: 'hi',
    });
  });

  it('sends reply_to, attachments in base64, headers and tags when present', async () => {
    stub.answer(() => ({ json: { id: 'email_2' } }));
    await provider().send(
      message({
        replyTo: 'answers@acme.test',
        attachments: [
          { filename: 'a.pdf', contentType: 'application/pdf', content: Buffer.from('%PDF-1') },
        ],
        headers: { 'x-erp-message': 'm1' },
        tags: { erp_tenant: 't1', erp_message: 'm1' },
      }),
    );
    expect(stub.requests[0]?.body).toEqual({
      from: 'Acme <mail@acme.test>',
      to: ['someone@example.test'],
      subject: 'Hello',
      html: '<b>hi</b>',
      text: 'hi',
      reply_to: 'answers@acme.test',
      attachments: [
        {
          filename: 'a.pdf',
          content: Buffer.from('%PDF-1').toString('base64'),
          content_type: 'application/pdf',
        },
      ],
      headers: { 'x-erp-message': 'm1' },
      tags: [
        { name: 'erp_tenant', value: 't1' },
        { name: 'erp_message', value: 'm1' },
      ],
    });
  });

  it('encodes only the bytes of an attachment view', async () => {
    const whole = new Uint8Array([1, 2, 3, 4, 5, 6]);
    await provider().send(
      message({
        attachments: [{ filename: 'b.bin', contentType: 'x/y', content: whole.subarray(2, 4) }],
      }),
    );
    const body = stub.requests[0]?.body as { attachments: { content: string }[] };
    expect(body.attachments[0]?.content).toBe(Buffer.from([3, 4]).toString('base64'));
  });

  it('answers providerId null for an ok answer without an id', async () => {
    stub.answer(() => ({ json: {} }));
    expect(await provider().send(message())).toEqual({ providerId: null });
    stub.answer(() => ({ status: 200 }));
    expect(await provider().send(message())).toEqual({ providerId: null });
  });

  it('throws an error with the status for a non-ok answer, without the key or the body', async () => {
    for (const status of [400, 401, 422, 429, 500]) {
      stub.answer(() => ({ status, json: { message: 'someone@example.test is bad' } }));
      const error = await provider()
        .send(message())
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(EmailProviderError);
      expect((error as EmailProviderError).status).toBe(status);
      expect((error as Error).message).toContain(`Resend answered ${status}`);
      expect((error as Error).message).not.toContain(KEY);
      expect((error as Error).message).not.toContain('@');
    }
  });

  it('uses an injected fetch, and globalThis.fetch read at call time by default', async () => {
    const injected = vi.fn(async () => Response.json({ id: 'via_injected' }));
    const withFetch = resendEmailProvider({ apiKey: KEY, fetch: injected });
    expect(await withFetch.send(message())).toEqual({ providerId: 'via_injected' });
    expect(injected).toHaveBeenCalledWith('https://api.resend.com/emails', expect.anything());

    const plain = resendEmailProvider({ apiKey: KEY });
    const global = vi.fn(async () => Response.json({ id: 'via_global' }));
    vi.stubGlobal('fetch', global);
    expect(await plain.send(message())).toEqual({ providerId: 'via_global' });
    expect(global).toHaveBeenCalledTimes(1);
  });
});

describe('domains', () => {
  const records = [
    {
      record: 'SPF',
      name: 'send',
      type: 'MX',
      ttl: 'Auto',
      status: 'not_started',
      value: 'feedback-smtp.eu-west-1.amazonses.com',
      priority: 10,
    },
    {
      record: 'SPF',
      name: 'send',
      value: '"v=spf1 include:amazonses.com ~all"',
      type: 'TXT',
      ttl: 'Auto',
      status: 'not_started',
    },
    {
      record: 'DKIM',
      name: 'resend._domainkey',
      value: 'p=MIGf',
      type: 'TXT',
      status: 'verified',
      ttl: 'Auto',
    },
  ];

  it('creates a domain in EMAIL_REGION and maps its records to full names', async () => {
    stub.answer(() => ({ status: 201, json: { id: 'd_1', name: 'acme.test', records } }));
    const result = await provider().createDomain('acme.test', { region: 'us-east-1' });
    expect(stub.requests[0]).toMatchObject({
      method: 'POST',
      path: '/domains',
      body: { name: 'acme.test', region: 'us-east-1' },
    });
    expect(stub.requests[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(result).toEqual({
      providerId: 'd_1',
      records: [
        {
          type: 'MX',
          name: 'send.acme.test',
          value: 'feedback-smtp.eu-west-1.amazonses.com',
          priority: 10,
          status: 'not_started',
        },
        {
          type: 'TXT',
          name: 'send.acme.test',
          value: '"v=spf1 include:amazonses.com ~all"',
          status: 'not_started',
        },
        { type: 'TXT', name: 'resend._domainkey.acme.test', value: 'p=MIGf', status: 'verified' },
      ],
    });
  });

  it('defaults the region to EMAIL_REGION, then eu-west-1', async () => {
    stub.answer(() => ({ json: { id: 'd_1', records: [] } }));
    await provider().createDomain('acme.test', { region: '' });
    vi.stubEnv('EMAIL_REGION', 'sa-east-1');
    await provider().createDomain('acme.test', { region: '' });
    expect(stub.requests.map((r) => (r.body as { region: string }).region)).toEqual([
      'eu-west-1',
      'sa-east-1',
    ]);
  });

  it('throws when a created domain comes back without an id', async () => {
    stub.answer(() => ({ json: { records: [] } }));
    await expect(provider().createDomain('acme.test', { region: 'eu-west-1' })).rejects.toThrow(
      EmailProviderError,
    );
  });

  it('verifies, reads and removes a domain by its id', async () => {
    const p = provider();
    stub.answer(() => ({ json: { object: 'domain', id: 'd/1' } }));
    await p.verifyDomain('d/1');
    stub.answer(() => ({ json: { id: 'd/1', name: 'acme.test', status: 'verified', records } }));
    const got = await p.getDomain('d/1');
    stub.answer(() => ({ json: { object: 'domain', id: 'd/1', deleted: true } }));
    await p.removeDomain('d/1');
    expect(stub.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'POST /domains/d%2F1/verify',
      'GET /domains/d%2F1',
      'DELETE /domains/d%2F1',
    ]);
    expect(got.status).toBe('verified');
    expect(got.records.map((r) => r.name)).toEqual([
      'send.acme.test',
      'send.acme.test',
      'resend._domainkey.acme.test',
    ]);
  });

  it('maps the provider status to pending, verified or failed', async () => {
    const cases: [string | undefined, string][] = [
      ['verified', 'verified'],
      ['failed', 'failed'],
      ['partially_failed', 'failed'],
      ['pending', 'pending'],
      ['not_started', 'pending'],
      ['partially_verified', 'pending'],
      ['temporary_failure', 'pending'],
      [undefined, 'pending'],
    ];
    for (const [given, expected] of cases) {
      stub.answer(() => ({ json: { id: 'd_1', name: 'acme.test', status: given, records: [] } }));
      expect((await provider().getDomain('d_1')).status).toBe(expected);
    }
  });

  it('treats removing a domain the provider no longer holds as done; other errors throw', async () => {
    stub.answer(() => ({ status: 404, json: { name: 'not_found' } }));
    await expect(provider().removeDomain('gone')).resolves.toBeUndefined();
    stub.answer(() => ({ status: 500, json: {} }));
    await expect(provider().removeDomain('d_1')).rejects.toThrow(/Resend answered 500/);
    stub.answer(() => ({ status: 404, json: {} }));
    await expect(provider().getDomain('gone')).rejects.toThrow(/Resend answered 404/);
    stub.answer(() => ({ status: 403, json: {} }));
    await expect(provider().verifyDomain('d_1')).rejects.toThrow(/Resend answered 403/);
  });

  it('lists every page of domains', async () => {
    const all = Array.from({ length: 5 }, (_, i) => ({ id: `d_${i}`, name: `n${i}.test` }));
    stub.answer((request) => {
      const url = new URL(request.path, 'http://stub');
      const after = url.searchParams.get('after');
      const start = after ? all.findIndex((d) => d.id === after) + 1 : 0;
      const page = all.slice(start, start + 2);
      return { json: { object: 'list', has_more: start + 2 < all.length, data: page } };
    });
    const listed = await provider().listDomains();
    expect(listed).toEqual(all.map((d) => ({ providerId: d.id, domain: d.name })));
    expect(stub.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /domains?limit=100',
      'GET /domains?limit=100&after=d_1',
      'GET /domains?limit=100&after=d_3',
    ]);
  });

  it('throws when a page of the list fails', async () => {
    stub.answer(() => ({ status: 401, json: {} }));
    await expect(provider().listDomains()).rejects.toThrow(/Resend answered 401/);
  });
});

describe('delivery events', () => {
  const body = JSON.stringify({ type: 'email.delivered', data: { email_id: 'email_1' } });
  const now = 1_800_000_000;

  /** Svix headers computed here independently of the driver. */
  function svix(secret: string, payload: string, timestamp: number, id = 'msg_1') {
    const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
    const mac = createHmac('sha256', key).update(`${id}.${timestamp}.${payload}`).digest('base64');
    return { 'svix-id': id, 'svix-timestamp': String(timestamp), 'svix-signature': `v1,${mac}` };
  }

  it('accepts a valid signature, in any header case', () => {
    vi.stubEnv('EMAIL_WEBHOOK_SECRET', SECRET);
    const headers = svix(SECRET, body, now);
    expect(provider().verifyEvent(headers, body, now)).toBe(true);
    const upper = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toUpperCase(), v]));
    expect(provider().verifyEvent(upper, body, now)).toBe(true);
    // The driver agrees with the exported signer.
    expect(provider().verifyEvent(signFakeEvent(body, SECRET, now), body, now)).toBe(true);
  });

  it('refuses a changed body, another secret and a stale or future timestamp', () => {
    vi.stubEnv('EMAIL_WEBHOOK_SECRET', SECRET);
    const headers = svix(SECRET, body, now);
    expect(provider().verifyEvent(headers, `${body} `, now)).toBe(false);
    expect(provider().verifyEvent(svix(OTHER_SECRET, body, now), body, now)).toBe(false);
    expect(provider().verifyEvent(headers, body, now + 300)).toBe(true);
    expect(provider().verifyEvent(headers, body, now + 301)).toBe(false);
    expect(provider().verifyEvent(headers, body, now - 300)).toBe(true);
    expect(provider().verifyEvent(headers, body, now - 301)).toBe(false);
  });

  it('accepts two signatures of which one is right', () => {
    vi.stubEnv('EMAIL_WEBHOOK_SECRET', SECRET);
    const right = svix(SECRET, body, now)['svix-signature'];
    const wrong = svix(OTHER_SECRET, body, now)['svix-signature'];
    for (const both of [`${wrong} ${right}`, `${right} ${wrong}`]) {
      const headers = { ...svix(SECRET, body, now), 'svix-signature': both };
      expect(provider().verifyEvent(headers, body, now)).toBe(true);
    }
    const none = { ...svix(SECRET, body, now), 'svix-signature': `${wrong} v1,AAAA` };
    expect(provider().verifyEvent(none, body, now)).toBe(false);
  });

  it('answers false, never throws, for missing, oversized or malformed headers', () => {
    vi.stubEnv('EMAIL_WEBHOOK_SECRET', SECRET);
    const good = svix(SECRET, body, now);
    const junk: Record<string, string>[] = [
      {},
      { 'svix-timestamp': good['svix-timestamp'], 'svix-signature': good['svix-signature'] },
      { 'svix-id': good['svix-id'], 'svix-signature': good['svix-signature'] },
      { 'svix-id': good['svix-id'], 'svix-timestamp': good['svix-timestamp'] },
      { ...good, 'svix-timestamp': 'yesterday' },
      { ...good, 'svix-timestamp': '1e9' },
      { ...good, 'svix-timestamp': '' },
      { ...good, 'svix-signature': '' },
      { ...good, 'svix-signature': 'v1' },
      { ...good, 'svix-signature': 'v2,abc' },
      { ...good, 'svix-signature': good['svix-signature'].slice(3) },
      { ...good, 'svix-signature': `${'v1,AAAA '.repeat(1000)}${good['svix-signature']}` },
      { ...good, 'svix-id': 'x'.repeat(10_000) },
      { ...good, 'svix-id': 123 as unknown as string },
    ];
    for (const headers of junk) {
      expect(provider().verifyEvent(headers, body, now)).toBe(false);
    }
    expect(provider().verifyEvent(null as unknown as Record<string, string>, body, now)).toBe(
      false,
    );
    expect(provider().verifyEvent(good, undefined as unknown as string, now)).toBe(false);
    expect(provider().verifyEvent(good, body, Number.NaN)).toBe(false);
  });

  it('refuses every event while EMAIL_WEBHOOK_SECRET is unset', () => {
    const fakeSigned = signFakeEvent(body, undefined, now);
    expect(provider().verifyEvent(fakeSigned, body, now)).toBe(false);
    expect(provider().verifyEvent(svix(SECRET, body, now), body, now)).toBe(false);
  });

  it('refuses an unusable secret', () => {
    vi.stubEnv('EMAIL_WEBHOOK_SECRET', 'whsec_');
    expect(provider().verifyEvent(svix(SECRET, body, now), body, now)).toBe(false);
    vi.stubEnv('EMAIL_WEBHOOK_SECRET', 'whsec_not base64!');
    expect(provider().verifyEvent(svix(SECRET, body, now), body, now)).toBe(false);
  });

  it('maps the five delivery types and nothing else', () => {
    const p = provider();
    const event = (type: string, data: unknown = { email_id: 'email_9' }) =>
      JSON.stringify({ type, created_at: '2026-12-08T10:00:00.000Z', data });
    expect(p.parseEvent(event('email.sent'))).toEqual({ providerId: 'email_9', status: 'sent' });
    expect(p.parseEvent(event('email.delivery_delayed'))?.status).toBe('delayed');
    expect(p.parseEvent(event('email.delivered'))?.status).toBe('delivered');
    expect(p.parseEvent(event('email.bounced'))?.status).toBe('bounced');
    expect(p.parseEvent(event('email.complained'))?.status).toBe('complained');
    for (const other of ['email.opened', 'email.clicked', 'domain.updated', 'toString', '']) {
      expect(p.parseEvent(event(other))).toBeNull();
    }
    expect(p.parseEvent(event('email.sent', {}))).toBeNull();
    expect(p.parseEvent(event('email.sent', null))).toBeNull();
    expect(p.parseEvent(event('email.sent', { email_id: 7 }))).toBeNull();
    expect(p.parseEvent('not json')).toBeNull();
    expect(p.parseEvent('null')).toBeNull();
  });
});
