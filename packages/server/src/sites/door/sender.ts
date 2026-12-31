// What the counters of the door know a sender by: the address the proxy wrote, and for IPv6 also
// the networks around it, because one line or one rented server holds a /56 or a /48.
import { addressKey } from '../../middleware/route-limiter.ts';

export interface Sender {
  /** An IPv4 address, an IPv6 network of /64, or `none` for a request without an address. */
  address: string;
  /** The /56 and the /48 of an IPv6 sender. */
  networks: { line: string; block: string } | null;
}

/** An address with a port behind it, as some proxies write it: IPv6 then stands in brackets. */
const WITH_PORT = /^(\d{1,3}(?:\.\d{1,3}){3}|\[[^\]]*\]):\d{1,5}$/;
/** An IPv6 network as `addressKey` writes it. */
const NETWORK = /^([0-9a-f]{1,4}(?::[0-9a-f]{1,4}){2}):([0-9a-f]{1,4})::\/64$/;

export function senderOf(ip: string | null): Sender {
  if (ip === null) return { address: 'none', networks: null };
  const address = addressKey(WITH_PORT.exec(ip)?.[1] ?? ip);
  const [, block, last] = NETWORK.exec(address) ?? [];
  if (block === undefined || last === undefined) return { address, networks: null };
  const line = (Number.parseInt(last, 16) & 0xff00).toString(16);
  return { address, networks: { line: `${block}:${line}::/56`, block: `${block}::/48` } };
}
