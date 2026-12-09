// The fingerprint of an address within one tenant (design part 9, 2.32): the hex SHA-256 of
// `<tenant id>:<lower-cased, trimmed address>`. Suppressions are kept by it, so they still work
// after the address itself was erased, and the tenant id in the input keeps one tenant's
// fingerprints from matching another's.
import { createHash } from 'node:crypto';

/** The hex SHA-256 of `<tenantId>:<address, trimmed and lower-cased>`. */
export function addressHash(tenantId: string, address: string): string {
  return createHash('sha256')
    .update(`${tenantId}:${address.trim().toLowerCase()}`, 'utf8')
    .digest('hex');
}
