STATUS: DONE

The first half (TOF1S01a, S02, S03, S03b, S04) holds Q42.101 to Q42.106, its documents are written,
and the long runs passed on the final tree. One fault was found in a document and repaired (item
`7.TOF1-1`). Nothing is ready to merge before GitHub's run on the pull request is green.

Whole run: TOF1S03b: GitHub run 1740, every job green at e6add237f43fdc3cfaf04549a2964ebd61b6c88b
Verify: exit 0 in 5805 s
K4: exit 0, 0 failed of 5,107 requests; 1,532 job events, 0 lost, 0 run twice; `4200_offer_get.sql` applied under load over main 4321c84b0e
K5: exit 0, signup 9.77 s (target 60), provisioning 1.62 s (target 5)
K6: exit 0, navigation p95 94.9 ms (target 150), shell 349.92 kB gzip (target 350)
KPIs: K4, K5 and K6 as above; K1, K2: by the gate
Browser suite: GitHub's run on the pull request
Floor: unchanged, +1 browser test (`e2e/signup-trial.spec.ts`)
Deploy: one additive migration, `packages/db/migrations/platform/4200_offer_get.sql`, before the new code; no variable, no online step; then by hand, once, item 7.TOF1-1.
Deleted files: none
Not verified: anything at the live payment service (only the stand-in was called); the seed command on a hosted database (it was tried on a local scratch database, dropped afterwards); the whole browser suite (GitHub's run).
For the chain session: this pull request is the first half of TOF1 and goes on the go-live list. A person who signs up now sees the plan, the price, the total and what the offer gives before any button that confirms; paying customers notice nothing; during a running trial, inviting and joining hold the trial's number of users. After the release, run item 7.TOF1-1 once; without it nobody gets the trial. The owner may want to change the start values of the trial (14 days, no card, 10 users, 10,000 records, no own domain, and the guards): staff do that on `/trials`. The whole browser suite is GitHub's run on the pull request, and nothing is ready before it is green. K6's shell size is 0.08 kB under its target.

## Requirements and their tests

Each test below was opened and read; all are in the whole run above.

| Requirement | File | Test |
| --- | --- | --- |
| Q42.101 Terms | `packages/server/test/signup/terms.test.ts` | "the offer of a plan, without a card: days, what is left out of the plan, and read-only after it"; "without an offer: the plan, its price and the total for the seats; nothing follows" |
| | `apps/client/test/signup-terms.test.tsx` | "without an offer: plan, price, total, payment from today and tax" |
| Q42.102 Seen | `packages/server/test/signup/terms.test.ts` | "any one field wrong, with an offer (card: %s): terms_changed, and nothing is left" |
| Q42.103 Nothing is learned | `packages/server/test/signup/terms.test.ts` | "a plan that is unknown, retired or not public: the same bytes, and those of start"; "the 61st question in a minute is refused; a start is not one of them" |
| Q42.104 Start values (the trial) | `tools/seed/start-values.test.ts` | "adds the trial once, value by value, in the name of the first of two owners"; "leaves an offer that staff changed, and one they ended"; "writes nothing at all without a staff owner, not the ordinary seed either" |
| Q42.105 In the browser | `e2e/signup-trial.spec.ts` | "a trial without a card starts with its terms and nothing at the payment service" |
| Q42.106 The trial's size | `packages/server/test/signup/start-values.test.ts` | "hold 10 users, open invitations included, and 10,000 records without enforcement" |
| | `packages/server/test/auth/seats-in-force.test.ts` | "a trial with more users than its plan: the invited person joins"; "%s: inviting and joining hold one number" |

The plan `limited` and the draft `start-free` of Q42.104 belong to TOF1S08, in the second half.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| The line of GitHub's run | the plan's check of `autobuild/reports/TOF1-whole-runs.md` | exit 0 |
| Whole verify on the final tree | `pnpm verify`, detached, `.tmp/tof1s05-verify.log` | exit 0, 5,805 s; 4,109 files passed, 43 skipped; 184,060 tests passed, 90 skipped |
| K4, K5, K6, once each, one after another | `pnpm kpi:k4 --gate`, `k5`, `k6` | exit 0 each (244 s, 51 s, 166 s) |
| Frozen files and browser gate | `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed` | `frozen ok: 54 frozen files match the manifest and are reviewed`; `e2e-gate ok` |
| The plan's other short checks | document parts, no `start-free` in code, full history, findings | exit 0 each |
| Check after the last document edit | `node tools/verify.mjs --only check` | exit 0, 141 s |
| Commands and names in the documents | `pnpm seed:platform --start-values` and `pnpm staff:owner` on a scratch database | without an owner: the message and exit 1; with one: `added`, then `kept` |
| Servers | `pgrep` for dev servers and the stand-in | none running |

- **Changed after the whole verify had passed:** `docs/BUILD_REPORT.md` only (the measurements and one
  line under "Open"), covered by the `--only check` run above; `docs/KPI_LOG.md` and
  `autobuild/kpi.json` were written by the KPI commands; and this report.
- **No code named after an offer, no number of the trial outside seed and tests:** searched for
  `start-free`, `limited`, 14 days, 10 users and 10,000 records in product code and catalogs; only
  `tools/seed/start-values.mjs` holds the values.
- **Nothing of S06 to S10 is built.** The diff holds their plan under `autobuild/handoff/TOF1/second/`
  (documents of the track session), and beside the step files the track's own build files
  (`autobuild/SPEC.md`, `PLAN_REVIEW.md`, `plan.json`, `failed/TOF1S01.patch`). `procedures/shell.ts` and
  `procedures/billing.ts` changed because `priceView` moved to `billing/sale-price.ts`.
- **Documents:** new sections in `docs/ARCHITECTURE.md` (and the sentence on the seat limit now names
  the running trial), `docs/RUNBOOK.md` and `docs/BUILD_REPORT.md`; lines at the end of
  `docs/DECISIONS.md`. The row of `docs/THREAT_MODEL.md` was compared with the code and left as it is.
  No document was added, so `docs/README.md` is unchanged. No frozen file changed, so no record line.
- **`4200` taken, S06's file `4201_offers.sql`:** the line `TOF1S01` in `docs/DECISIONS.md` says it already.

## Faults found

1. **`docs/HUMAN_TODO.md`, item 7.TOF1-1, and repaired:** with the two variables it named, the command
   stops with `ADMIN_TENANT_DATABASE_URL or TENANT_DATABASE_URL is not set`. The third variable was
   added, and tried.
2. **Not changed, for the track session:** item 6.2 of the same file (main's text) names the same two
   variables for `pnpm seed:platform`, which stops in the same way where no third variable is set.

Deviations: none from the brief beyond the repair above. `docs/BUILD_REPORT.md` was edited once more
after the long runs, to hold their readings.

Skipped: no live check belongs to this step; no command was refused.

Existing code (rule 14): nothing generic was written, so nothing was searched.

## Closing block

- For the review: main 4321c84b0e was merged after GitHub's run; the conflicts in
  `packages/server/src/auth/instance.ts` and `packages/server/src/procedures/members.ts` were solved by
  hand (change of sign-in). The whole verify above ran on the merged code.
- Open at the close of the track (S10): the recorded local run of the browser suite and the floor.
- For the second half: `seen` does not carry the card rule, limits or what is left out; K6 leaves almost
  no room in the shell.
