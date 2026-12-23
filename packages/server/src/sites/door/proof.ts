// The sum a browser solves above the threshold (Q45.1801): made, signed and checked by altcha-lib.
// The door keeps no memory of challenges: a challenge names the ticket it was made for inside its
// signature, and a ticket belongs to one site and is stored once, so a proof is worth one sending.
// The sum costs a program a fraction of a second too; what holds a program that solves is the
// limit of the lane (./counters.ts).
import { type Challenge, createChallenge, randomInt, verifySolution } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/pbkdf2';
import { z } from 'zod';
import type { DoorKeys } from './keys.ts';

/** What the browser gets with `proof_needed`, and sends back with its solution. */
export type ProofChallenge = Challenge;

const ALGORITHM = 'PBKDF2/SHA-256';
const COST = 5_000;
/** The browser tries counters from 0, so this many derivations: a fifth of a second or so. */
const COUNTER = { min: 100, max: 300 };
const VALID_SECONDS = 600;
const MAX_PROOF_CHARACTERS = 4096;

/** A new challenge for the ticket `ticketId`, made at `at`. */
export function newChallenge(
  keys: DoorKeys,
  ticketId: string,
  at: number,
): Promise<ProofChallenge> {
  return createChallenge({
    algorithm: ALGORITHM,
    cost: COST,
    counter: randomInt(COUNTER.max, COUNTER.min),
    deriveKey,
    data: { t: ticketId },
    expiresAt: Math.floor(at / 1000) + VALID_SECONDS,
    hmacSignatureSecret: keys.proof,
    hmacKeySignatureSecret: keys.proofKey,
  });
}

const hex = (characters: number) => z.string().regex(new RegExp(`^[0-9a-f]{${characters}}$`));
/** Exactly what `newChallenge` makes and `solveChallenge` adds; altcha throws for some others. */
const proofShape = z.strictObject({
  challenge: z.strictObject({
    parameters: z.strictObject({
      algorithm: z.literal(ALGORITHM),
      cost: z.literal(COST),
      data: z.strictObject({ t: z.string() }),
      expiresAt: z.int(),
      keyLength: z.literal(32),
      keyPrefix: hex(32),
      keySignature: hex(64),
      nonce: hex(32),
      salt: hex(32),
    }),
    signature: hex(64),
  }),
  solution: z.strictObject({
    counter: z.int().min(0),
    derivedKey: hex(64),
    time: z.number().optional(),
  }),
});

/** The proof in the field `_proof`, base64 of JSON, or null for anything else. */
function parseProof(text: string): z.infer<typeof proofShape> | null {
  if (text.length > MAX_PROOF_CHARACTERS) return null;
  const bytes = Buffer.from(text, 'base64');
  // `Buffer.from` skips what is not base64 without a word.
  if (bytes.toString('base64') !== text) return null;
  let value: unknown;
  try {
    value = JSON.parse(bytes.toString('utf8'));
  } catch {
    return null;
  }
  return proofShape.safeParse(value).data ?? null;
}

/** Whether `text` proves the sum of the ticket `ticketId`. Never throws for what a sender wrote. */
export async function provesTicket(
  keys: DoorKeys,
  ticketId: string,
  text: string | undefined,
  at: number,
): Promise<boolean> {
  const proof = text === undefined ? null : parseProof(text);
  if (proof === null) return false;
  const { data, expiresAt } = proof.challenge.parameters;
  // altcha reads the time from `Date` only; the door has a clock of its own.
  if (data.t !== ticketId || expiresAt * 1000 < at) return false;
  const { verified } = await verifySolution({
    ...proof,
    deriveKey,
    hmacSignatureSecret: keys.proof,
    hmacKeySignatureSecret: keys.proofKey,
  });
  return verified;
}
