// KWS9 (./kws9.mjs), part (e): writes the bodies of all sendings of the load into a file, a line
// each, every one with a ticket nobody used and a solved sum:
// `node --import tsx tools/kpi/sites/kws9-tickets.ts <json>` with `{ file, minutes, sites, rule, holds }`.
//
// Nobody solves 427,000 sums for that. The measurement holds the signing key: it makes each
// challenge itself, with the parameters of the door's own and a counter it chose, and so knows the
// solution after one derivation. That the real door lets every one of them through is the proof
// that they are real (./kws9-flood.ts).
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { createRequire } from 'node:module';
import {
  DOOR_FIELDS,
  type DoorRule,
  makeTicket,
  type SiteRef,
} from '../../../packages/server/src/sites/door/index.ts';
import { doorKeys } from '../../../packages/server/src/sites/door/keys.ts';
import { newChallenge } from '../../../packages/server/src/sites/door/proof.ts';
import { encoded, env, newPlace } from '../../../packages/server/test/sites/door/support.ts';
import { loadPlan, senderAt } from './kws9-load-plan.mjs';

type Derived = { derivedKey: Uint8Array };
type Derive = (...given: unknown[]) => Promise<Derived>;
// altcha-lib is a dependency of @erp/server and not of the repository's root.
const from = createRequire(new URL('../../../packages/server/package.json', import.meta.url));
const { createChallenge } = from('altcha-lib') as {
  createChallenge(options: Record<string, unknown>): Promise<unknown>;
};
const { deriveKey } = from('altcha-lib/algorithms/pbkdf2') as { deriveKey: Derive };

/** The thread pool of Node derives four at a time; the rest waits for it. */
const AT_ONCE = 32;

const { file, minutes, sites, rule, holds } = JSON.parse(process.argv[2] ?? '{}') as {
  file: string;
  minutes: number;
  sites: SiteRef[];
  rule: DoorRule;
  /** For how many seconds the sums are good: past the end of the run. */
  holds: number;
};
const plan = loadPlan(minutes);
const keys = doorKeys(env);
if (keys === null) throw new Error('the door is closed');
const place = newPlace();
const real = (await newChallenge(keys, 'the parameters of the door', Date.now())).parameters;

async function proofFor(ticketId: string, counter: number): Promise<string> {
  let key: Uint8Array | undefined;
  const challenge = await createChallenge({
    algorithm: real.algorithm,
    cost: real.cost,
    counter,
    deriveKey: async (...given: unknown[]) => {
      const derived = await deriveKey(...given);
      key = derived.derivedKey;
      return derived;
    },
    data: { t: ticketId },
    expiresAt: Math.floor(Date.now() / 1000) + holds,
    hmacSignatureSecret: keys?.proof,
    hmacKeySignatureSecret: keys?.proofKey,
  });
  if (key === undefined) throw new Error('altcha derived no key for the counter');
  const derivedKey = Buffer.from(key).toString('hex');
  return encoded({ challenge, solution: { counter, derivedKey } });
}

async function bodyOf(i: number): Promise<string> {
  const site = sites[senderAt(plan, i).site];
  if (site === undefined) throw new Error(`sending ${i} has no site`);
  const ticket = makeTicket(site, place, rule.name, { env, rules: [rule] }) ?? '';
  const [id] = JSON.parse(Buffer.from(ticket.split('.')[1] ?? '', 'base64url').toString()).slice(
    1,
  ) as string[];
  const proof = await proofFor(id ?? '', 100 + (i % 200));
  return new URLSearchParams({
    message: `sending ${i}`,
    [DOOR_FIELDS.ticket]: ticket,
    [DOOR_FIELDS.proof]: proof,
    [DOOR_FIELDS.version]: place.versionId,
    [DOOR_FIELDS.page]: place.pageKey,
    [DOOR_FIELDS.section]: place.sectionId,
  }).toString();
}

const out = createWriteStream(file);
for (let i = 0; i < plan.sendings; i += AT_ONCE) {
  const count = Math.min(AT_ONCE, plan.sendings - i);
  const bodies = await Promise.all(Array.from({ length: count }, (_, k) => bodyOf(i + k)));
  if (!out.write(`${bodies.join('\n')}\n`)) await once(out, 'drain');
}
out.end();
await once(out, 'finish');
// On the disk now, and not in the middle of the measurement.
const written = await open(file);
await written.sync();
await written.close();
process.exit(0);
