// Address classes (step T08AS01): an address inside and one just outside every special-purpose
// range of both families, the embedded IPv4 address of mapped, NAT64 and 6to4 forms, and
// anything that is not an address.
import { describe, expect, it } from 'vitest';
import {
  type AddressClass,
  addressClass,
  addressFamily,
  canonicalIPv6,
  inSubnets,
  isPublicAddress,
} from '../src/index.ts';

// [range, inside, class inside, just outside, class just outside]
const ipv4: [string, string, AddressClass, string, AddressClass][] = [
  ['0.0.0.0/8', '0.255.255.255', 'unspecified', '1.0.0.0', 'public'],
  ['10.0.0.0/8', '10.255.255.255', 'private', '11.0.0.0', 'public'],
  ['100.64.0.0/10', '100.127.255.255', 'shared', '100.128.0.0', 'public'],
  ['127.0.0.0/8', '127.0.0.1', 'loopback', '128.0.0.0', 'public'],
  ['169.254.0.0/16', '169.254.169.254', 'link_local', '169.255.0.0', 'public'],
  ['172.16.0.0/12', '172.31.255.255', 'private', '172.32.0.0', 'public'],
  ['192.0.0.0/24', '192.0.0.255', 'reserved', '192.0.1.0', 'public'],
  ['192.0.2.0/24', '192.0.2.1', 'documentation', '192.0.3.0', 'public'],
  ['192.88.99.0/24', '192.88.99.1', 'reserved', '192.88.100.0', 'public'],
  ['192.168.0.0/16', '192.168.255.255', 'private', '192.169.0.0', 'public'],
  ['198.18.0.0/15', '198.19.255.255', 'benchmarking', '198.20.0.0', 'public'],
  ['198.51.100.0/24', '198.51.100.7', 'documentation', '198.51.101.0', 'public'],
  ['203.0.113.0/24', '203.0.113.255', 'documentation', '203.0.112.255', 'public'],
  ['224.0.0.0/4', '224.0.0.1', 'multicast', '223.255.255.255', 'public'],
  ['240.0.0.0/4', '240.0.0.0', 'reserved', '239.255.255.255', 'multicast'],
  ['255.255.255.255/32', '255.255.255.255', 'reserved', '255.255.255.254', 'reserved'],
];

const ipv6: [string, string, AddressClass, string, AddressClass][] = [
  ['::/128', '::', 'unspecified', '::2', 'reserved'],
  ['::1/128', '::1', 'loopback', '::2', 'reserved'],
  ['::/96', '::ffff:ffff', 'reserved', '::1:0:0', 'reserved'],
  ['::ffff:0:0/96', '::ffff:8.8.8.8', 'reserved', '::fffe:ffff:ffff', 'reserved'],
  ['64:ff9b::/96', '64:ff9b::808:808', 'reserved', '64:ff9b::1:0:0', 'reserved'],
  ['64:ff9b:1::/48', '64:ff9b:1::1', 'reserved', '64:ff9b:2::', 'reserved'],
  ['100::/64', '100::ffff', 'reserved', '100:0:0:1::', 'reserved'],
  ['2001::/23', '2001:1ff:ffff::1', 'reserved', '2001:200::', 'public'],
  ['2001::/32 (Teredo)', '2001:0:4136:e378::1', 'reserved', '2001:1::', 'reserved'],
  ['2001:2::/48', '2001:2::1', 'benchmarking', '2001:2:1::', 'reserved'],
  ['2001:10::/28', '2001:1f::1', 'reserved', '2001:f:ffff:ffff:ffff:ffff:ffff:ffff', 'reserved'],
  ['2001:20::/28', '2001:2f::1', 'reserved', '2001:30::', 'reserved'],
  ['2001:db8::/32', '2001:db8::1', 'documentation', '2001:db9::1', 'public'],
  ['2002::/16', '2002:808:808::1', 'reserved', '2003::1', 'public'],
  ['3fff::/20', '3fff:fff::1', 'documentation', '3fff:1000::1', 'public'],
  ['5f00::/16', '5f00::1', 'reserved', '5f01::1', 'reserved'],
  ['fc00::/7', 'fdff::1', 'private', 'fe00::1', 'reserved'],
  ['fe80::/10', 'febf::1', 'link_local', 'fec0::1', 'reserved'],
  ['fec0::/10', 'feff::1', 'reserved', 'ff00::1', 'multicast'],
  ['ff00::/8', 'ff02::1', 'multicast', 'feff::2', 'reserved'],
  ['2000::/3 (global unicast)', '2000::1', 'public', '1fff:ffff::1', 'reserved'],
  ['2000::/3 upper end', '3ffe::1', 'public', '4000::1', 'reserved'],
];

