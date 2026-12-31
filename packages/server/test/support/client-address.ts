// Client addresses for tests that meet the limits per address. The counts are kept in the database
// for ten minutes and every test file shares them, so two files must never use the same address: one
// would find the other's count. Each part has 16 second numbers of 100.64.0.0/10; the first eight stay
// free, for portal/signin-lockout.test.ts takes its own from 100.64.0.0/16.
// (198.18.0.0/15 is where a test writes an address by hand, and `../network/support.ts` its ranges.)
import { randomInt } from 'node:crypto';

/** The first of the 16 second numbers of 100.64.0.0/10 that belong to a part. */
const PARTS = {
  /** security/F-03-rate-limit.test.ts */
  'F-03': 72,
  /** security/C-1-client-address.test.ts */
  'C-1': 88,
  /** Every other file: a few addresses each, none used up to a limit. */
  others: 104,
} as const;

/** The addresses of one part: about a million. */
const SIZE = 16 * 256 * 254;

/**
 * Gives addresses of one part, never one twice in a run: counted up from a random place. Two runs of
 * the same file on one database within ten minutes meet only if they start within a few hundred
 * addresses of each other, which is a matter of some hundredths of a per cent.
 */
export function clientAddresses(part: keyof typeof PARTS): () => string {
  let next = randomInt(SIZE);
  return () => {
    const place = next++ % SIZE;
    const net = Math.floor(place / 254);
    return `100.${PARTS[part] + Math.floor(net / 256)}.${net % 256}.${(place % 254) + 1}`;
  };
}
