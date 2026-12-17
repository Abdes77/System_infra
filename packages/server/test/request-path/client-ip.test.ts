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
    // Above 5 (the source's bound, docs/DECISIONS.md, TOBX closing repair): the default 1 too.
    for (const bad of ['2.5', '2abc', '0', '-2', '6', '10', '99999999999999999999']) {
      vi.stubEnv('TRUSTED_PROXY_HOPS', bad);
      expect(at(headers)).toBe('10.0.0.1');
    }
    vi.stubEnv('CLIENT_IP_HEADER', 'cf-connecting-ip');
    expect(at(headers)).toBe('192.0.2.44');
  });

  it('TRUSTED_PROXY_HOPS above 5 never counts an entry the client chose', () => {
    const headers = { 'x-forwarded-for': 'spoof, 6.6.6.6, 10.0.0.1' };
    for (const bad of ['6', '10', '99999999999999999999', ' 7 ', '05']) {
      vi.stubEnv('TRUSTED_PROXY_HOPS', bad);
      expect(at(headers)).toBe('10.0.0.1');
    }
    vi.stubEnv('TRUSTED_PROXY_HOPS', ' 2 ');
    expect(at(headers)).toBe('6.6.6.6');
    // Given as an option, a count outside 1 to 5 is the default as well.
    for (const trustedHops of [6, 10, 1e20, 2.5, 0, -1, Number.NaN]) {
      expect(at(headers, { trustedHops })).toBe('10.0.0.1');
    }
  });

  it('more hops than entries takes the nearest entry, never the leftmost one the client wrote', () => {
    const headers = { 'x-forwarded-for': 'spoof, 6.6.6.6, 10.0.0.1' };
    expect(at(headers, { trustedHops: 3 })).toBe('spoof');
    expect(at(headers, { trustedHops: 4 })).toBe('10.0.0.1');
    expect(at(headers, { trustedHops: 5 })).toBe('10.0.0.1');
    vi.stubEnv('TRUSTED_PROXY_HOPS', '5');
    expect(at(headers)).toBe('10.0.0.1');
    expect(at({ 'x-forwarded-for': '6.6.6.6, 10.0.0.1' })).toBe('10.0.0.1');
  });

  it('ignores a CLIENT_IP_HEADER that is not a header name, or is x-forwarded-for', () => {
    const headers = {
      'cf-connecting-ip': '192.0.2.44',
      'x-forwarded-for': 'spoof, 10.0.0.1',
    };
    for (const bad of [
      'cf connecting ip',
      'x-forwarded-for',
      'X-Forwarded-For',
      'a',
      'é-ip',
      'x'.repeat(65),
    ]) {
      vi.stubEnv('CLIENT_IP_HEADER', bad);
      // No throw from Headers.get; the x-forwarded-for rule decides.
      expect(() => at(headers)).not.toThrow();
      expect(at(headers)).toBe('10.0.0.1');
      expect(at(headers, { header: bad })).toBe('10.0.0.1');
    }
    // A valid name in any case is read in lower case.
    vi.stubEnv('CLIENT_IP_HEADER', ' CF-Connecting-IP ');
    expect(at(headers)).toBe('192.0.2.44');
  });

  it('ignores CLIENT_IP_HEADER forwarded, whose first entry the client writes as well', () => {
    // RFC 7239: each proxy appends `for=...`; a client sends a fresh first entry per request.
    const at1 = (spoof: string) =>
      at({
        forwarded: `for=${spoof}, for=198.51.100.9`,
        'x-forwarded-for': `${spoof}, 10.0.0.1`,
      });
    for (const name of ['forwarded', 'Forwarded', ' FORWARDED ']) {
      vi.stubEnv('CLIENT_IP_HEADER', name);
      expect(at1('203.0.113.1')).toBe('10.0.0.1');
      expect(at1('203.0.113.2')).toBe('10.0.0.1');
      expect(
        at({ forwarded: 'for=203.0.113.3', 'x-forwarded-for': '10.0.0.1' }, { header: name }),
      ).toBe('10.0.0.1');
    }
    // A name that only contains the word is still a header of its own.
    vi.stubEnv('CLIENT_IP_HEADER', 'x-forwarded-client');
    expect(at({ 'x-forwarded-client': '192.0.2.8', 'x-forwarded-for': '10.0.0.1' })).toBe(
      '192.0.2.8',
    );
  });
});
