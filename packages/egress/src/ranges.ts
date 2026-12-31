// Address classes of the gate (docs/design/part-08.md section 2.6). An address is public only
// when it is a valid IPv4 address outside every special-purpose range, or a valid IPv6 address
// inside 2000::/3 and outside every special-purpose sub-range. For IPv4-mapped, NAT64 and 6to4
// addresses the embedded IPv4 address is classified too, and a non-public embedded class wins.
// Checked against the IANA IPv4 and IPv6 special-purpose address registries (step T08AS01).
import { BlockList, isIPv4, isIPv6, SocketAddress } from 'node:net';

export type AddressClass =
  | 'public'
  | 'loopback'
  | 'private'
  | 'shared'
  | 'link_local'
  | 'multicast'
  | 'documentation'
  | 'reserved'
  | 'unspecified'
  | 'benchmarking'
  | 'invalid';

type Family = 'ipv4' | 'ipv6';
type Range = readonly [
  prefix: string,
  bits: number,
  cls: Exclude<AddressClass, 'public' | 'invalid'>,
];

// First match wins, so a range nested inside another comes before it.
const IPV4: readonly Range[] = [
  ['0.0.0.0', 8, 'unspecified'], // "this network"
  ['10.0.0.0', 8, 'private'],
  ['100.64.0.0', 10, 'shared'],
  ['127.0.0.0', 8, 'loopback'],
  ['169.254.0.0', 16, 'link_local'], // holds the cloud metadata address 169.254.169.254
  ['172.16.0.0', 12, 'private'],
  ['192.0.0.0', 24, 'reserved'], // IETF protocol assignments
  ['192.0.2.0', 24, 'documentation'],
  ['192.88.99.0', 24, 'reserved'], // deprecated 6to4 relay anycast
  ['192.168.0.0', 16, 'private'],
  ['198.18.0.0', 15, 'benchmarking'],
  ['198.51.100.0', 24, 'documentation'],
  ['203.0.113.0', 24, 'documentation'],
  ['224.0.0.0', 4, 'multicast'],
  ['255.255.255.255', 32, 'reserved'], // limited broadcast
  ['240.0.0.0', 4, 'reserved'],
];

const IPV6: readonly Range[] = [
  ['::', 128, 'unspecified'],
  ['::1', 128, 'loopback'],
  ['::', 96, 'reserved'], // deprecated IPv4-compatible
  ['::ffff:0:0', 96, 'reserved'], // IPv4-mapped (embedded address classified too)
  ['64:ff9b::', 96, 'reserved'], // NAT64 well-known prefix (embedded address classified too)
  ['64:ff9b:1::', 48, 'reserved'], // local-use IPv4/IPv6 translation
  ['100::', 64, 'reserved'], // discard-only
  ['2001:2::', 48, 'benchmarking'],
  ['2001:10::', 28, 'reserved'], // deprecated ORCHID
  ['2001:20::', 28, 'reserved'], // ORCHIDv2
  ['2001::', 23, 'reserved'], // IETF protocol assignments, Teredo 2001::/32 included
  ['2001:db8::', 32, 'documentation'],
  ['2002::', 16, 'reserved'], // 6to4 (embedded address classified too)
  ['3fff::', 20, 'documentation'],
  ['5f00::', 16, 'reserved'], // segment routing SIDs
  ['fc00::', 7, 'private'], // unique local
  ['fe80::', 10, 'link_local'],
  ['fec0::', 10, 'reserved'], // deprecated site-local
  ['ff00::', 8, 'multicast'],
];

function compile(ranges: readonly Range[], family: Family) {
  return ranges.map(([prefix, bits, cls]) => {
    const list = new BlockList();
    list.addSubnet(prefix, bits, family);
    return { list, cls };
  });
}

const ipv4Rules = compile(IPV4, 'ipv4');
const ipv6Rules = compile(IPV6, 'ipv6');
const globalUnicast = new BlockList();
globalUnicast.addSubnet('2000::', 3, 'ipv6');

