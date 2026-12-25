// Which address a request comes from and whether it lies in a list of ranges (the network
// allow-list, Q12.68). Pure. An address that cannot be read counts as none, and none is in no
// range. Reading and matching are those of `node:net`, through `@erp/egress`, the one package
// that may import it (check `egress-only`).
import { addressFamily, canonicalIPv6, inSubnets, ipv6Groups } from '@erp/egress';
import { clientIp, trustedClientIp } from './middleware/client-ip.ts';

/** A range as it is stored and shown: `text` is the canonical `<address>/<prefix>`. */
export interface ParsedRange {
  readonly family: 'ipv4' | 'ipv6';
  readonly prefix: number;
  readonly text: string;
}

/** The longest text of a range that is read. */
const MAX_RANGE_LENGTH = 64;

/** A prefix length: `0`, or digits without a leading zero. */
const PREFIX = /^(0|[1-9]\d{0,2})$/;

/** `[address]` or `[address]:port`. */
const BRACKETED = /^\[(.*)\](?::\d{1,5})?$/;

/** `address:port` with no other colon, so never a bare IPv6 address. */
const WITH_PORT = /^([^:]*):\d{1,5}$/;

/** The IPv4 address inside an IPv4-mapped address (`::ffff:a.b.c.d` in any spelling), or null. */
function mappedIPv4(address: string): string | null {
  const groups = ipv6Groups(address);
  if (groups[5] !== 0xffff || groups.slice(0, 5).some((group) => group !== 0)) return null;
  const [high = 0, low = 0] = groups.slice(6);
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.');
}

/** An IPv6 address as a client's: an IPv4-mapped one is its IPv4 address. */
function clientIPv6(text: string): string | null {
  const address = canonicalIPv6(text);
  return address === null ? null : (mappedIPv4(address) ?? address);
}

/**
 * The canonical address in `text` (`v4`, `v6`, `v4:port`, `[v6]` or `[v6]:port`, trimmed), or
 * null. A zone id is link-local, never a client; NAT64 and 6to4 addresses stay IPv6.
 */
export function parseAddress(text: string | null): string | null {
  if (text === null) return null;
  const trimmed = text.trim();
  const bracketed = BRACKETED.exec(trimmed);
  if (bracketed) return clientIPv6(bracketed[1] ?? '');
  const host = WITH_PORT.exec(trimmed)?.[1] ?? trimmed;
  if (addressFamily(host) === 'ipv4') return host;
  // What had a port and is no IPv4 address has no colon left, so it is refused here too.
  return clientIPv6(host);
}

/** The address of the request for an access decision (`trustedClientIp`), or null. */
export function clientAddress(request: Pick<Request, 'headers'>): string | null {
  return parseAddress(trustedClientIp(request));
}

/**
 * The address of the request the sign-in limits of both instances count by, or null when none can
 * be used: such a request is counted too, together with every other one without an address
 * (`./auth/rate-limit.ts`). It is the address an access decision takes, else what `clientIp` finds
 * in `x-forwarded-for` alone: a missing edge header, a chain shorter than the hops and a blank entry
 * (no proxy we know writes one) are read past, because a limit works best with some address. `clientIp` is not asked
 * about the whole request, because it falls back to `x-real-ip` and takes the first entry of a list
 * in the edge header, and a client can write both.
 */
export function countedAddress(request: Pick<Request, 'headers'>): string | null {
  const trusted = clientAddress(request);
  const chain = request.headers.get('x-forwarded-for');
  if (trusted !== null || chain === null) return trusted;
  const nearest = clientIp({ headers: new Headers({ 'x-forwarded-for': chain }) } as Request);
  // An IPv6 zone (`%eth0`) names an interface of the proxy, not another client.
  return parseAddress(nearest?.replace(/%[^\]]*/, '') ?? null);
}

/** True when a bit after the first `prefix` bits of the address is set. */
function hasHostBits(address: string, family: ParsedRange['family'], prefix: number): boolean {
  // An IPv4 address is read as the last 32 bits, so its prefix starts at bit 96.
  const groups = ipv6Groups(family === 'ipv4' ? `::${address}` : address);
  const fixed = family === 'ipv4' ? 96 + prefix : prefix;
  return groups.some((group, index) => {
    const fixedHere = Math.max(0, Math.min(16, fixed - 16 * index));
    return (group & (0xffff >>> fixedHere)) !== 0;
  });
}

/**
 * A range `<address>/<prefix>` with every host bit zero. A bare address, brackets, a port, a zone
 * id and an IPv4-mapped range (write it as IPv4) are `invalid_cidr`. `0.0.0.0/0` and `::/0` are
 * ranges; neither holds the other family.
 */
export function parseCidr(text: string): ParsedRange | 'invalid_cidr' {
  const trimmed = text.trim();
  if (trimmed.length > MAX_RANGE_LENGTH) return 'invalid_cidr';
  const [host = '', length, ...more] = trimmed.split('/');
  if (length === undefined || more.length > 0 || !PREFIX.test(length)) return 'invalid_cidr';
  const family = addressFamily(host) === 'ipv4' ? 'ipv4' : 'ipv6';
  const address = family === 'ipv4' ? host : canonicalIPv6(host);
  if (address === null || (family === 'ipv6' && mappedIPv4(address) !== null)) {
    return 'invalid_cidr';
  }
  const prefix = Number(length);
  if (prefix > (family === 'ipv4' ? 32 : 128) || hasHostBits(address, family, prefix)) {
    return 'invalid_cidr';
  }
  return { family, prefix, text: `${address}/${prefix}` };
}

/** True when the address can be read and lies in one of the ranges that can be read. */
export function inRanges(address: string | null, ranges: readonly string[]): boolean {
  const client = parseAddress(address);
  if (client === null) return false;
  const subnets = ranges.flatMap((range) => {
    const parsed = parseCidr(range);
    if (parsed === 'invalid_cidr') return [];
    return [[parsed.text.slice(0, parsed.text.indexOf('/')), parsed.prefix] as const];
  });
  return inSubnets(client, subnets);
}
