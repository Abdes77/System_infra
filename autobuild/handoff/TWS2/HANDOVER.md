# TWS2, bookings on a site: hand-over

True with every push. Times are UTC.

## Where it stands (2 January 2027)

Branch `claude/final-build-tws2`, begun from TWS8's named head 3db2ddf9cc (S01 to S06n reviewed, main 9b0cbaafe0 in it). The plan (`autobuild/plan.json`, `autobuild/steps/TWS2*.md`) is reviewed (`autobuild/PLAN_REVIEW.md`, 15 findings, all taken in). S01 and S02 are built, reviewed and through both gates; one GitHub run over both goes on the draft pull request (`run-TWS2S02.txt` here names it). No migration. Chain A goes on from 5 January, 16:00.

| Step | State |
| --- | --- |
| S01 Times, cancelling and the token | built, reviewed, both gates green (98669f4722); the run with S02 |
| S02 A booking, stored first | built, reviewed, both gates green; the second part of its brief is `S02-MORE.md` here |
| S03 What was left half done, what was cancelled | being built; then a run of its own, or with S04 to S06 |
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

## Before the first GitHub run: the join with main (found 2 January, 15:50)

Main has TWS3 now, and **main cannot simply be merged in**. TWS8's 3817 puts `tenant.site_entries` into `rule_of_restore`; main's 3818 runs after it and writes the rule again without that table, so a restore would leave the entries out. About 40 files conflict, most of them TWS8's against TWS3's. It is TWS8's join (order 1657): the rule once more from the newest body, in a number the chain session gives. Chain A does it from 5 January; ours comes after it.

Until then the draft pull request has **TWS8's branch as its base** (the chain session's decision, 2 January, 15:51), and TWS8's head d4ad774be8 is merged in here. Its runs prove the steps on TWS8's state, **not with main**. The run's file says so with a second line, `base: claude/final-build-tws8-f`, which `run-check.sh` takes for every step but the closing one. After TWS8's join: take its head, set the base of the pull request to main, and run again.

### Conflicts to expect with TWS8

- `packages/server/src/sites/entries/place.ts`: `sectionPlace` taken out of `formPlace`
- `packages/server/src/sites/entries/answer-page.ts`: `sectionOf` out of `formOf`, `drawPart` out of `drawAnswer`
- `packages/server/src/sites/entries/form.ts`: what it says when a database gives no answer moved to `entries/no-answer.ts`
- `packages/site/src/parts/form/index.tsx`: head, notice, ways, way back and the door's fields moved to `packages/site/src/parts/sending.tsx`
- Lists with a line each: `door/rules.ts`, `door/drivers.ts`, `register.ts`, feature keys, parts, locales, examples

With TWS18: `packages/server/src/sites/door/index.ts` (`nextTicket`, the type `Opened`). With everybody: `packages/server/src/limits/record-room.ts` reads the limits without the seats; the review proved that no company's limit changes (`test/limits/record-room.test.ts`).

## Traps

- An issued brief cannot be changed (`ab.mjs replan` refuses): what comes up goes into a file here and is named to the agent.
- The sites tests beside `static.sh` ran the machine out of memory; the gate runs them one after the other.
- `test/sites/entries/joined.test.ts`, "after the same work", is red now and then by one statement of the test harness's queue (cause shown in `autobuild/reports/TWS2S01.review.md`).

- `node autobuild/coord.mjs orders` fetches every branch and can take minutes; the board is `state.json` on the branch `claude/coord` and can be read through the GitHub API in a second.
- The run files at the root of autobuild/ are this track's. At the closing main's come back exactly; main's other reports and steps were not touched.
- `releaseEntry` refuses an entry that has ended (`wrong_state`), but for an erased person. `closeEntry` keeps the answers until the yearly cleaning.
- A member who cancels a booking by editing its record causes no `schedule.cancel` event (S03, point 2).
- In `restricted` the website loses `schedule.core` until S05 is in.

## For the Deploy line

- `sites.booking` is given only together with `sites.forms` (a refused attempt is stored, seen and accepted through it) and `schedule.core`. Where a company has booking alone, the page names phone and e-mail and nothing is stored.
- No migration, no variable so far; S06 brings `SITES_SIGNING_KEY` to the worker.
- Before `sites.booking` is given to a company: S08's review, and a decision on confirming a booking by e-mail (finding TWS2-F2; the chain session has the details and passes them on by message).

## For S04

- The plain way a script falls back to must send without the script's own ticket.
- Words of the refusal pages speak of a form; `slots[].label` is English, so times are written from `startsAt` and `timeZone`; the privacy text says nothing of a booking yet; a person without script who sends `from` loses it on the page that asks once more.

## Owed at the join (once, after TWS8 is in main)

- TWS3 is in main (7f32f7bd38): a booking that makes or finds a lead writes the trace from the visit to the record (order 1666), its part in packages/server/src/sites/visits/keep.ts if a table of ours ever names a visitor (none does today).
- T12H, T12I: a booking's entry goes with `eraseSitePerson`; the booking's record is an ordinary record.
- The Fable review of S08: a row in autobuild/FABLE_OWED.md before the review starts.
