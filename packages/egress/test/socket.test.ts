// The gate for sockets (step TINBS04, design part 36 D6): `resolveSocketTarget` and the socket
// resolver of `@erp/egress/testing`. Every refusal comes before any lookup or connection where it
// can: IP literals in every spelling, private names, the platform's own hosts, the block list,
// a port outside the policy; after the one lookup, a name with one private address among public
// ones. The cases of the source's `core.test.ts` ("mail server addresses") are kept.
import { createServer } from 'node:net';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkSocketHost,
  EgressError,
  resolveSocketTarget,
  type SocketPolicy,
  socketResolverFromEnv,
  validateSocketPolicy,
} from '../src/index.ts';
import { createTestSocketResolver } from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const IMAP: SocketPolicy = { ports: [993] };
const SMTP: SocketPolicy = { ports: [465, 587] };
const settings = {
  blocked: ['evil.example.com', '*.blocked.example.org'],
  selfDomains: ['erp.test'],
};

async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
    return 'none';
  } catch (error) {
    if (error instanceof EgressError) return error.code;
    throw error;
  }
}

/** A resolver that records every lookup it is asked for. */
function counted(answers: Record<string, string[]>) {
  const asked: string[] = [];
  const resolve: Record<string, (host: string) => string[]> = {};
  for (const [host, list] of Object.entries(answers)) {
    resolve[host] = (h) => {
      asked.push(h);
      return list;
    };
  }
  return { asked, resolve };
}

const saved = { ...process.env };
afterEach(() => {
  for (const name of ['EGRESS_BLOCKED_HOSTS', 'APP_DOMAIN', 'TENANT_DOMAIN']) {
    vi.stubEnv(name, saved[name]);
  }
});

describe('checkSocketHost', () => {
  it('allows a public host name on a port of the policy and returns its normal form', () => {
    expect(checkSocketHost('Mail.Acme-Roofing.com.', 993, IMAP, settings)).toEqual({
      ok: true,
      host: 'mail.acme-roofing.com',
    });
    expect(checkSocketHost('  smtp.example.net ', 587, SMTP, settings)).toEqual({
      ok: true,
      host: 'smtp.example.net',
    });
    expect(checkSocketHost('mail.bücher.de', 993, IMAP, settings)).toEqual({
      ok: true,
      host: 'mail.xn--bcher-kva.de',
    });
  });

  it('refuses an IP literal in every spelling', () => {
    for (const host of [
      '127.0.0.1',
      '127.0.0.1.',
      '8.8.8.8',
      '169.254.169.254',
      '2130706433',
      '0x7f000001',
      '0x7f.0.0.1',
      '0177.0.0.1',
      '017700000001',
      '127.1',
      '127.0.1',
      '127%2E0%2E0%2E1',
      '１２７.０.０.１',
      '1.2.3.256',
      'mail.0x10',
      '::1',
      '[::1]',
      '[::1]:993',
      '::ffff:127.0.0.1',
      '[::ffff:7f00:1]',
      '::ffff:a9fe:a9fe',
      'fe80::1%eth0',
      'fe80::1%25eth0',
      '2606:4700:4700::1111',
      '64:ff9b::a00:1',
    ]) {
      expect(checkSocketHost(host, 993, IMAP, settings), host).toEqual({
        ok: false,
        code: 'ip_literal',
      });
    }
  });

  it('refuses names that exist only on private networks', () => {
    for (const host of [
      'localhost',
      'LOCALHOST.',
      'mail.localhost',
      'mail.internal',
      'intranet',
      'db',
      'nas.local',
      'router.home.arpa',
      'mail.corp',
      'printer.lan',
      'box.localdomain',
    ]) {
      expect(checkSocketHost(host, 993, IMAP, settings), host).toEqual({
        ok: false,
        code: 'host_blocked',
      });
    }
  });

  it('refuses the block list and the platform own hosts', () => {
    expect(checkSocketHost('evil.example.com', 993, IMAP, settings)).toEqual({
      ok: false,
      code: 'host_blocked',
    });
    expect(checkSocketHost('a.blocked.example.org', 993, IMAP, settings)).toEqual({
      ok: false,
      code: 'host_blocked',
    });
    for (const host of ['erp.test', 'mail.erp.test', 'ACME.ERP.TEST.']) {
      expect(checkSocketHost(host, 993, IMAP, settings), host).toEqual({
        ok: false,
        code: 'self_host',
      });
    }
  });

  it('refuses a port outside the policy', () => {
    for (const port of [22, 25, 143, 443, 5432, 0, 993.5, Number.NaN]) {
      expect(checkSocketHost('mail.acme-roofing.com', port, IMAP, settings), String(port)).toEqual({
        ok: false,
        code: 'port',
      });
    }
    expect(checkSocketHost('mail.acme-roofing.com', 993, SMTP, settings)).toEqual({
      ok: false,
      code: 'port',
    });
  });

  it('refuses what is no host name: URL parts, white space, user info, ports', () => {
    for (const host of [
      '',
      '   ',
      'mail.example.com/x',
      'mail.example.com?x',
      'mail.example.com#x',
      'user@mail.example.com',
      'mail.example.com:993',
      'mail.exa\nmple.com',
      'mail.exa\tmple.com',
      'mail\\example.com',
      'mail_.-bad..com',
      'a'.repeat(64).concat('.com'),
    ]) {
      expect(checkSocketHost(host, 993, IMAP, settings), JSON.stringify(host)).toEqual({
        ok: false,
        code: 'host_not_allowed',
      });
    }
    expect(checkSocketHost(42 as unknown as string, 993, IMAP, settings)).toEqual({
      ok: false,
      code: 'host_not_allowed',
    });
  });

  it('applies the hosts of a policy when it names them', () => {
    const named: SocketPolicy = { hosts: ['*.mailhost.example'], ports: [993] };
    expect(checkSocketHost('imap.mailhost.example', 993, named, settings)).toEqual({
      ok: true,
      host: 'imap.mailhost.example',
    });
    expect(checkSocketHost('mail.acme-roofing.com', 993, named, settings)).toEqual({
      ok: false,
      code: 'host_not_allowed',
    });
  });
});

