// Ranges and addresses of the network allow-list (`src/network.ts`, `trustedClientIp`).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trustedClientIp } from '../../src/middleware/client-ip.ts';
import { clientAddress, inRanges, parseAddress, parseCidr } from '../../src/network.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

describe('ranges', () => {
  it.each([
    ['0.0.0.0/0', 'ipv4', 0, '0.0.0.0/0'],
    ['::/0', 'ipv6', 0, '::/0'],
    ['203.0.113.7/32', 'ipv4', 32, '203.0.113.7/32'],
    ['2001:db8::7/128', 'ipv6', 128, '2001:db8::7/128'],
    ['  10.0.0.0/8  ', 'ipv4', 8, '10.0.0.0/8'],
    ['203.0.113.64/26', 'ipv4', 26, '203.0.113.64/26'],
    ['2001:db8:8000::/33', 'ipv6', 33, '2001:db8:8000::/33'],
    ['2001:db8:1:8000::/49', 'ipv6', 49, '2001:db8:1:8000::/49'],
    ['2001:DB8::/32', 'ipv6', 32, '2001:db8::/32'],
    ['2001:0db8:0000:0000:0000:0000:0000:0000/32', 'ipv6', 32, '2001:db8::/32'],
    ['64:ff9b::203.0.113.0/120', 'ipv6', 120, '64:ff9b::cb00:7100/120'],
  ])('reads %j', (text, family, prefix, canonical) => {
    expect(parseCidr(text)).toEqual({ family, prefix, text: canonical });
  });

  it.each([
    ['prefix /33 in IPv4', '10.0.0.0/33'],
    ['prefix /129 in IPv6', '2001:db8::/129'],
    ['a negative prefix', '10.0.0.0/-1'],
    ['a signed prefix', '10.0.0.0/+8'],
    ['a prefix with a leading zero', '10.0.0.0/08'],
    ['a prefix of two zeros', '0.0.0.0/00'],
    ['a hexadecimal prefix', '10.0.0.0/0x8'],
    ['an empty prefix', '10.0.0.0/'],
    ['a missing prefix in IPv4', '10.0.0.1'],
    ['a missing prefix in IPv6', '2001:db8::'],
    ['a second slash', '10.0.0.0/8/8'],
    ['a space before the slash', '10.0.0.0 /8'],
    ['host bits in IPv4', '10.0.0.1/8'],
    ['host bits in IPv6', '2001:db8::1/32'],
    ['host bits at /26', '203.0.113.32/26'],
    ['host bits at /0', '10.0.0.0/0'],
    ['host bits inside a group at /33', '2001:db8:4000::/33'],
    ['host bits inside a group at /49', '2001:db8:1:4000::/49'],
    ['a mapped range in dotted form', '::ffff:203.0.113.0/120'],
    ['a mapped range in hexadecimal form', '::FFFF:cb00:7100/120'],
    ['the whole mapped space', '::ffff:0:0/96'],
    ['a zone id', 'fe80::%eth0/64'],
    ['brackets', '[2001:db8::]/32'],
    ['a port', '10.0.0.0:80/8'],
    ['a leading zero in an octet', '010.0.0.0/8'],
    ['three parts', '10.0.0/8'],
    ['a name', 'localhost/8'],
    ['blank', ''],
    ['spaces', '   '],
    ['65 characters', `${'1'.repeat(62)}/32`],
  ])('refuses %s', (_name, text) => {
    expect(parseCidr(text)).toBe('invalid_cidr');
  });
});

