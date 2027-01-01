// The SHA-256 of a text and the constant-time compare of two hashes, shared by the secrets the
// server checks itself: the portal's emailed codes and the credentials of `/api/v1`.
import { createHash, timingSafeEqual } from 'node:crypto';

/** The lower-case hex SHA-256 of a text (its UTF-8 bytes). */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Whether two hex hashes are equal, in time that does not depend on where they differ. */
export function sameHash(stored: string, computed: string): boolean {
  const a = Buffer.from(stored, 'utf8');
  const b = Buffer.from(computed, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
