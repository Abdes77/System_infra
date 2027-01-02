// KWS9 (./kws9.mjs), part (d): short sums. An endpoint that asks for a sum above a low threshold makes
// a run solve thousands of them, minutes in which nothing of (d) is measured: how long a sum takes is
// not its question. And two sendings "at once" drift apart while each searches its own solution.
//
// The measurement holds the signing key. It puts in place of the door's challenge one for the same
// ticket, with the door's own parameters and end, whose solution comes early. The sender searches it
// as any other, and the real door checks the proof as any other.
import { createRequire } from 'node:module';
import { doorKeys } from '../../../packages/server/src/sites/door/keys.ts';
import type { ProofChallenge } from '../../../packages/server/src/sites/door/proof.ts';

// altcha-lib is a dependency of @erp/server and not of the repository's root.
const from = createRequire(new URL('../../../packages/server/package.json', import.meta.url));
const { createChallenge } = from('altcha-lib') as {
  createChallenge(options: Record<string, unknown>): Promise<ProofChallenge>;
};
const { deriveKey } = from('altcha-lib/algorithms/pbkdf2') as { deriveKey: unknown };

/** The sender tries 0, 1 and 2 before it. */
const COUNTER = 3;

/** `response` itself, or for `proof_needed` the same answer with a short sum. */
export async function withShortSum(
  response: Response,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  if (response.headers.get('x-door') !== 'proof_needed') return response;
  const keys = doorKeys(env);
  if (keys === null) throw new Error('the door is closed');
  const answer = (await response.json()) as { challenge: ProofChallenge };
  const { algorithm, cost, data, expiresAt } = answer.challenge.parameters;
  const challenge = await createChallenge({
    ...{ algorithm, cost, data, expiresAt, deriveKey, counter: COUNTER },
    hmacSignatureSecret: keys.proof,
    hmacKeySignatureSecret: keys.proofKey,
  });
  const { status, headers } = response;
  return Response.json({ ...answer, challenge }, { status, headers });
}