describe('validateSocketPolicy', () => {
  it('names every problem of a policy', () => {
    expect(() => validateSocketPolicy({ ports: [] })).toThrow(/at least one port/);
    expect(() => validateSocketPolicy({ ports: [0, 70_000] })).toThrow(
      /bad port 0.*bad port 70000/,
    );
    expect(() => validateSocketPolicy({ hosts: ['bad host'], ports: [993] })).toThrow(/bad host/);
    expect(() => validateSocketPolicy({ hosts: [], ports: [993] })).toThrow(/at least one host/);
    expect(() => validateSocketPolicy({} as SocketPolicy)).toThrow(/at least one port/);
    expect(() => validateSocketPolicy({ ports: [993] })).not.toThrow();
  });
});

describe('the socket resolver', () => {
  const answers = {
    'mail.acme-roofing.com': ['203.0.114.10', '2606:4700:4700::1111'],
    'evil.example': ['93.184.216.34', '10.0.0.1'],
    'meta.example': ['169.254.169.254'],
    'mapped.example': ['::ffff:10.0.0.1'],
    'loop.example': ['127.0.0.1'],
    'v6.example': ['fd00::1'],
    'empty.example': [],
  };

  it('resolves once and returns the first address with the host and port', async () => {
    const { asked, resolve } = counted(answers);
    const target = await createTestSocketResolver({ resolve })('MAIL.acme-roofing.com.', 993, IMAP);
    expect(target).toEqual({ host: 'mail.acme-roofing.com', address: '203.0.114.10', port: 993 });
    expect(asked).toEqual(['mail.acme-roofing.com']);
  });

  it('refuses before any lookup: IP literals, private names, own hosts, blocked hosts, ports', async () => {
    const { asked, resolve } = counted(answers);
    const resolver = createTestSocketResolver({
      resolve,
      blocked: ['evil.example'],
      selfDomains: ['erp.test'],
    });
    const cases: [string, number, string][] = [
      ['127.0.0.1', 993, 'ip_literal'],
      ['[::1]', 993, 'ip_literal'],
      ['0x7f.1', 993, 'ip_literal'],
      ['169.254.169.254', 993, 'ip_literal'],
      ['localhost', 993, 'host_blocked'],
      ['mail.internal', 993, 'host_blocked'],
      ['intranet', 993, 'host_blocked'],
      ['evil.example', 993, 'host_blocked'],
      ['mail.erp.test', 993, 'self_host'],
      ['mail.acme-roofing.com', 22, 'port'],
      ['mail.acme-roofing.com', 143, 'port'],
    ];
    for (const [host, port, code] of cases) {
      expect(await codeOf(resolver(host, port, IMAP)), host).toBe(code);
    }
    expect(asked).toEqual([]);
  });

  it('refuses a name when any of its addresses is not public', async () => {
    const resolver = createTestSocketResolver({ resolve: answers });
    for (const host of [
      'evil.example',
      'meta.example',
      'mapped.example',
      'loop.example',
      'v6.example',
    ]) {
      expect(await codeOf(resolver(host, 993, IMAP)), host).toBe('address_not_public');
    }
  });

  it('refuses a name that does not resolve or answers no address', async () => {
    const resolver = createTestSocketResolver({
      resolve: { ...answers, 'odd.example': ['not-an-address'] },
    });
    expect(await codeOf(resolver('missing.example', 993, IMAP))).toBe('dns_failed');
    expect(await codeOf(resolver('empty.example', 993, IMAP))).toBe('dns_failed');
    expect(await codeOf(resolver('odd.example', 993, IMAP))).toBe('dns_failed');
  });

  it('lets an allowed loopback address through for tests only, and maps the port only', async () => {
    const resolver = createTestSocketResolver({
      resolve: answers,
      allowAddresses: ['127.0.0.1'],
      ports: { 993: 40_993 },
    });
    expect(await resolver('loop.example', 993, IMAP)).toEqual({
      host: 'loop.example',
      address: '127.0.0.1',
      port: 40_993,
    });
    // The port map never lets a port outside the policy through.
    expect(await codeOf(resolver('loop.example', 40_993, IMAP))).toBe('port');
    expect(() =>
      createTestSocketResolver({ resolve: answers, allowAddresses: ['10.0.0.1'] }),
    ).toThrow(/loopback addresses only/);
  });

  it('throws a TypeError for an invalid policy, before any lookup', async () => {
    const { asked, resolve } = counted(answers);
    const resolver = createTestSocketResolver({ resolve });
    await expect(resolver('mail.acme-roofing.com', 993, { ports: [] })).rejects.toThrow(TypeError);
    expect(asked).toEqual([]);
  });
});