describe('addressClass', () => {
  for (const [range, inside, insideClass, outside, outsideClass] of [...ipv4, ...ipv6]) {
    it(`${range}: ${inside} is ${insideClass}, ${outside} is ${outsideClass}`, () => {
      expect(addressClass(inside)).toBe(insideClass);
      expect(isPublicAddress(inside)).toBe(insideClass === 'public');
      expect(addressClass(outside)).toBe(outsideClass);
      expect(isPublicAddress(outside)).toBe(outsideClass === 'public');
    });
  }

  it('treats public addresses as public', () => {
    expect(addressClass('8.8.8.8')).toBe('public');
    expect(isPublicAddress('8.8.8.8')).toBe(true);
    expect(addressClass('2606:4700::1111')).toBe('public');
    expect(isPublicAddress('2606:4700::1111')).toBe(true);
  });

  it('classifies the embedded IPv4 address of mapped, NAT64 and 6to4 forms', () => {
    const forms: [string, AddressClass][] = [
      ['::ffff:127.0.0.1', 'loopback'],
      ['::ffff:7f00:1', 'loopback'],
      ['::FFFF:10.1.2.3', 'private'],
      ['::ffff:169.254.169.254', 'link_local'],
      ['64:ff9b::10.0.0.1', 'private'],
      ['64:ff9b::a9fe:a9fe', 'link_local'],
      ['64:ff9b::127.0.0.1', 'loopback'],
      ['2002:c0a8:0101::1', 'private'],
      ['2002:7f00:1::', 'loopback'],
      ['2002:6440::1', 'shared'],
    ];
    for (const [ip, cls] of forms) {
      expect(addressClass(ip), ip).toBe(cls);
      expect(isPublicAddress(ip), ip).toBe(false);
    }
    // A public embedded address does not make the wrapper public.
    expect(isPublicAddress('::ffff:8.8.8.8')).toBe(false);
    expect(isPublicAddress('64:ff9b::8.8.8.8')).toBe(false);
    expect(isPublicAddress('2002:808:808::')).toBe(false);
  });

  it('strips a zone and still classifies the address', () => {
    expect(addressClass('fe80::1%eth0')).toBe('link_local');
  });

  it('calls anything that is not an address invalid, never public', () => {
    const garbage = [
      '',
      'localhost',
      'example.com',
      '256.0.0.1',
      '1.2.3',
      '010.0.0.1',
      '0x7f.0.0.1',
      '2130706433',
      '[::1]',
      '::1::',
      '1:2:3:4:5:6:7:8:9',
      'gggg::1',
      ' 8.8.8.8',
      '8.8.8.8/32',
    ];
    for (const g of garbage) {
      expect(addressClass(g), g).toBe('invalid');
      expect(isPublicAddress(g), g).toBe(false);
    }
    expect(addressClass(undefined as unknown as string)).toBe('invalid');
  });
});

describe('address primitives', () => {
  it('names the family of an address, and none of anything else', () => {
    expect(addressFamily('203.0.113.5')).toBe('ipv4');
    expect(addressFamily('2001:db8::1')).toBe('ipv6');
    expect(addressFamily('010.0.0.1')).toBeNull();
    expect(addressFamily('localhost')).toBeNull();
  });

  it('shortens and lowers an IPv6 address, and refuses a zone id and anything else', () => {
    expect(canonicalIPv6('2001:0DB8:0000:0000:0000:0000:0000:0001')).toBe('2001:db8::1');
    expect(canonicalIPv6('fe80::1%eth0')).toBeNull();
    expect(canonicalIPv6('203.0.113.5')).toBeNull();
  });

  it('holds an address only in a subnet of its own family', () => {
    expect(inSubnets('203.0.113.5', [['203.0.113.0', 24]])).toBe(true);
    expect(inSubnets('203.0.114.5', [['203.0.113.0', 24]])).toBe(false);
    expect(inSubnets('203.0.113.5', [['::', 0]])).toBe(false);
    expect(inSubnets('2001:db8::1', [['0.0.0.0', 0]])).toBe(false);
    expect(
      inSubnets('2001:db8::1', [
        ['0.0.0.0', 0],
        ['::', 0],
      ]),
    ).toBe(true);
    expect(inSubnets('unknown', [['0.0.0.0', 0]])).toBe(false);
    expect(inSubnets('203.0.113.5', [])).toBe(false);
  });
});
