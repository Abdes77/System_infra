# TAB2S10b · KTB 10: 1,000 histories against the real code, and the money review

## Outcome

`node tools/kpi/revenue.mjs --gate` plays 1,000 generated histories against the real webhook, daily reading and deletion with the stand-in of Stripe and a database of its own, and finds every row and every value equal to the minor unit. The whole path is run together here for the first time: a seam that does not fit is repaired here. Then a second agent, on Fable, reviews everything of this track that says what a company paid.

This step needs nothing of the tracks TAB1 and TAB7. TAB1 makes `tools/kpi/experiments.mjs`; **do not create that file**: a later step adds one line there that calls yours.

## Read

- autobuild/steps/TAB2-common.md, autobuild/steps/TAB2-money.md
- tools/kpi/revenue-histories.ts and its test (TAB2S10a)
- tools/kpi/limits.mjs (own database, children, reading, log row, clean-up) and the head of tools/kpi/limits-child.ts; tools/kpi/lib.mjs (`record`, `isMain`)
- packages/server/src/billing/revenue.ts, packages/server-admin/src/revenue/{daily,before-delete}.ts, packages/server-admin/src/procedures/delete.ts (`deleteTenant`), the control routes of tools/stripe-mock/server.mjs

## Owns

- tools/kpi/revenue.mjs, tools/kpi/revenue-run.ts, tools/kpi/test/revenue.test.ts (new); rows in docs/KPI_LOG.md and autobuild/kpi.json by the command
- repairs in packages/server/src/billing/{revenue,revenue-amounts,revenue-window}.ts and packages/server-admin/src/revenue/**, each with a test case
- corrections in tools/kpi/revenue-histories.ts and its test, only under the rule below

## Do not change

- The stories. A difference is a fault of the code until a hand calculation says otherwise. **The generator may be corrected only with such a calculation**, by the rules of TAB2-money.md, and each correction stands in the report as a line `Generator changed: seed <n>, <what>, <the working>` (or `Generator changed: none`), which the money review judges. If a story is wrong, report `STATUS: BLOCKED` with the working. An applied migration: a repair is a new one in 4313 to 4319.

## Interfaces

```ts
// revenue.mjs
export const TARGET = 'stored revenue and counted value equal the generated ones to the minor unit in 1,000 histories';
export async function measureKtb10(options: { histories: number; seed: number; fault?: string }): Promise<{ value: number | null; pass: boolean; detail: string }>;   // value: histories with any difference
```

- `node tools/kpi/revenue.mjs [--gate] [--histories <n>] [--seed <n>] [--fault <name>]`. Own database `erp_revenue_kpi`, dropped and created at the start, dropped in `finally` and on SIGINT and SIGTERM; it refuses any other name. Readings through `record` with the id `KTB10`, a log row with the step from `KTB_STEP` (default `TAB2S10b`). A run that broke records `value: null, pass: false` and exits 1. Its own deadline is 900 s.
- **One history** has a stand-in and a cursor prefix of its own: plant its Stripe objects, then play `deliveries` in order: `{ company }` provisions the company at that moment and not before (tenant, organization, subscription, signup with the generated times, by SQL as the migrator); an event through `onBillingEvent`, `{ daily }` through `revenuePart` with that moment as its clock, in ticks until the pass is done, `{ delete }` through `deleteTenant` with `cancelSubscriptions: false` and `revenue` = the stand-in's client. `RATES` is stored once, before the first history. Then compare all rows of `platform.revenue_entries` with `expectedOf(history).rows`, field by field, both ways, `tenant_id`, `user_id` and `signed_up_at` included, and the value of each unit (`revenue_of`, `entriesOfUnit`, `countedMinor`, `referenceRateOn`) with `values`.
- In 200 of the 1,000 histories a delivery is cut off at a random write (a wrapped platform object throws once), then the event comes again or the daily reading finds it.
- Several histories run side by side so that the run stays under 10 minutes on 4 processors; the time per history is in the detail. A smaller number is allowed by hand and never recorded as the reading.
- **It must bite**: `--fault <name>` compares with `expectedWith(history, name)`. `--fault all` plays the histories **once**, keeps their stored rows and values, and compares them with every name of `FAULTS`; it exits 0 only when every fault was found. A run with a fault records nothing. The test of this step runs two faults with 40 histories.

## Done when

- `node tools/kpi/revenue.mjs --gate` exits 0: 0 histories with a difference, and docs/KPI_LOG.md has the row of `KTB10`
- `node tools/kpi/revenue.mjs --fault all --histories 200` exits 0 within 5 minutes
- `pnpm test tools/kpi/test/revenue.test.ts packages/server/test/billing packages/server-admin/test/revenue` passes; `erp_revenue_kpi` is gone after a normal run, after Ctrl-C and after a failure
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `KTB10:` (the reading), `Faults:`, `Repaired:` (each seam, or "none"), `Generator changed:`, `Plan changes needed:`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer (this is the money review; it runs on Fable at high effort; read this whole section)

The chain session ordered for this track one independent review on Fable, before the merge, of what touches money; here that is what each company paid. Nothing is charged, but tests of prices will be decided by these numbers. It covers this step **and** TAB2S01a (the answers), TAB2S02a, TAB2S05a, TAB2S05b, TAB2S05c, TAB2S05d, TAB2S05e and TAB2S10a; most of them have had no other review. Their commits: `git log --oneline -E --grep='^TAB2S05c[a-z]?: '`; their briefs lie in autobuild/steps.
**Two passes, to keep your context small.** First the rules (TAB2-money.md) and the product code alone: migration 4312, revenue-amounts.ts, revenue-window.ts, revenue.ts, the change in events.ts, daily.ts, backfill.ts, before-delete.ts, the change in delete.ts. Then a test only to answer a question.

- The rules themselves against Stripe's types: tax, discounts, credits, the balance, amounts paid outside Stripe, disputes in parts. Is there an ordinary invoice for which M1 to M9 give a wrong amount? A rule you change needs a story, the generator and the code; the rules file itself is not yours (the gate would undo your edit): write a line `Rule changed: M<n>, <old>, <new>, <why>` in your report, and the track session puts it into the file before a later step reads it.
- Each line `Generator changed:` of the builder's report: work it out yourself.
- Work out three stories of your choice by hand, with a negative line, a tie and a refund. Look for a thing the generator and the code would both get wrong, because the same rules file misled them.
- `revenue_put`: can a caller give one company's payment to another, or hide one; two calls at once; a company that is being deleted; what an unexpected null or a huge number does. `revenue_of`: who may call it.
- The webhook: follow one paid invoice of a company that is past due through every line that can throw or wait, and say when the company is unlocked. What does a process killed at each line leave? Is there an order of events, a repeat, or an old event shape that stores a wrong or a second row? Could anything call Stripe with a write?
- The daily reading: is there a payment it never finds; open events and where the next pass begins; two workers; the clock. The deletion: can the last reading fail it, delay it or leave something behind?
- KTB 10: what would a wrong program have to do to pass anyway?
- Repair what is wrong, with a test each. An SQL repair is a new migration in 4313 to 4319. Run the tests of the files you changed and the three phases; the gate runs KTB 10 again, and the next full verify covers your changes, so do not wait for one.

The report `autobuild/reports/TAB2S10b.review.md` has one section per step with the verdict, the line `Model: fable` or `Model: opus` at the start of a line (`node autobuild/steps/tab2-checks.mjs model TAB2S10b` prints which one the plan gave you), and names the frozen file that changed by its full path, `packages/db/test/contract/platform-api.test.ts`, with the judgement whether adding `revenue_put` to its list is right.

**When the account's Fable usage of the week is at 70 % or above, or cannot be read,** the plan's opus stands and this review runs on Opus. Then the reviewer adds this line at the end of `autobuild/FABLE_OWED.md`, which the gate asks for, and the merge does not wait:
`| TAB2 | TAB2S10b (review) | independent money review: what each company paid (migration 4312, revenue_put, the amounts, the webhook, the daily reading, KTB 10); done on Opus at high | git log --oneline --grep '^TAB2S' |`

## Out of scope

- Figures of tests, `tools/kpi/experiments.mjs`, the goal `revenue_60d`.
