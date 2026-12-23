// The keys of the door (Q45.1802, Q45.1805): derived per call from `SITES_SIGNING_KEY`, one
// HKDF-SHA256 key per purpose, so no two purposes share key bytes and all processes with the same
// variable agree without a table. Nothing here logs or throws, and nothing returns the variable.
import { createHmac, hkdfSync } from 'node:crypto';

/** The fewest characters of `SITES_SIGNING_KEY`, blanks around it not counted. */
const MIN_KEY_CHARACTERS = 32;
const SALT = 'erp-sites-door';
const KEY_BYTES = 32;

export interface DoorKeys {
  /** Signs tickets. */
  readonly ticket: Buffer;
  /** Hashes the words sent with a ticket. */
  readonly digest: Buffer;
  /** Signs the sums, and the key each has as its solution; texts, as altcha takes them. */
  readonly proof: string;
  readonly proofKey: string;
  /** Hashes the addresses of the UTC day `at` (milliseconds) lies in. */
  address(at: number): Buffer;
}

/** The door's keys, or null when the variable is missing, blank or too short: the door is closed. */
export function doorKeys(env: NodeJS.ProcessEnv = process.env): DoorKeys | null {
  const secret = (env.SITES_SIGNING_KEY ?? '').trim();
  if (secret.length < MIN_KEY_CHARACTERS) return null;
  const derive = (purpose: string): Buffer =>
    Buffer.from(hkdfSync('sha256', secret, SALT, `v1|${purpose}`, KEY_BYTES));
  return {
    ticket: derive('ticket'),
    digest: derive('digest'),
    proof: derive('proof').toString('hex'),
    proofKey: derive('proof-key').toString('hex'),
    address: (at) => derive(`address|${new Date(at).toISOString().slice(0, 10)}`),
  };
}

/** HMAC-SHA256 over the parts as JSON, so no two lists of parts give the same input. */
export function mac(key: Buffer, parts: readonly unknown[]): Buffer {
  return createHmac('sha256', key).update(JSON.stringify(parts)).digest();
}
