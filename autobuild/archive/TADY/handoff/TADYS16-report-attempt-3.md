STATUS: BLOCKED

# TADYS16: acceptance, licences and all readings

Every "Done when" item of the brief holds. The step is blocked by one gate check of `autobuild/plan.json` that cannot pass
with any reading, and that file is not mine to change.

## Attempt 3

The gate did not judge the report of attempt 2: it rejected the attempt because `autobuild/plan.json` differed from the
version it had noted, which the orchestrator says was its own doing. In this attempt no measure and no full verify was run.
`git status` and `git diff` show the work of attempt 2 as it was: `autobuild/kpi.json`, `docs/KPI_LOG.md`,
`docs/acceptance/suites.json` and `docs/DECISIONS.md` (`autobuild/state.json` is the orchestrator's). No source file is
changed and `autobuild/plan.json` equals `HEAD`. Its K6 check is still the one described below, so the status stays
`BLOCKED`: reporting `DONE` would only fail at that check.

## What is wrong

The K6 check of step TADYS16 in `autobuild/plan.json` ends in:

    const k=require('./autobuild/kpi.json').K6;if(!k||typeof k.value!=='number'){console.error('no reading of K6');process.exit(1)}

`K6.value` is never a number. `tools/kpi/k6.mjs` writes `{ navP95Ms, shellKb }` (`k6Reading`, line 34), and the reading of
`main` before the track has the same shape. So the check prints `no reading of K6` although the line before it says
`target met`; this is what failed attempt 1. The K4 check is right: `K4.value` is a number.

Correction, the same strictness for the shape K6 has (run on the current `kpi.json`: prints the reading, exit 0):

    const k=require('./autobuild/kpi.json').K6;if(!k||!k.value||typeof k.value.navP95Ms!=='number'||typeof k.value.shellKb!=='number'){console.error('no reading of K6');process.exit(1)}console.log('K6',JSON.stringify(k.value),k.pass?'met':'missed')

With that correction the step needs no further work: change this first line to `STATUS: DONE`, or run the step again.
Not changed here: `tools/` and the plan are frozen for this step, and `kpi.json` is written only by the measures.

## Readings

The measures were run again on 29 December in attempt 2. The full verify is from 25 December; no source file differs
from the last `TADYS15` commit `5c11e6a47`, so it was not run again. The merge base is `6c663980e99a`; the newer
`origin/main` is not merged. "Before the track" is `autobuild/kpi.json` of `7917aae079` (the plan commit of the track).

Verify: exit 0 in 1914 s

KAD13: value 0 failed tests (full `pnpm verify`: 1,976 test files passed and 29 skipped, 80,795 tests passed and 54 skipped), target 0 leaks, verdict met; before the track: no reading of this KPI in `kpi.json`.
KAD15: value 0 of 10,000 tenant months (1,000 tenants, 10 periods, seed 20261224), target 0, verdict met (read from `kpi.json`, not run again); before the track: did not exist.
KAD16: value 0 minor units in 0 of 1,000 tenants (5,175 invoices, seed 20261224), target 0, verdict met (read from `kpi.json`, not run again); before the track: did not exist.
K1: value 0 leaks (3,073 cases; 110 of 110 tenant tables, 250 of 250 procedures, 56 of 56 jobs), target 0 leaks over at least 40 cases, verdict met; before the track: 0 (2,296 cases; 91, 204, 46).
K2: value 100 % (19,063 of 19,063 matrix cases), target 100 % of at least 500, verdict met; before the track: 100 % (12,945 of 12,945).
K4: value 0 failed of 5,112 requests, 0 jobs lost or run twice (p95 4,550 ms; migrations 4105 to 4109 applied under load), target 0 failed of at least 5,000, verdict met; before the track: 0 of 5,113 (p95 1,642 ms).
K6: value navigation p95 66.2 ms, shell 321.54 kB gzip, target at most 150 ms and 350 kB, verdict met on the run once more alone (see below); before the track: 76.2 ms and 317.25 kB.

- K4 p95 on the same source was 713 ms (25 December), 2,754 ms (gate, 29 December) and 4,550 ms (now). It depends on the
  load of the machine and is no part of the target; it is above the 1,642 ms before the track.
- K6: my first run of attempt 2 recorded no reading. `e2e/perf/navigation.spec.ts` passed (p95 65.9 ms), but
  `e2e/perf/warm-start.spec.ts`, which `pnpm test:perf` also runs and which this track did not change, hit its 15 s wait for
  the first row. Run once more alone, both passed. Logs: `.tmp/tady16-k6-first.log`, `.tmp/tady16-k6.log`.
- The corrected gate check, like the K4 one, reads the last recorded value if both runs of the measure fail.
- The growth of K1, K2 and the shell since the plan commit includes what other tracks brought in with merged `main`; these
  readings do not separate it. The KAD15 and KAD16 readings are those of the TADYS15 gate on the same source; the tool
  labels their rows `TADYS14c` in `docs/KPI_LOG.md`.
- The gate's runs of attempt 1 were made without `K4_STEP` and `K6_STEP`, so their three rows of 29 December in
  `docs/KPI_LOG.md` carry the labels `S083` and `S081`. They are left as written.

## Frozen and licences

Frozen: no file under `docs/contracts` or `packages/*/test/contract` differs from the merge base; `frozen:reviewed` and `e2e-gate:reviewed` pass.
Licences: `pnpm check:licences` exit 0 (827 packages); the only new package of the track is `fast-check` (MIT, development); `THIRD_PARTY.md` is unchanged against the merge base, so the track copied no file.

## Deploy

Deploy: nothing new runs until advertising.funds is on; the migrations are additive; the webhook branch only looks at invoices of its own kind. One line `startFundsPort();` in the start of the client and the staff app, which cannot fail; one call in the deletion of a tenant; one new page `/money` in the staff app; migrations 4105 to 4109, and none of 4172 to 4176 (TADYS15 added no migration).

## Not verified

Not verified: nothing was run against Stripe itself, only against the stand-in; the items are below. `pnpm test:e2e` was not run here (the orchestrator runs it at closing), and nothing was measured after a merge of the current `origin/main`.

- Contract section 15, "Not settled": whether the metadata of an invoice item stands on the invoice's line; whether `starting_balance` and `ending_balance` behave as section 7 says for a too small amount, and whether the credit note over the whole invoice then brings the balance back; the order of events around a failed refund. The code relies on the first (`metadata.part`, TADYS06b).
- `Not confirmed:` of TADYS05a (the stand-in's choices): metadata of an invoice item on the line; one or two balance entries for a too small amount after a credit, and `ending_balance` less `starting_balance`; whether voiding gives the used balance back and undoes `invoice_too_small`; messages and missing codes of refusals on paid, void, draft or finalised invoices; paying without a saved card; type and status of `invoice_payment_intent_requires_action`, whether the card asks again, and the order of the two events; whether an error about a missing object is saved under the idempotency key; the open invoice payment becoming `canceled` and `amount_paid` after void or payment out of band; which US postal codes are refused; the minimum of a currency outside Stripe's table.
- `Not confirmed:` of TADYS05b: rounding of the tax of a partial credit note; how a retried or failed refund counts against the rest; messages and codes of refused credit notes and refunds; whether line amounts, `refund_amount` or `credit_amount` of 0 are accepted; the order of refund, credit note and dispute events; `balance_transaction` of a pending refund and the metadata of a credit note's refund; refunds and credit while or after a partial dispute; whether the dispute fee comes back after a win; the spelling of `reporting_category` for disputes.
- `Not confirmed:` of TADYS11a: everything at Stripe was tested against the stand-in only; an invoice paid by several payments is not covered by a test (a second try of a failed refund goes to the first of them).

## Done when

| Item | Command | Result (attempt 2, 29 December, except the full verify) |
|---|---|---|
| selftest, frozen, e2e gate | `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0; the three entries in `docs/acceptance/suites.json` are `pass` |
| no frozen file changed | `git diff --name-only $(git merge-base origin/main HEAD) HEAD -- docs/contracts packages/*/test/contract` | empty |
| K1, K2 with `--gate` | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | exit 0 in 216 s and 81 s |
| K4, K6 run and recorded | `K4_STEP=TADYS16 pnpm kpi:k4 --gate`, `K6_STEP=TADYS16 pnpm kpi:k6 --gate` | K4 exit 0 in 200 s; K6 exit 1 once (warm start, above), then exit 0 |
| rows of all six in `docs/KPI_LOG.md` | read | KAD15 and KAD16 rows of TADYS14c; K1, K2 (25 December), K4, K6 rows of TADYS16 |
| KAD15, KAD16 pass, no source since TADYS15 | `autobuild/kpi.json`; `git diff` and `git status` on the source paths against `5c11e6a47` | both `pass: true`; no difference |
| licences | `pnpm check:licences` | exit 0 |
| Fable lines and review reports | the loop of the gate over the 19 steps, TADYS12b among them; `TADYS13c.review.md` | none missing |
| report has all lines | this file | `KAD13:` to `Not verified:` present |
| typecheck, lint, check | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| proof | `node autobuild/steps/verify-proof.mjs check TADYS16 packages/server/test/advertising/funds/sync.test.ts` | run in the same call that wrote this report; result in the hand-back |

Changed by this step: `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json` (by the commands, plus the two
hand-written K1 and K2 rows of 25 December) and two `- TADYS16:` lines in the section of the track in `docs/DECISIONS.md`.

## Deviations:

None from the brief. `docs/acceptance/suites.json` still holds older `fail` entries of `verify`, `test:split` and
`kpi:k1:selftest` (21 to 23 December, not written by this step and not run again).

## Skipped:

The live check `packages/server/test/live/ads-funds.live.test.ts` (`STRIPE_SECRET_KEY=sk_test_… pnpm test:live ads-funds`,
by a person, before the key is switched on). It belongs to TADYS12; its `docs/HUMAN_TODO.md` line (TADY-6) is written by the
documents step TADYS17.

## For the chain session:

For the chain session: merge the current `main`, then run `pnpm verify` and `pnpm test:e2e`; these readings are from before that merge. `advertising.funds-closeout` is a `core` job, once a day, which also runs for tenants without the key and returns after one read for a tenant with no row. From TADYS15: lowering and raising again in one month charges the difference again and gives it back only in the next renewal (follows the contract; an owner question for part 41); the port's `setBudget` takes no expected fee, so TADS should compare the fee it showed.
