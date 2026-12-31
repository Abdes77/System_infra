// Units of the website chat (step TINB2S09; autobuild/SPEC.md QINB.30): tokens, origins, address
// hashing and the client address, public keys and secrets, the settings, and the adapter. Ported
// from the owner's repository (`packages/channels/widget/src/units.test.ts`, see THIRD_PARTY.md):
// its token, origin, address and key cases with this platform's claims (`tid` for the source's
// business and agency); its photo checks become TINB2S18's upload cases, its realtime and phone
// cases are not ported (no realtime; phone numbers are `resolveLead`'s, unchanged).
import { createHmac } from 'node:crypto';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { ChannelContext, SendParts } from '../../../src/inbox/channels/contract.ts';
import { channelAdapter } from '../../../src/inbox/channels/registry.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import { createWidgetAdapter, widgetProviderId } from '../../../src/inbox/widget/adapter.ts';
import {
  generateWidgetKey,
  isWidgetKey,
  newWidgetSigningSecret,
  readWidgetSettings,
  widgetGreeting,
  widgetSettingsSchema,
  widgetSigningSecret,
} from '../../../src/inbox/widget/connection.ts';
import { WidgetMessageBody, WidgetSessionBody } from '../../../src/inbox/widget/contract.ts';
import { isOriginAllowed, normalizeOrigin } from '../../../src/inbox/widget/origins.ts';
import {
  hashIp,
  peekWidgetToken,
  signWidgetToken,
  verifyWidgetToken,
} from '../../../src/inbox/widget/token.ts';
import { clientIp } from '../../../src/middleware/client-ip.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const SECRET = 'widget-secret-0123456789-0123456789-abcdef';
const NOW = new Date('2026-11-12T15:00:00.000Z');
const claims = {
  sid: '0b1c2d3e-4f50-4a61-8b72-9c8d7e6f5a40',
  cid: '1c2d3e4f-5061-4b72-9c83-ad9e8f7a6b51',
  tid: '2d3e4f50-6172-4c83-ad94-be0f9a8b7c62',
  exp: Math.floor(NOW.getTime() / 1000) + 3600,
};

