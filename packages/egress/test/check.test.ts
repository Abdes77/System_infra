// The URL check without network (step T08AS01): every refusal code of checkUrl, the IPv4
// spellings the URL parser turns into dotted form, host normalization and the two pattern forms.
import { describe, expect, it } from 'vitest';
import {
  type CheckSettings,
  checkUrl,
  EgressError,
  type EgressPolicy,
  hostMatches,
  normalizeHost,
  validatePolicy,
} from '../src/index.ts';

const policy: EgressPolicy = { hosts: ['api.example.com', '*.example.org'] };
const settings: CheckSettings = {
  blocked: ['evil.example.com', '*.blocked.example.org'],
  selfDomains: ['app.erp.test', 'tenants.erp.test'],
};
const check = (url: string, p: EgressPolicy = policy, s: CheckSettings = settings) =>
  checkUrl(url, p, s);
const open: EgressPolicy = { hosts: ['*.example.com', 'api.example.com', 'example.com'] };

describe('checkUrl', () => {
  it('allows a host of the policy and returns its normal form', () => {
    expect(check('https://api.example.com/v1/items?q=1')).toEqual({
      ok: true,
      host: 'api.example.com',
    });
    expect(check('https://API.Example.COM./v1')).toEqual({ ok: true, host: 'api.example.com' });
    expect(check('https://a.b.example.org/')).toEqual({ ok: true, host: 'a.b.example.org' });
    expect(check('https://api.example.com:443/')).toEqual({ ok: true, host: 'api.example.com' });
  });

  it('refuses a URL that does not parse as host_not_allowed', () => {
    expect(check('not a url')).toEqual({ ok: false, code: 'host_not_allowed' });
    expect(check('https://')).toEqual({ ok: false, code: 'host_not_allowed' });
  });

  it('refuses any scheme but https: scheme', () => {
    for (const url of [
      'http://api.example.com/',
      'ftp://api.example.com/',
      'file:///etc/passwd',
      'ws://api.example.com/',
      'wss://api.example.com/',
      'gopher://api.example.com/',
      'data:text/plain,hi',
    ]) {
      expect(check(url), url).toEqual({ ok: false, code: 'scheme' });
    }
  });

  it('refuses a user name or password: credentials_in_url', () => {
    expect(check('https://user@api.example.com/')).toEqual({
      ok: false,
      code: 'credentials_in_url',
    });
    expect(check('https://:secret@api.example.com/')).toEqual({
      ok: false,
      code: 'credentials_in_url',
    });
    expect(check('https://user:pw@api.example.com/')).toEqual({
      ok: false,
      code: 'credentials_in_url',
    });
  });

  it('refuses an IP literal in every spelling: ip_literal', () => {
    const allowAll: EgressPolicy = { hosts: ['*.com'], ports: [443, 8443] };
    for (const url of [
      'https://127.0.0.1/',
      'https://2130706433/',
      'https://0177.0.0.1/',
      'https://0x7f.0.0.1/',
      'https://0x7f000001/',
      'https://127.1/',
      'https://127.0.0.1./',
      'https://[::1]/',
      'https://[::ffff:127.0.0.1]/',
      'https://[fe80::1]:8443/',
      'https://8.8.8.8/',
      'https://169.254.169.254/latest/meta-data',
    ]) {
      expect(check(url, allowAll), url).toEqual({ ok: false, code: 'ip_literal' });
    }
  });

  it('refuses a port outside the policy: port', () => {
    expect(check('https://api.example.com:8443/')).toEqual({ ok: false, code: 'port' });
    expect(check('https://api.example.com:80/')).toEqual({ ok: false, code: 'port' });
    const p8443: EgressPolicy = { hosts: ['api.example.com'], ports: [8443] };
    expect(check('https://api.example.com:8443/', p8443)).toEqual({
      ok: true,
      host: 'api.example.com',
    });
    expect(check('https://api.example.com/', p8443)).toEqual({ ok: false, code: 'port' });
  });

  it('refuses a host on the block list, whatever its case or trailing dot: host_blocked', () => {
    expect(check('https://evil.example.com/', open)).toEqual({ ok: false, code: 'host_blocked' });
    expect(check('https://EVIL.Example.com./', open)).toEqual({ ok: false, code: 'host_blocked' });
    expect(check('https://x.y.blocked.example.org/', { hosts: ['*.example.org'] })).toEqual({
      ok: false,
      code: 'host_blocked',
    });
    const upper: CheckSettings = { blocked: ['EVIL.EXAMPLE.COM.'], selfDomains: [] };
    expect(check('https://evil.example.com/', open, upper)).toEqual({
      ok: false,
      code: 'host_blocked',
    });
    // The apex of a wildcard block entry is not blocked by it.
    expect(check('https://blocked.example.org/', { hosts: ['*.example.org'] })).toEqual({
      ok: true,
      host: 'blocked.example.org',
    });
  });

  it('refuses the platform itself and hosts under it: self_host', () => {
    const self: EgressPolicy = { hosts: ['*.erp.test', 'app.erp.test'] };
    expect(check('https://app.erp.test/api/health', self)).toEqual({
      ok: false,
      code: 'self_host',
    });
    expect(check('https://acme.tenants.erp.test/hooks/in', self)).toEqual({
      ok: false,
      code: 'self_host',
    });
    expect(check('https://APP.erp.test./', self)).toEqual({ ok: false, code: 'self_host' });
    // A host that only ends in the same letters is not under the domain.
    expect(check('https://myapp.erp.test/', self)).toEqual({ ok: true, host: 'myapp.erp.test' });
  });

  it('refuses a host no pattern allows: host_not_allowed', () => {
    expect(check('https://other.example.com/')).toEqual({ ok: false, code: 'host_not_allowed' });
    expect(check('https://example.org/')).toEqual({ ok: false, code: 'host_not_allowed' });
    expect(check('https://api.example.com.evil.net/')).toEqual({
      ok: false,
      code: 'host_not_allowed',
    });
    // A wildcard never matches its apex.
    expect(check('https://example.org/', { hosts: ['*.example.org'] })).toEqual({
      ok: false,
      code: 'host_not_allowed',
    });
  });

  it('checks in the order of design 4.1', () => {
    // scheme before credentials, credentials before IP literal, IP literal before port,
    // port before the block list, block list before self domains, self domains before policy.
    expect(check('http://u@127.0.0.1:1/')).toEqual({ ok: false, code: 'scheme' });
    expect(check('https://u@127.0.0.1:1/')).toEqual({ ok: false, code: 'credentials_in_url' });
    expect(check('https://127.0.0.1:1/')).toEqual({ ok: false, code: 'ip_literal' });
    expect(check('https://evil.example.com:1/')).toEqual({ ok: false, code: 'port' });
    const both: CheckSettings = { blocked: ['app.erp.test'], selfDomains: ['erp.test'] };
    expect(check('https://app.erp.test/', policy, both)).toEqual({
      ok: false,
      code: 'host_blocked',
    });
    expect(check('https://x.erp.test/', policy, both)).toEqual({ ok: false, code: 'self_host' });
  });

  it('compares international names in punycode', () => {
    const p: EgressPolicy = { hosts: ['bücher.example'] };
    expect(check('https://xn--bcher-kva.example/', p)).toEqual({
      ok: true,
      host: 'xn--bcher-kva.example',
    });
    expect(check('https://BÜCHER.example/', p)).toEqual({
      ok: true,
      host: 'xn--bcher-kva.example',
    });
  });
});

