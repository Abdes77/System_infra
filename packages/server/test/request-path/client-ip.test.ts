// The client address behind proxies (`middleware/client-ip.ts`). The first two cases are ported
// from the owner's repository (`apps/web/src/server/widget/edge.test.ts`, see THIRD_PARTY.md).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clientIp } from '../../src/middleware/client-ip.ts';

afterEach(() => vi.unstubAllEnvs());

const at = (headers: Record<string, string>, options?: Parameters<typeof clientIp>[1]) =>
  clientIp(new Request('https://a.erp.test/api/inbox/widget/session', { headers }), options);

describe("the client's address behind proxies", () => {
  it('takes the entry the trusted proxies added, never one the client chose', () => {
    const chain = { 'x-forwarded-for': '6.6.6.6, 198.51.100.9, 203.0.113.5' };
    // Vercel alone: the last entry is the client as Vercel saw it.
    expect(at(chain, { trustedHops: 1 })).toBe('203.0.113.5');
    // A CDN in front of Vercel: the CDN's address is last, the client one to its left.
    expect(at(chain, { trustedHops: 2 })).toBe('198.51.100.9');
    // Fewer entries than hops: the nearest one, never further left than the chain goes.
    expect(at({ 'x-forwarded-for': '198.51.100.9' }, { trustedHops: 3 })).toBe('198.51.100.9');
  });

  it("prefers the edge's own client header when one is configured", () => {
    const headers = { 'cf-connecting-ip': '192.0.2.44', 'x-forwarded-for': '6.6.6.6, 10.0.0.1' };
    expect(at(headers, { header: 'cf-connecting-ip', trustedHops: 1 })).toBe('192.0.2.44');
    // Not configured: a header any client can send is ignored.
    expect(at(headers, { trustedHops: 1 })).toBe('10.0.0.1');
  });

  it('falls back to x-real-ip when no forwarding chain or edge header is there', () => {
    expect(at({ 'x-real-ip': ' 192.0.2.7 ' }, { trustedHops: 1 })).toBe('192.0.2.7');
    expect(at({ 'x-forwarded-for': ' , ', 'x-real-ip': '192.0.2.7' }, { trustedHops: 1 })).toBe(
      '192.0.2.7',
    );
    // A configured edge header that is absent does not hide the chain.
    expect(at({ 'x-forwarded-for': '203.0.113.5' }, { header: 'cf-connecting-ip' })).toBe(
      '203.0.113.5',
    );
  });

  it('cuts an address at 64 characters', () => {
    expect(at({ 'x-forwarded-for': 'x'.repeat(200) }, { trustedHops: 1 })).toBe('x'.repeat(64));
    expect(at({ 'x-real-ip': 'y'.repeat(65) }, { trustedHops: 1 })?.length).toBe(64);
  });

  it('is null without any address header', () => {
    expect(at({}, { trustedHops: 1 })).toBeNull();
    expect(at({ 'x-forwarded-for': '' }, { header: 'cf-connecting-ip' })).toBeNull();
  });

  it('reads TRUSTED_PROXY_HOPS and CLIENT_IP_HEADER from the environment on every call', () => {
    const headers = { 'cf-connecting-ip': '192.0.2.44', 'x-forwarded-for': '6.6.6.6, 10.0.0.1' };
    vi.stubEnv('TRUSTED_PROXY_HOPS', '');
    vi.stubEnv('CLIENT_IP_HEADER', '');
    expect(at(headers)).toBe('10.0.0.1');
    vi.stubEnv('TRUSTED_PROXY_HOPS', '2');
    expect(at(headers)).toBe('6.6.6.6');
    vi.stubEnv('TRUSTED_PROXY_HOPS', 'not a number');
    expect(at(headers)).toBe('10.0.0.1');
    // Not a whole number (docs/DECISIONS.md, TOBXS02): the default 1, never a hop further left.
    for (const bad of ['2.5', '2abc', '0', '-2']) {
      vi.stubEnv('TRUSTED_PROXY_HOPS', bad);
      expect(at(headers)).toBe('10.0.0.1');
    }
    vi.stubEnv('CLIENT_IP_HEADER', 'cf-connecting-ip');
    expect(at(headers)).toBe('192.0.2.44');
  });
});
