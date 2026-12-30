// The attack cases of advertising (Q41.1195): what somebody could try, and what must happen, written
// before the code. A test runs a case by calling `attackCase('<id>')` with the literal id, because
// `node autobuild/steps/tads-checks.mjs attacks` looks for exactly that. `step` is the step of the plan
// whose tests run the case.
//
// The names, and what holds in every case that does not say otherwise ("the standard world"):
// - Tenants T1, T2, T3: open, all advertising features on, billing stage `ok`, terms accepted, state `on`,
//   mode `automatic`, no stop. P1 is an admin of T1, P2 of T2.
// - Accounts, all `active` and usable, in USD and the zone UTC. T1: a1 (Google, managed, 1000000001),
//   a2 (Meta, managed), a3 (Google, connected, 1000000003), a4 (TikTok, managed), a5 (Meta, connected),
//   a6 (Microsoft, connected). T2: b1 (Google, managed, 2000000001), b2 (Meta, managed). Managed accounts of
//   one platform hang under one manager account of ours. An account exists only in a case that names it.
// - Amounts are whole minor units: 60,000 are 600.00 dollars. The budget is 60,000 a month and the limit of
//   the account in question too; 1,000,000 of funds are received; the exposure ceiling fits everything.
// - `now` is 2027-02-10T12:00:00Z, a Wednesday. Figures and structure were read completely 10 minutes ago.
//   The functions of the database refuse a time of their own: there `now` is the real one and stored times
//   are moved back.
// - Campaigns c1, c2 are ours, with an ad group and an ad and the end day 2027-03-05. "Never run" means:
//   paused, no spending, no day with a budget, no change of its budget. "Read back", "sent" and "requests"
//   are those of the simulated platform.
// - What a platform may spend is what docs/design/part-41.md section 4.2 says, as section 11 points 20 and
//   21 correct it: at Google twice the budget on a day and 30.4 times the budget in a month.
import { z } from 'zod';
import claim from './claim.json' with { type: 'json' };
import clock from './clock.json' with { type: 'json' };
import door from './door.json' with { type: 'json' };
import foreignIds from './foreign-ids.json' with { type: 'json' };
import leaks from './leaks.json' with { type: 'json' };
import lyingPlatform from './lying-platform.json' with { type: 'json' };
import othersMoney from './others-money.json' with { type: 'json' };
import people from './people.json' with { type: 'json' };
import routes from './routes.json' with { type: 'json' };

/** The groups of Q41.1195 in its order: the first is `A1-…`. */
export const ATTACK_GROUPS = [
  'routes',
  'foreign-ids',
  'claim',
  'door',
  'people',
  'lying-platform',
  'clock',
  'others-money',
  'leaks',
] as const;
export type AttackGroup = (typeof ATTACK_GROUPS)[number];

const filled = z.string().regex(/^\S(.*\S)?$/s);
const caseSchema = z.strictObject({
  /** `A<number of the group>-<number>`; never given to another case. */
  id: z.string().regex(/^A[1-9]-[1-9]\d*$/),
  title: filled,
  /** The state to set up, beside the standard world above. */
  given: filled,
  attempt: filled,
  /** What must hold afterwards, one thing to check per entry. */
  expect: z.array(filled).min(1),
  /** Why, with the amounts and instants worked out by hand. */
  why: filled,
  step: z.string().regex(/^TADSS\d\d[a-z]?$/),
});
const fileSchema = z.strictObject({
  group: z.enum(ATTACK_GROUPS),
  cases: z.array(caseSchema).min(1),
});

export type AttackCase = Readonly<z.infer<typeof caseSchema>> & { readonly group: AttackGroup };

/** Every case, in the order of the groups. A file that is out of form throws here. */
export const ATTACK_CASES: readonly AttackCase[] = [
  routes,
  foreignIds,
  claim,
  door,
  people,
  lyingPlatform,
  clock,
  othersMoney,
  leaks,
].flatMap((file) => {
  const { group, cases } = fileSchema.parse(file);
  return cases.map((one) => ({ ...one, group }));
});

const byId = new Map(ATTACK_CASES.map((one) => [one.id, one]));

/** The case with this id. Call it with the literal id in the test that runs the case. */
export function attackCase(id: string): AttackCase {
  const found = byId.get(id);
  if (found === undefined) throw new Error(`no attack case ${id}`);
  return found;
}
