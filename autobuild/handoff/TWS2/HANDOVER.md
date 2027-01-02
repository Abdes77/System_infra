# TWS2, bookings on a site: hand-over

True with every push. Times are UTC.

## Where it stands (2 January 2027)

Branch `claude/final-build-tws2`, begun from TWS8's named head 3db2ddf9cc (S01 to S06n reviewed, main 9b0cbaafe0 in it). The plan is written (`autobuild/plan.json`, `autobuild/steps/TWS2*.md`) and is reviewed (`autobuild/PLAN_REVIEW.md`, 15 findings, all taken in). No code yet, no pull request, no migration.

| Step | State |
| --- | --- |
| S01 Times, cancelling and the token | being built |
| S02 A booking, stored first | |
| S03 What was left half done, what was cancelled | with the GitHub run for S01 to S03 |
| S04 The part, with and without script | |
| S05 The company can always cancel (permissions) | |
| S06 The confirmation and its link | with the run for S04 to S06 |
| S07 Measured, and through a browser | |
| S08 The independent review and acceptance | with the closing run |

## To go on

1. `git fetch origin claude/final-build-tws2 && git checkout claude/final-build-tws2` (name the branch: a fetch of all of them takes minutes); `pnpm install --frozen-lockfile; pg_ctlcluster 16 main start; pnpm db:setup; pnpm db:migrate`.
2. `node autobuild/ab.mjs takeover` (the first time `init`), then `next`: it names the step and the agent. The loop is autobuild/ORCHESTRATOR.md. Each agent reads autobuild/steps/TWS2-COMMON.md, then its brief.
3. Push only to this branch. Never merge.

## How a step closes

- Report, `static.sh` (typecheck, lint and check side by side), the step's tests, a review by an agent that did not see the work, the gate again.
- A whole green GitHub run of ci.yml on the closing commit stands for the package tests (orders 1574, 1662): the head must hold the main it is tested with. Up to three steps share one (order 1214): S03 for S01 to S03, S06 for S04 to S06, S08 for the closing. Until it is green those steps are built and reviewed, not closed. The number goes into `run-<step>.txt` here (`run: <number>`); `run-check.sh` proves it.
- One draft pull request, "TWS2: ... (draft, not for landing)", base main. One run at a time; runs of the lane go first.

## Decided

- The spec's six steps became eight: a booking cannot be taken before it is stored (S02 holds both), and the mark on `schedule.cancel` is a change to permissions with a review of its own (S05).
- A suspect booking, or one over a ceiling, takes no time: it is stored as a suspect entry (the company sees it and can call back), the page names phone and e-mail. The site's 30 a day is a setting (`booking.per_day`); ceilings by address, network and person come before it, so that one stranger cannot switch booking off for all.
- The entry's id is the command of the booking, so a repeat and the job find what was made. A replay reads the entry before anything else.
- The schedule gets a token derived for the site; the cookie's own value goes nowhere.
- The mail's link is an HMAC over the booking, not the visitor's token (departs from Q45.205); the worker then needs `SITES_SIGNING_KEY`.
- An outcome's `sourceId` is the id of the booking's record, so that two entries of one booking give one outcome.
- A booking without a lead is never left: if its entry has ended meanwhile, the booking is cancelled and the visitor asked to try again.
- No migration so far. 4515 to 4519 are ours; `rule_of_restore` is T12H's: ask the chain session before touching it.

## Traps

- `node autobuild/coord.mjs orders` fetches every branch and can take minutes; the board is `state.json` on the branch `claude/coord` and can be read through the GitHub API in a second.
- The run files at the root of autobuild/ are this track's. At the closing main's come back exactly; main's other reports and steps were not touched.
- `releaseEntry` refuses an entry that has ended (`wrong_state`), but for an erased person. `closeEntry` keeps the answers until the yearly cleaning.
- A member who cancels a booking by editing its record causes no `schedule.cancel` event (S03, point 2).
- In `restricted` the website loses `schedule.core` until S05 is in.

## Owed at the join (once, after TWS8 is in main)

- TWS3: the trace from a visit to the booking's record (order 1666), its part in packages/server/src/sites/visits/keep.ts if a table of ours ever names a visitor (none does today).
- T12H, T12I: a booking's entry goes with `eraseSitePerson`; the booking's record is an ordinary record.
- The Fable review of S08: a row in autobuild/FABLE_OWED.md before the review starts.
