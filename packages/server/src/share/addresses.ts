// The addresses a share is mailed to (docs/design/part-46.md, step TAS5S04): which list is
// accepted, and what the audit row may say about it. Who a person is, or whether an address is a
// member's, is never looked up here, so an answer tells nothing about anybody.
import { addressHash } from '../email/hash.ts';
import { plausibleAddress } from '../email/sender.ts';

/** The most addresses one share goes to. */
export const SHARE_EMAILS_MAX = 5;

/** One spelling per address: as `addressHash` reads it, so equal here is equal there. */
const same = (address: string): string => address.trim().toLowerCase();

/**
 * The addresses of a share, trimmed, each once (the first spelling stays; case is ignored), or
 * why the list is refused: `{ path: 'emails.<i>', code: 'invalid' }` for each that is no single
 * plain address, else `{ path: 'emails', code: 'required' | 'too_many' }` for none or more than
 * five different ones. An issue names the place in the list, never the address.
 */
export function shareAddresses(
  emails: readonly string[],
): { addresses: string[] } | { issues: { path: string; code: string }[] } {
  const issues: { path: string; code: string }[] = [];
  const bySpelling = new Map<string, string>();
  emails.forEach((email, i) => {
    const address = typeof email === 'string' ? email.trim() : '';
    // Half of a surrogate pair passes for a character there; the row's `jsonb` cannot hold it.
    const plain = plausibleAddress(address) && !/\p{Cs}/u.test(address);
    if (!plain) issues.push({ path: `emails.${i}`, code: 'invalid' });
    else if (!bySpelling.has(same(address))) bySpelling.set(same(address), address);
  });
  if (issues.length > 0) return { issues };
  if (bySpelling.size === 0) return { issues: [{ path: 'emails', code: 'required' }] };
  if (bySpelling.size > SHARE_EMAILS_MAX) return { issues: [{ path: 'emails', code: 'too_many' }] };
  return { addresses: [...bySpelling.values()] };
}

/**
 * What the audit row says of addresses `shareAddresses` accepted: how many, their domains (lower
 * case, sorted, each once) and their fingerprints within the tenant, as the message log keeps
 * them. Never an address or the part before the `@`.
 */
export function addressFacts(
  tenantId: string,
  addresses: readonly string[],
): { addresses: number; domains: string[]; hashes: string[] } {
  const domains = addresses.map((address) => same(address).slice(same(address).indexOf('@') + 1));
  return {
    addresses: addresses.length,
    domains: [...new Set(domains)].sort(),
    hashes: addresses.map((address) => addressHash(tenantId, address)),
  };
}