describe('session tokens', () => {
  it('round-trips the claims of a genuine token', () => {
    const token = signWidgetToken(SECRET, claims);
    expect(verifyWidgetToken(SECRET, token, NOW)).toEqual({ v: 1, ...claims });
    expect(peekWidgetToken(token)).toEqual({ sid: claims.sid, cid: claims.cid, tid: claims.tid });
  });

  it('refuses tampered, foreign, expired and malformed tokens', () => {
    const token = signWidgetToken(SECRET, claims);
    const [payload, signature] = token.split('.') as [string, string];
    const forged = Buffer.from(
      JSON.stringify({ v: 1, ...claims, tid: '4f506172-8394-4ea5-8f16-d02b1cad9e84' }),
    ).toString('base64url');
    expect(verifyWidgetToken(SECRET, `${forged}.${signature}`, NOW)).toBeNull();
    expect(verifyWidgetToken('another-secret-0123456789-0123456789-xyz', token, NOW)).toBeNull();
    expect(verifyWidgetToken(SECRET, token, new Date(claims.exp * 1000))).toBeNull();
    expect(verifyWidgetToken(SECRET, `${payload}.`, NOW)).toBeNull();
    expect(verifyWidgetToken(SECRET, `${payload}.${signature}.x`, NOW)).toBeNull();
    expect(verifyWidgetToken(SECRET, `${payload}.${signature.slice(0, -2)}`, NOW)).toBeNull();
    expect(verifyWidgetToken(SECRET, 'not a token', NOW)).toBeNull();
    expect(verifyWidgetToken(SECRET, 'a'.repeat(3000), NOW)).toBeNull();
    expect(verifyWidgetToken(SECRET, 42, NOW)).toBeNull();
    expect(verifyWidgetToken(SECRET, null, NOW)).toBeNull();
    expect(peekWidgetToken('not a token')).toBeNull();
    expect(peekWidgetToken(`${Buffer.from('{"v":1}').toString('base64url')}.abc`)).toBeNull();
  });

  it('is domain-separated: an HMAC of the payload without the prefix is no signature', () => {
    const token = signWidgetToken(SECRET, claims);
    const [payload] = token.split('.') as [string, string];
    const bare = createHmac('sha256', SECRET).update(payload).digest('base64url');
    expect(verifyWidgetToken(SECRET, `${payload}.${bare}`, NOW)).toBeNull();
    const other = createHmac('sha256', SECRET)
      .update('erp-inbox-widget-session-v2\n')
      .update(payload)
      .digest('base64url');
    expect(verifyWidgetToken(SECRET, `${payload}.${other}`, NOW)).toBeNull();
  });

  it('refuses claims with extra or missing members even when signed', () => {
    const sign = (body: object) => {
      const payload = Buffer.from(JSON.stringify(body)).toString('base64url');
      const sig = createHmac('sha256', SECRET)
        .update('erp-inbox-widget-session-v1\n')
        .update(payload)
        .digest('base64url');
      return `${payload}.${sig}`;
    };
    expect(verifyWidgetToken(SECRET, sign({ v: 1, ...claims }), NOW)).not.toBeNull();
    expect(verifyWidgetToken(SECRET, sign({ v: 1, ...claims, admin: true }), NOW)).toBeNull();
    expect(verifyWidgetToken(SECRET, sign({ v: 2, ...claims }), NOW)).toBeNull();
    const { tid: _tid, ...noTenant } = claims;
    expect(verifyWidgetToken(SECRET, sign({ v: 1, ...noTenant }), NOW)).toBeNull();
    expect(verifyWidgetToken(SECRET, sign({ v: 1, ...claims, sid: 'nope' }), NOW)).toBeNull();
  });

  it('needs a long secret, and a short one proves nothing', () => {
    expect(() => signWidgetToken('short', claims)).toThrow('at least 32');
    const token = signWidgetToken(SECRET, claims);
    expect(verifyWidgetToken('short', token, NOW)).toBeNull();
    expect(newWidgetSigningSecret().length).toBeGreaterThanOrEqual(32);
    expect(newWidgetSigningSecret()).not.toBe(newWidgetSigningSecret());
    expect(widgetSigningSecret({ signingSecret: SECRET })).toBe(SECRET);
    expect(widgetSigningSecret({ signingSecret: 'short' })).toBeNull();
    expect(widgetSigningSecret(null)).toBeNull();
  });

  it('hashes addresses with the secret, never storing them', () => {
    const hashed = hashIp(SECRET, '203.0.113.7');
    expect(hashed).not.toContain('203');
    expect(hashed).toHaveLength(32);
    expect(hashIp(SECRET, '203.0.113.7')).toBe(hashed);
    expect(hashIp(SECRET, '203.0.113.8')).not.toBe(hashed);
    expect(hashIp('another-secret-0123456789-0123456789-xyz', '203.0.113.7')).not.toBe(hashed);
  });
});