describe('resolveSocketTarget from the environment', () => {
  it('refuses the platform own domains and EGRESS_BLOCKED_HOSTS', async () => {
    vi.stubEnv('APP_DOMAIN', 'app.erp.example:8443');
    vi.stubEnv('TENANT_DOMAIN', 'tenants.erp.example');
    vi.stubEnv('EGRESS_BLOCKED_HOSTS', 'metadata.cloud.example, *.corp.example');
    expect(await codeOf(resolveSocketTarget('imap.app.erp.example', 993, IMAP))).toBe('self_host');
    expect(await codeOf(resolveSocketTarget('acme.tenants.erp.example', 993, IMAP))).toBe(
      'self_host',
    );
    expect(await codeOf(resolveSocketTarget('metadata.cloud.example', 993, IMAP))).toBe(
      'host_blocked',
    );
    expect(await codeOf(resolveSocketTarget('mail.corp.example', 993, IMAP))).toBe('host_blocked');
    expect(await codeOf(resolveSocketTarget('127.0.0.1', 993, IMAP))).toBe('ip_literal');
    expect(await codeOf(resolveSocketTarget('localhost', 993, IMAP))).toBe('host_blocked');
  });

  it('refuses an invalid EGRESS_BLOCKED_HOSTS', async () => {
    expect(() => socketResolverFromEnv({ EGRESS_BLOCKED_HOSTS: 'bad host' })).toThrow(
      /EGRESS_BLOCKED_HOSTS/,
    );
    vi.stubEnv('EGRESS_BLOCKED_HOSTS', 'bad host');
    await expect(resolveSocketTarget('mail.acme-roofing.com', 993, IMAP)).rejects.toThrow(
      /EGRESS_BLOCKED_HOSTS/,
    );
  });

  it('never opens a connection itself', async () => {
    // A listener on loopback: whatever the name resolves to, no socket reaches it.
    let connections = 0;
    const server = createServer(() => {
      connections++;
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    try {
      const resolver = createTestSocketResolver({
        resolve: { 'mail.acme-roofing.com': ['127.0.0.1'] },
        allowAddresses: ['127.0.0.1'],
      });
      await resolver('mail.acme-roofing.com', 993, IMAP);
      expect(await codeOf(resolver('localhost', 993, IMAP))).toBe('host_blocked');
      expect(connections).toBe(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