describe('matching', () => {
  it.each([
    // range, the one before, first, last, the one after
    ['198.51.100.0/24', '198.51.99.255', '198.51.100.0', '198.51.100.255', '198.51.101.0'],
    ['203.0.113.64/26', '203.0.113.63', '203.0.113.64', '203.0.113.127', '203.0.113.128'],
    [
      '2001:db8:1::/48',
      '2001:db8:0:ffff:ffff:ffff:ffff:ffff',
      '2001:db8:1::',
      '2001:db8:1:ffff:ffff:ffff:ffff:ffff',
      '2001:db8:2::',
    ],
    [
      '2001:db8:8000::/33',
      '2001:db8:7fff:ffff:ffff:ffff:ffff:ffff',
      '2001:db8:8000::',
      '2001:db8:ffff:ffff:ffff:ffff:ffff:ffff',
      '2001:db9::',
    ],
  ])('holds exactly the addresses of %s', (range, before, first, last, after) => {
    expect([before, first, last, after].map((address) => inRanges(address, [range]))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('holds every IPv4 address and no IPv6 address in 0.0.0.0/0', () => {
    expect(inRanges('203.0.113.5', ['0.0.0.0/0'])).toBe(true);
    expect(inRanges('::ffff:203.0.113.5', ['0.0.0.0/0'])).toBe(true);
    expect(inRanges('2001:db8::1', ['0.0.0.0/0'])).toBe(false);
    expect(inRanges('::1', ['0.0.0.0/0'])).toBe(false);
  });

  it('holds every IPv6 address and no IPv4 address in ::/0', () => {
    expect(inRanges('2001:db8::1', ['::/0'])).toBe(true);
    expect(inRanges('203.0.113.5', ['::/0'])).toBe(false);
    expect(inRanges('::ffff:203.0.113.5', ['::/0'])).toBe(false);
  });

  it('matches any range of a list, of both families', () => {
    const ranges = ['198.51.100.0/24', '2001:db8::/32', '203.0.113.7/32'];
    expect(inRanges('203.0.113.7', ranges)).toBe(true);
    expect(inRanges('2001:db8::5', ranges)).toBe(true);
    expect(inRanges('203.0.113.8', ranges)).toBe(false);
  });

  it.each(['10.0.0.1/8', '10.0.0.0', '::ffff:10.0.0.0/104', 'all', ''])(
    'matches nothing with the unreadable range %j, and still reads the others',
    (range) => {
      expect(inRanges('10.0.0.1', [range])).toBe(false);
      expect(inRanges('10.0.0.1', [range, '10.0.0.0/8'])).toBe(true);
    },
  );

  it.each([null, '', 'unknown', 'fe80::1%eth0'])(
    'matches nothing for the address %j',
    (address) => {
      expect(inRanges(address, ['0.0.0.0/0', '::/0'])).toBe(false);
    },
  );

  it('matches nothing with an empty list', () => {
    expect(inRanges('203.0.113.5', [])).toBe(false);
  });
});

describe('addresses', () => {
  it.each([
    ['203.0.113.5', '203.0.113.5'],
    ['  203.0.113.5  ', '203.0.113.5'],
    ['203.0.113.5:443', '203.0.113.5'],
    ['203.0.113.5:65535', '203.0.113.5'],
    ['2001:DB8:0:0:0:0:0:1', '2001:db8::1'],
    ['[2001:db8::1]', '2001:db8::1'],
    ['[2001:db8::1]:443', '2001:db8::1'],
    ['::ffff:203.0.113.5', '203.0.113.5'],
    ['::ffff:cb00:7105', '203.0.113.5'],
    ['0000:0000:0000:0000:0000:ffff:cb00:7105', '203.0.113.5'],
    ['::FFFF:203.0.113.5', '203.0.113.5'],
    ['[::ffff:203.0.113.5]:443', '203.0.113.5'],
    ['64:ff9b::203.0.113.5', '64:ff9b::cb00:7105'],
    ['2002:cb00:7105::', '2002:cb00:7105::'],
  ])('reads %j as %s', (text, address) => {
    expect(parseAddress(text)).toBe(address);
  });

  it.each([
    ['a zone id', 'fe80::1%eth0'],
    ['a bare zone', '%eth0'],
    ['a zone id in brackets', '[fe80::1%eth0]:443'],
    ['a leading zero', '010.0.0.1'],
    ['three parts', '1.2.3'],
    ['a word', 'unknown'],
    ['brackets around IPv4', '[203.0.113.5]'],
    ['an open bracket', '[2001:db8::1'],
    ['a port of six digits', '203.0.113.5:123456'],
    ['an empty port', '203.0.113.5:'],
    ['a named port', '203.0.113.5:https'],
    ['a port without an address', ':443'],
    ['a range', '203.0.113.0/24'],
    ['two addresses', '203.0.113.5, 198.51.100.9'],
    ['blank', ' '],
  ])('reads %s as none', (_name, text) => {
    expect(parseAddress(text)).toBeNull();
  });

  it('reads an address cut at 64 characters as none', () => {
    const long = '2001:0db8:0000:0000:0000:0000:0000:0001'.repeat(2);
    expect(parseAddress(long.slice(0, 64))).toBeNull();
    for (const value of [long, `203.0.113.5${' '.repeat(60)}x`]) {
      const request = new Request('https://a.erp.test/', { headers: { 'x-forwarded-for': value } });
      expect(trustedClientIp(request, {})).toBeNull();
    }
  });
});

describe('header', () => {
  beforeEach(() => {
    vi.stubEnv('TRUSTED_PROXY_HOPS', '');
    vi.stubEnv('CLIENT_IP_HEADER', '');
  });
  afterEach(() => vi.unstubAllEnvs());

  const request = (headers: Record<string, string> | [string, string][]) =>
    new Request('https://a.erp.test/api/rpc', { headers });
  const inside = '198.51.100.9';
  const outside = '203.0.113.5';

  it('never lets a spoofed first entry decide', () => {
    const spoofed = request({ 'x-forwarded-for': `${inside}, ${outside}` });
    expect(clientAddress(spoofed)).toBe(outside);
    expect(inRanges(clientAddress(spoofed), ['198.51.100.0/24'])).toBe(false);
  });

  it('reads two x-forwarded-for headers as one chain', () => {
    const twice = request([
      ['x-forwarded-for', inside],
      ['x-forwarded-for', outside],
    ]);
    expect(clientAddress(twice)).toBe(outside);
  });

  it('takes the second entry from the right with 2 hops', () => {
    vi.stubEnv('TRUSTED_PROXY_HOPS', '2');
    const chain = request({ 'x-forwarded-for': `6.6.6.6, ${inside}, ${outside}` });
    expect(clientAddress(chain)).toBe(inside);
  });

  it('gives none for a chain shorter than the hops', () => {
    vi.stubEnv('TRUSTED_PROXY_HOPS', '2');
    expect(clientAddress(request({ 'x-forwarded-for': inside }))).toBeNull();
    vi.stubEnv('TRUSTED_PROXY_HOPS', '5');
    expect(clientAddress(request({ 'x-forwarded-for': `${inside}, ${outside}` }))).toBeNull();
  });

  it('gives none for a blank last entry, never the entry before it', () => {
    expect(clientAddress(request({ 'x-forwarded-for': `${inside}, ` }))).toBeNull();
  });

  it('never reads x-real-ip alone', () => {
    expect(clientAddress(request({ 'x-real-ip': inside }))).toBeNull();
  });

  it('takes the edge header alone when one is set', () => {
    vi.stubEnv('CLIENT_IP_HEADER', 'CF-Connecting-IP');
    const both = request({ 'cf-connecting-ip': `${inside}`, 'x-forwarded-for': outside });
    expect(clientAddress(both)).toBe(inside);
  });

  it.each<[string, Record<string, string> | [string, string][]]>([
    ['is absent', { 'x-forwarded-for': inside, 'x-real-ip': inside }],
    ['is blank', { 'cf-connecting-ip': ' ', 'x-forwarded-for': inside }],
    ['has two entries', { 'cf-connecting-ip': `${inside}, ${outside}` }],
    ['ends with a comma', { 'cf-connecting-ip': `${inside},` }],
    [
      'is sent twice',
      [
        ['cf-connecting-ip', inside],
        ['cf-connecting-ip', outside],
      ],
    ],
  ])('gives none when the edge header %s', (_name, headers) => {
    vi.stubEnv('CLIENT_IP_HEADER', 'cf-connecting-ip');
    expect(clientAddress(request(headers))).toBeNull();
  });

  it('ignores a CLIENT_IP_HEADER a client can write through', () => {
    for (const name of ['x-forwarded-for', 'forwarded']) {
      vi.stubEnv('CLIENT_IP_HEADER', name);
      const spoofed = request({ forwarded: inside, 'x-forwarded-for': `${inside}, ${outside}` });
      expect(clientAddress(spoofed)).toBe(outside);
    }
  });

  it('gives none without any address header', () => {
    expect(clientAddress(request({}))).toBeNull();
  });
});