describe('hostMatches and normalizeHost', () => {
  it('normalizes case, punycode and one trailing dot', () => {
    expect(normalizeHost('API.Example.COM.')).toBe('api.example.com');
    expect(normalizeHost('Bücher.Example')).toBe('xn--bcher-kva.example');
  });

  it('matches exact patterns exactly', () => {
    expect(hostMatches('api.example.com', 'api.example.com')).toBe(true);
    expect(hostMatches('API.example.com.', 'api.EXAMPLE.com')).toBe(true);
    expect(hostMatches('x.api.example.com', 'api.example.com')).toBe(false);
    expect(hostMatches('example.com', 'api.example.com')).toBe(false);
  });

  it('matches *.example.com one label or more below, never the apex', () => {
    expect(hostMatches('a.example.com', '*.example.com')).toBe(true);
    expect(hostMatches('a.b.example.com', '*.example.com')).toBe(true);
    expect(hostMatches('example.com', '*.example.com')).toBe(false);
    expect(hostMatches('badexample.com', '*.example.com')).toBe(false);
    expect(hostMatches('example.com.evil.net', '*.example.com')).toBe(false);
  });

  it('never matches malformed hosts or patterns', () => {
    expect(hostMatches('', '*.example.com')).toBe(false);
    expect(hostMatches('.example.com', '*.example.com')).toBe(false);
    expect(hostMatches('a..example.com', '*.example.com')).toBe(false);
    expect(hostMatches('anything.com', '*')).toBe(false);
    expect(hostMatches('a.example.com', 'a.*.com')).toBe(false);
    expect(hostMatches('a.example.com', '')).toBe(false);
  });
});

describe('validatePolicy', () => {
  it('accepts a policy within the limits', () => {
    expect(() =>
      validatePolicy({
        hosts: ['api.example.com', '*.example.org'],
        ports: [443, 8443],
        maxRedirects: 5,
        timeoutMs: 15_000,
        maxResponseBytes: 1_048_576,
      }),
    ).not.toThrow();
    expect(() => validatePolicy({ hosts: ['api.example.com'] })).not.toThrow();
  });

  it('refuses more than 5 redirects and more than 15 000 ms', () => {
    expect(() => validatePolicy({ hosts: ['a.example.com'], maxRedirects: 6 })).toThrow(
      /maxRedirects/,
    );
    expect(() => validatePolicy({ hosts: ['a.example.com'], maxRedirects: -1 })).toThrow(
      /maxRedirects/,
    );
    expect(() => validatePolicy({ hosts: ['a.example.com'], timeoutMs: 15_001 })).toThrow(
      /timeoutMs/,
    );
    expect(() => validatePolicy({ hosts: ['a.example.com'], timeoutMs: 0 })).toThrow(/timeoutMs/);
  });

  it('refuses bad hosts, ports and response limits', () => {
    expect(() => validatePolicy({ hosts: [] })).toThrow(/hosts/);
    expect(() => validatePolicy({ hosts: ['*'] })).toThrow(/bad host/);
    expect(() => validatePolicy({ hosts: ['a..b'] })).toThrow(/bad host/);
    expect(() => validatePolicy({ hosts: ['a.example.com'], ports: [0] })).toThrow(/bad port/);
    expect(() => validatePolicy({ hosts: ['a.example.com'], ports: [70_000] })).toThrow(/bad port/);
    expect(() => validatePolicy({ hosts: ['a.example.com'], maxResponseBytes: 0 })).toThrow(
      /maxResponseBytes/,
    );
  });
});

describe('EgressError', () => {
  it('carries its code and the call record', () => {
    const call = { method: 'GET' as const, host: 'api.example.com', path: '/v1' };
    const e = new EgressError('timeout', call);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBe('timeout');
    expect(e.call).toEqual(call);
    expect(new EgressError('scheme').call).toBeUndefined();
  });
});
