// Whose address it is: hosts compared as hosts, the way a browser reads them, and never as the end of a
// text. Capital letters, Punycode, full-width dots, signs of no width and user info before an `@` are
// all read by `URL`.
import { hiddenSigns } from './signs.ts';

const SCHEME = /^https?:\/\//i;
/** No host is longer than 253 signs; a much longer one is not read at all. */
const READABLE = /^https?:\/\/[^/?#\\]{1,1000}(?:[/?#\\]|$)/i;
/** `https://`, a host without user info, and none of the signs an address may not hold. */
const HTTPS = /^https:\/\/[^\s\\/?#@<>"`{}|^]+(?:[/?#][^\s\\<>"`{}|^]*)?$/i;

function read(address: string): URL | null {
  if (!READABLE.test(address)) return null;
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

const hostIn = (url: URL): string => url.hostname.replace(/\.$/, '');

/** `address` with a scheme: a doubtful one is read as `https://`. */
export const withScheme = (address: string): string =>
  SCHEME.test(address) ? address : `https://${address}`;

/** The host of an http(s) address in small letters and Punycode, or null when it has none. */
export function hostOf(address: string): string | null {
  const url = read(address);
  return url === null ? null : hostIn(url);
}

/**
 * Whether a browser reads `whole`, which begins with `address`, as an address below another host:
 * `https://ours.example-.evil.test`, `https://ours.example%2eevil.test`. A host with any other sign in it,
 * as a comma that only follows the address, is none that can be reached.
 */
export function leadsOn(whole: string, address: string): boolean {
  const host = hostOf(whole);
  const own = hostOf(address);
  if (host === null || own === null || !/^[a-z0-9_.-]+$/.test(host)) return false;
  return host.split('.').length > own.split('.').length;
}

/** Whether `value` is an absolute https address and nothing else. */
export function isHttps(value: string): boolean {
  return HTTPS.test(value) && hiddenSigns(value).length === 0 && hostOf(value) !== null;
}

/** Whether `value` as a whole reads as one http(s) address, right or not. */
export const isAddress = (value: string): boolean =>
  SCHEME.test(value) && !/[\s<>"]/.test(value) && hostOf(value) !== null;

/** What two spellings of one address have in common, the scheme apart; null: no address to compare. */
function keyOf(address: string): string | null {
  const url = read(withScheme(address));
  if (url === null || url.username !== '' || url.password !== '') return null;
  const host = hostIn(url);
  if (!host.includes('.')) return null;
  return `${host}:${url.port}${url.pathname}${url.search}${url.hash}`;
}

/** Answers whether an address is on one of `hosts` or below it, or is one of `allowed`. */
export function knownAddresses(
  hosts: readonly string[],
  allowed: readonly string[],
): (address: string) => boolean {
  const ours = hosts.map((host) => hostOf(withScheme(host.trim()))).filter((host) => host !== null);
  const single = new Set(allowed.map((one) => keyOf(one.trim())).filter((key) => key !== null));
  return (address) => {
    const host = hostOf(withScheme(address));
    if (host === null) return false;
    if (ours.some((one) => host === one || host.endsWith(`.${one}`))) return true;
    const key = single.size === 0 ? null : keyOf(address);
    return key !== null && single.has(key);
  };
}
