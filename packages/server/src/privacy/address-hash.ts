// The keyed hash of an e-mail address that was erased (docs/design/part-50.md 4, "The register of
// erasers"; autobuild/SPEC.md Q50.124): `tenant.preparation_erasures` keeps it in place of the address,
// so that the address is known again when a restore brings it back, and nobody can read it there.
//
// The key belongs to one tenant and is derived as `../connectors/secret-box.ts` derives its own, from a
// master key of TENANT_SECRETS_KEYS with HKDF-SHA256, but for another `info`: no box is sealed with it.
// The first master key hashes, every key of the ring finds its hashes again by the `kid` in front. No
// key and no address ever reaches a thrown message or a log line.
import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { parseKeyRing, type RingKey } from '@erp/db';

const SALT = 'erp-tenant-secrets-v1';
const INFO = 'erased-address';
const KEY_BYTES = 32;

/**
 * The master keys, read at each call; none when the variable is missing. None too when it is
 * malformed, which the secret box reports (`secretsKeysProblem`): an erasure must not fail for it.
 */
function masterKeys(): RingKey[] {
  try {
    const raw = process.env.TENANT_SECRETS_KEYS ?? '';
    return parseKeyRing('TENANT_SECRETS_KEYS', raw, (message) => new Error(message));
  } catch {
    return [];
  }
}

/** `<kid>:<hex>` of the address, trimmed and in small letters, under one master key. */
function hashUnder({ kid, key }: RingKey, tenantId: string, address: string): string {
  const own = Buffer.from(hkdfSync('sha256', key, SALT, `${INFO}:${tenantId}`, KEY_BYTES));
  const hash = createHmac('sha256', own).update(address.trim().toLowerCase(), 'utf8').digest('hex');
  return `${kid}:${hash}`;
}

/** The hash to keep for an address of this tenant, or null without a key to make it with. */
export function eraseHash(tenantId: string, address: string): { key: string } | null {
  const [first] = masterKeys();
  if (!first) return null;
  // A caller's mistake, as in the secret box: one key for every caller that passes no tenant, and one
  // hash for everything that has no address.
  if (tenantId === '' || address.trim() === '') {
    throw new TypeError('eraseHash needs a tenant id and an address');
  }
  return { key: hashUnder(first, tenantId, address) };
}

/**
 * Whether `stored`, a hash kept for this tenant, is that of the address; `key_gone` when the key it
 * was made with is no longer in the ring, so that nobody can tell.
 */
export function matchesHash(
  tenantId: string,
  address: string,
  stored: string,
): boolean | 'key_gone' {
  const [kid] = stored.split(':', 1);
  const master = masterKeys().find((key) => key.kid === kid);
  if (!master) return 'key_gone';
  const own = Buffer.from(hashUnder(master, tenantId, address));
  const kept = Buffer.from(stored);
  return own.length === kept.length && timingSafeEqual(own, kept);
}