/** The eight 16-bit groups of a valid IPv6 address (zone already removed). */
export function ipv6Groups(ip: string): number[] {
  let text = ip;
  const lastColon = text.lastIndexOf(':');
  const last = text.slice(lastColon + 1);
  if (last.includes('.')) {
    const [a = 0, b = 0, c = 0, d = 0] = last.split('.').map(Number);
    const hex = (n: number) => n.toString(16);
    text = `${text.slice(0, lastColon + 1)}${hex((a << 8) | b)}:${hex((c << 8) | d)}`;
  }
  const parse = (part: string) => (part === '' ? [] : part.split(':').map((g) => parseInt(g, 16)));
  const [head = '', rest] = text.split('::');
  if (rest === undefined) return parse(head);
  const h = parse(head);
  const r = parse(rest);
  return [...h, ...new Array<number>(8 - h.length - r.length).fill(0), ...r];
}

/** `ipv4`, `ipv6` (a zone id included), or null for a text that is no address. */
export function addressFamily(ip: string): Family | null {
  if (isIPv4(ip)) return 'ipv4';
  return isIPv6(ip) ? 'ipv6' : null;
}

/** The canonical text of an IPv6 address (lower case, shortened), or null; none with a zone id. */
export function canonicalIPv6(ip: string): string | null {
  // `node:net` accepts a zone id and `SocketAddress` drops it, so `%` is refused here.
  if (ip.includes('%') || !isIPv6(ip)) return null;
  return new SocketAddress({ address: ip, family: 'ipv6' }).address;
}

/**
 * True when the address lies in one of the subnets of its own family (`BlockList` of `node:net`).
 * A subnet of the other family never holds it: a `BlockList` alone reads IPv4 as mapped, so
 * `::/0` would hold every IPv4 address. Each subnet is a valid address and prefix.
 */
export function inSubnets(
  ip: string,
  subnets: readonly (readonly [address: string, prefix: number])[],
): boolean {
  const family = addressFamily(ip);
  if (family === null) return false;
  const list = new BlockList();
  for (const [address, prefix] of subnets) {
    if (addressFamily(address) === family) list.addSubnet(address, prefix, family);
  }
  return list.check(ip, family);
}

const dotted = (hi: number, lo: number) => `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;

/** The IPv4 address inside an IPv4-mapped, NAT64 or 6to4 address, if any. */
function embeddedIPv4(ip: string): string | undefined {
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = ipv6Groups(ip);
  // ::ffff:a.b.c.d
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return dotted(g6, g7);
  }
  // 64:ff9b::a.b.c.d
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return dotted(g6, g7);
  }
  // 2002:aabb:ccdd::/48
  if (g0 === 0x2002) return dotted(g1, g2);
  return undefined;
}

function classOf(ip: string, family: Family): AddressClass {
  const rules = family === 'ipv4' ? ipv4Rules : ipv6Rules;
  for (const { list, cls } of rules) if (list.check(ip, family)) return cls;
  if (family === 'ipv6' && !globalUnicast.check(ip, 'ipv6')) return 'reserved';
  return 'public';
}

/** The class of an address; anything that is not a valid IPv4 or IPv6 address is `invalid`. */
export function addressClass(ip: string): AddressClass {
  if (typeof ip !== 'string') return 'invalid';
  if (isIPv4(ip)) return classOf(ip, 'ipv4');
  if (!isIPv6(ip)) return 'invalid';
  const bare = ip.split('%')[0] ?? '';
  if (!isIPv6(bare)) return 'invalid';
  const outer = classOf(bare, 'ipv6');
  const inner = embeddedIPv4(bare);
  if (inner !== undefined) {
    const innerClass = classOf(inner, 'ipv4');
    if (innerClass !== 'public') return innerClass;
  }
  return outer;
}

/** True only for a valid address outside every special-purpose range. */
export function isPublicAddress(ip: string): boolean {
  return addressClass(ip) === 'public';
}
