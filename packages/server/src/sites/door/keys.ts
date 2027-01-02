// The keys of the door (Q45.1802, Q45.1805): derived per call from `SITES_SIGNING_KEY`, one
// HKDF-SHA256 key per purpose, so no two purposes share key bytes and all processes with the same
// variable agree without a table. Nothing here logs, and nothing returns or names a variable's
// value. The key of the counters alone can also come from `AUTH_SECRET`: the client app counts
// strangers too and has no `SITES_SIGNING_KEY` (D20).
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
  /** Makes the cookie of a website's visitor (../consent/visitors.ts). */
  visitor(): Buffer;
}

/** The variable without the blanks around it, or null when it is missing or too short to sign with. */
function signingKey(env: NodeJS.ProcessEnv): string | null {
  const secret = (env.SITES_SIGNING_KEY ?? '').trim();
  return secret.length < MIN_KEY_CHARACTERS ? null : secret;
}

const derived = (secret: string, purpose: string): Buffer =>
  Buffer.from(hkdfSync('sha256', secret, SALT, `v1|${purpose}`, KEY_BYTES));

/** The door's keys, or null when the variable is missing, blank or too short: the door is closed. */
export function doorKeys(env: NodeJS.ProcessEnv = process.env): DoorKeys | null {
  const secret = signingKey(env);
  if (secret === null) return null;
  const derive = (purpose: string): Buffer => derived(secret, purpose);
  return {
    ticket: derive('ticket'),
    digest: derive('digest'),
    proof: derive('proof').toString('hex'),
    proofKey: derive('proof-key').toString('hex'),
    address: (at) => derive(`address|${new Date(at).toISOString().slice(0, 10)}`),
    visitor: () => derive('visitor'),
  };
}

/** The environments that have a fixed secret for the sign-in, as `authSecret()` of ../../auth. */
const LOCAL_ENVS: readonly string[] = ['development', 'test'];

/**
 * Hashes the names of counters: from `SITES_SIGNING_KEY` where it is, else from the app's
 * `AUTH_SECRET` (in a local environment its fixed, public one). Throws when there is neither.
 */
export function counterKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  const app = (env.APP_ENV ?? '').trim().toLowerCase();
  const secret =
    signingKey(env) ??
    (env.AUTH_SECRET?.trim() ||
      (LOCAL_ENVS.includes(app) ? `local-only-auth-secret-for-${app}-0123456789abcdef` : null));
  if (secret === null) {
    throw new Error(
      `countDoor needs SITES_SIGNING_KEY (at least ${MIN_KEY_CHARACTERS} characters) or AUTH_SECRET, and has neither`,
    );
  }
  return derived(secret, 'counter');
}

/** HMAC-SHA256 over the parts as JSON, so no two lists of parts give the same input. */
export function mac(key: Buffer, parts: readonly unknown[]): Buffer {
  return createHmac('sha256', key).update(JSON.stringify(parts)).digest();
}
