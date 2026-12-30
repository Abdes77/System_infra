// Client addresses for tests that meet the limits per address. The counts are kept in the database
// for ten minutes and every test file shares them, so two files must never use the same address: one
// would find the other's count. 198.18.0.0/16 is split by its third number, one part per user.
// (198.19.0.0/16 belongs to `../network/support.ts`.)
import { randomInt } from 'node:crypto';

/** Which quarter of 198.18.0.0/16 (64 of its third numbers) belongs to whom. */
const PARTS = {
  /** security/F-03-rate-limit.test.ts */
  'F-03': 0,
  /** Any number written out in a test (198.18.77.77), one address each. */
  fixed: 64,
  /** security/C-1-client-address.test.ts */
  'C-1': 128,
  /** Every other file: a few addresses each, none used up to a limit. */
  others: 192,
} as const;

/**
 * Gives fresh addresses of one part, never one twice: counted up from a random place, so that a run
 * soon after another does not meet its counts either.
 */
export function clientAddresses(part: Exclude<keyof typeof PARTS, 'fixed'>): () => string {
  const size = 64 * 254;
  let next = randomInt(size);
  return () => {
    const place = next++ % size;
    return `198.18.${PARTS[part] + Math.floor(place / 254)}.${(place % 254) + 1}`;
  };
}