describe('client address', () => {
  // The widget counts the address of the request path's own `clientIp` (`middleware/client-ip.ts`).
  const from = (headers: Record<string, string>) =>
    new Request('https://a.erp.test/api/inbox/widget/session', { headers });

  it('takes the entry TRUSTED_PROXY_HOPS from the right of x-forwarded-for', () => {
    const spoofed = from({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7' });
    expect(clientIp(spoofed, { trustedHops: 1 })).toBe('203.0.113.7');
    const viaCdn = from({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7, 198.51.100.2' });
    expect(clientIp(viaCdn, { trustedHops: 2 })).toBe('203.0.113.7');
    // Fewer entries than hops: the nearest, never one further left.
    expect(clientIp(from({ 'x-forwarded-for': '203.0.113.7' }), { trustedHops: 3 })).toBe(
      '203.0.113.7',
    );
    expect(clientIp(from({ 'x-real-ip': '192.0.2.9' }), { trustedHops: 1 })).toBe('192.0.2.9');
    expect(clientIp(from({}), { trustedHops: 1 })).toBeNull();
  });

  it('reads TRUSTED_PROXY_HOPS, default 1', () => {
    const chain = from({ 'x-forwarded-for': '203.0.113.7, 198.51.100.2' });
    const withHops = (hops: string | undefined) => {
      vi.stubEnv('TRUSTED_PROXY_HOPS', hops);
      try {
        return clientIp(chain);
      } finally {
        vi.unstubAllEnvs();
      }
    };
    expect(withHops(undefined)).toBe('198.51.100.2');
    expect(withHops('2')).toBe('203.0.113.7');
    expect(withHops('0')).toBe('198.51.100.2');
    expect(withHops('two')).toBe('198.51.100.2');
    expect(withHops('99')).toBe('198.51.100.2');
  });
});

describe('allowed origins', () => {
  it.each([
    ['https://Example.com', 'https://example.com'],
    ['https://example.com/', 'https://example.com'],
    ['https://example.com:443', 'https://example.com'],
    ['https://example.com:8443', 'https://example.com:8443'],
    ['https://example.com/page', null],
    ['https://example.com/?q=1', null],
    ['https://user:pw@example.com', null],
    ['ftp://example.com', null],
    ['javascript:alert(1)', null],
    ['null', null],
    ['', null],
    [null, null],
  ])('normalizes %s', (input, expected) => {
    expect(normalizeOrigin(input, { allowHttp: false })).toBe(expected);
  });

  it('takes http:// only where allowed (APP_ENV=test)', () => {
    expect(normalizeOrigin('http://localhost:4173', { allowHttp: false })).toBeNull();
    expect(normalizeOrigin('http://localhost:4173', { allowHttp: true })).toBe(
      'http://localhost:4173',
    );
    expect(
      isOriginAllowed('http://example.com', ['http://example.com'], { allowHttp: false }),
    ).toBe(false);
  });

  it('matches scheme, host and port exactly', () => {
    const allowed = ['https://example.com', 'https://www.example.com/'];
    expect(isOriginAllowed('https://example.com', allowed)).toBe(true);
    expect(isOriginAllowed('https://www.example.com', allowed)).toBe(true);
    expect(isOriginAllowed('http://example.com', allowed)).toBe(false);
    expect(isOriginAllowed('https://shop.example.com', allowed)).toBe(false);
    expect(isOriginAllowed('https://example.com.evil.test', allowed)).toBe(false);
    expect(isOriginAllowed('https://example.com:8443', allowed)).toBe(false);
    expect(isOriginAllowed(null, allowed)).toBe(false);
    expect(isOriginAllowed('https://example.com', [])).toBe(false);
  });
});

describe('public keys and settings', () => {
  it('generates well-formed, distinct keys', () => {
    const keys = new Set(Array.from({ length: 50 }, () => generateWidgetKey()));
    expect(keys.size).toBe(50);
    for (const key of keys) expect(isWidgetKey(key)).toBe(true);
    expect(isWidgetKey('wpk_short')).toBe(false);
    expect(isWidgetKey('wpk_AAAAAAAAAAAAAAAAAAAAAAA!')).toBe(false);
    expect(isWidgetKey(42)).toBe(false);
  });

  it('takes at most 10 exact origins and a greeting', () => {
    const schema = widgetSettingsSchema({ allowHttp: false });
    expect(
      schema.parse({
        allowedOrigins: ['https://Example.com/', 'https://example.com', 'https://shop.test'],
        greeting: '  Hello there  ',
      }),
    ).toEqual({
      allowedOrigins: ['https://example.com', 'https://shop.test'],
      greeting: 'Hello there',
    });
    const eleven = Array.from({ length: 11 }, (_, i) => `https://site${i}.test`);
    expect(schema.safeParse({ allowedOrigins: eleven }).success).toBe(false);
    expect(schema.safeParse({ allowedOrigins: ['http://example.com'] }).success).toBe(false);
    expect(schema.safeParse({ allowedOrigins: ['https://example.com/x'] }).success).toBe(false);
    expect(schema.safeParse({ allowedOrigins: [], extra: 1 }).success).toBe(false);
  });

  it('reads stored settings leniently and falls back to the catalog greeting', () => {
    const read = readWidgetSettings(
      { allowedOrigins: ['https://a.test', 'bad', 7, 'http://b.test'], greeting: ' ' },
      { allowHttp: false },
    );
    expect(read).toEqual({ allowedOrigins: ['https://a.test'] });
    expect(widgetGreeting(read)).toBe(inboxText('widget.greeting'));
    expect(widgetGreeting({ allowedOrigins: [], greeting: 'Hi!' })).toBe('Hi!');
    expect(readWidgetSettings(null)).toEqual({ allowedOrigins: [] });
  });

  it('checks the start form and the message body', () => {
    expect(
      WidgetSessionBody.parse({ key: 'k', name: ' Ann   Lee ', email: ' Ann@Example.COM ' }),
    ).toEqual({ key: 'k', name: 'Ann Lee', email: 'ann@example.com' });
    expect(WidgetSessionBody.safeParse({ key: 'k', email: 'not an address' }).success).toBe(false);
    expect(WidgetSessionBody.safeParse({ key: 'k', phone: 'call me' }).success).toBe(false);
    expect(WidgetSessionBody.safeParse({ key: 'k', tid: 'x' }).success).toBe(false);
    expect(WidgetMessageBody.safeParse({ text: '   ' }).success).toBe(false);
    expect(WidgetMessageBody.safeParse({ text: 'x'.repeat(2001) }).success).toBe(false);
    expect(WidgetMessageBody.safeParse({ text: 'x'.repeat(2000) }).success).toBe(true);
    // Text a jsonb column cannot hold (U+0000, half a surrogate pair) is refused by the shape,
    // never left to fail in the database; a name is one line without control characters.
    expect(WidgetMessageBody.safeParse({ text: 'a\u0000b' }).success).toBe(false);
    expect(WidgetMessageBody.safeParse({ text: 'a\ud800b' }).success).toBe(false);
    expect(WidgetMessageBody.parse({ text: 'line one\nline two 😀' })).toEqual({
      text: 'line one\nline two 😀',
    });
    expect(WidgetSessionBody.safeParse({ key: 'k', name: 'a\u0000b' }).success).toBe(false);
    expect(WidgetSessionBody.safeParse({ key: 'k', name: 'a\udc00b' }).success).toBe(false);
    expect(WidgetSessionBody.safeParse({ key: 'k', name: 'a\u0007b' }).success).toBe(false);
    expect(WidgetSessionBody.parse({ key: 'k', name: 'Ann\nLee' }).name).toBe('Ann Lee');
  });
});

describe('adapter', () => {
  const channel: ChannelContext = {
    channelId: claims.cid,
    tenantId: claims.tid,
    kind: 'widget',
    externalId: 'wpk_AAAAAAAAAAAAAAAAAAAAAAAA',
    credentials: null,
    settings: {},
  };
  const parts: SendParts = {
    message: { kind: 'text', text: 'Hi' },
    conversationId: '5d7f9b1c-3e5a-4c7e-9a1b-2c4e6f8a0b04',
    recipientExternalId: 'v_visitor',
    externalThreadId: null,
    replyToExternalMessageId: null,
    window: { open: true, closesAt: null },
    email: null,
    sentByHuman: false,
  };
  const messageId = '6e8fa0b2-4c6d-4e8f-8a0b-1c2d3e4f5a60';

  it('is registered for kind widget and has no webhook', () => {
    const adapter = channelAdapter('widget');
    expect(adapter.kind).toBe('widget');
    expect(adapter.capabilities.readReceipts).toBe(false);
    expect(adapter.verify).toBeUndefined();
    expect(adapter.parse).toBeUndefined();
  });

  it('delivers by storing and reports the message id as a stable provider id', async () => {
    const adapter = createWidgetAdapter({ now: () => NOW });
    const first = await adapter.send(channel, parts, `inbox.send:${messageId}:0`);
    const again = await adapter.send(channel, parts, `inbox.send:${messageId}:0`);
    expect(first).toEqual({ ok: true, externalMessageId: messageId, sentAt: NOW.toISOString() });
    expect(again).toEqual(first);
    expect(await adapter.send(channel, parts, `inbox.send:${messageId}:2`)).toMatchObject({
      ok: true,
      externalMessageId: `${messageId}:2`,
    });
    expect(widgetProviderId('something else')).toBeNull();
  });

  it('refuses kinds it cannot show, for good', async () => {
    const adapter = createWidgetAdapter({ now: () => NOW });
    const template = await adapter.send(
      channel,
      {
        ...parts,
        message: { kind: 'template', templateName: 'x', languageCode: 'en', variables: [] },
      },
      `inbox.send:${messageId}:0`,
    );
    expect(template).toMatchObject({ ok: false, error: { retryable: false } });
    expect(await adapter.send(channel, parts, 'not-a-send-key')).toMatchObject({ ok: false });
  });
});
