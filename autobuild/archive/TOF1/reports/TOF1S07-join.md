# TOF1S07, joined with main and the rest of TOF1

What is joined into `claude/final-build-tof1-s07-e`, on top of `1d9d4475fa` (TOF1S07a, TOF1S07b):

- `2e3bafa953`: the first half of TOF1, with main `a41261b5da`;
- `0a5353a019`: TOF1S06b, reviewed.

## What both sides had changed, and what stands now

| Where | Main or the other part | TOF1S07 | Now |
|---|---|---|---|
| `docs/contracts/permissions.md` | §2.15 and §2.16: who may hand out a role | §2.15: `limitWrites` | main's numbers stay, `limitWrites` is §2.17; its text is the same |
| `inbox/records.ts` | `keeping`: a second store for a field whose option is gone | the store is narrowed to the kinds of the offer; `offered` | both stores are narrowed |
| `inbox/ingest.ts` | the steps in `storeUnder`, for a lead that is merged meanwhile; a wait for earlier messages | the kinds and the room for the records | the kinds and the room are asked before the wait; the room again in `storeUnder` |
| `inbox/sweep.ts` | merges, lead writes, meetings | none for a company without the kinds or the room | both; see the next part for merges and lead writes |
| `inbox/ai/reply/{generate,job}.ts` | after hours the model is asked for an emergency only | without room a person goes on | both: see `docs/DECISIONS.md` |
| `jobs/records-import.ts` | the records are counted for each slice; the end keeps the place and the counts | each record asks under a small limit | both, and one end |
| `access-explain.ts` | one reading for many members | the kinds of the offer | both |
| `packages/db/src/platform-api.ts` | the functions also run in a transaction that is open | provisioning in two statements | as in `9b974dbcc4` of TOF3, word for word. Git joined it without a conflict, and it did not compile |
| `tools/kpi/plans.mjs` | TOF2 has one file for each KPI and a chooser | one file | the chooser of TOF2, with `plans-offer.mjs` |

`autobuild/{plan,state}.json` and `PLAN_REVIEW.md` are those of this half of the track.

## What the join needed beside that

Main brought new work that writes leads as the system, which the offer of a company may now leave out. While it does:

- `leads/job.ts` assesses no lead and asks no model;
- `leads/jobs.ts` and `leads/merge.ts` start no merge and go on with none. One that was begun, or that a member decided, stays as it is;
- `sweep.ts` starts neither again. The first sweep after the company has the kinds does.

`invoicing/` is new in main and builds record stores of its own. They are listed with their reasons in `packages/server/test/offers/store-callers.test.ts`: the right to post and to create is asked of the member's own, narrowed policy before anything is written.

## Tests

New: `packages/server/test/offers/inbox-leads.test.ts` (3), and two cases in `packages/server/test/inbox/ai/reply.test.ts` (no room after hours: an emergency, and past the AI limit).

Changed:

- `reply.test.ts`, "leaves a conversation alone that it would not have answered": one model call, not none. Main asks the model after hours for an emergency.
- `packages/db/test/platform/{limits-zero,limits-text}.test.ts`: the trigger of 4202 is off in their transaction, which is rolled back. They run migration 0646 over every offer that is stored, also those of other tests; on a real database it ran long before the trigger was there. What they assert is unchanged.
- `limits-zero.test.ts` and `packages/config/test/fair-use.test.ts` name the switch and the two limits of main together.
- `packages/blocks/test/list/import-dialog.test.tsx`: both sides had added `quota_exceeded`; main's sentence stays.
- `tools/kpi/test/offer-cost.test.ts`: `--only` as the chooser takes it.

## Runs

On databases made anew, one after another, `1 January 2027`:

| Run | Result |
|---|---|
| `packages/server/test/{offers,limits}/`, `inbox/ai/reply.test.ts` | 322 passed, 2 failed: both in the set-up of the new test, repaired |
| permissions, config, records, `tools/checks`, `tools/kpi/test`, two files of `packages/db`, the list block | 32,877 passed, 1 failed: `limits-zero.test.ts`, repaired as above |
| `packages/server/test/{inbox,schedule,workflows}/` | exit 0, 3,016 passed |
| `packages/server/test/{signup,ai,procedures,portal,api-keys,invoicing,import-schedules,assistant}/` | exit 0, 7,040 passed |
| `packages/server/test/{request-path,isolation,permissions,jobs,csv,record-jobs,usage-sweep,background,print}/` | exit 0, 6,354 passed |
| `packages/server-admin/test/{trials,plans,gate,overrides}/` and `json-encoding`, `packages/api-contract-admin`, `packages/db/test/{platform,migrate}/`, `tools/seed`, `apps/admin` | 3,575 passed, 1 failed: `billing-meter.test.ts`, past its 5 seconds; alone 81 of 81 pass |
| after the repairs: the new test, the two of `packages/db`, `leads/merge.test.ts` and the two others on merges | pass |

## After the review

The independent review (`TOF1S07join.review.md`) found nothing lost and asked for changes. Repaired:

- `inbox/storage.ts`: the lock over a visitor's upload is taken whenever the amounts of the company hold (`amountsHold`), not only where the installation enforces. Its case runs in both.
- `jobs/records-import.ts`: a row before one that is written already is asked for room too, and left out alone when there is none. New case in `limits/import-job.test.ts`. The cases there now also forget the limits the job keeps for 30 seconds: until then the job of an import saw the limits of an earlier case. No expectation changed.
- `offers/store-callers.test.ts` lists each write of the system on documents too; new `offers/invoicing.test.ts`: on an offer without the kinds of invoicing the administrator is refused a line, a posting, a payment and a credit note, and nothing is written; without the offer each goes through.
- `packages/db/test/platform/before-4202.ts`: the two tests of 0646 wait for the lock of `trial_offers` in tries of 200 ms, so nobody queues behind them.
- `inbox/ai/reply.test.ts` asserts that staff are told; `offers/inbox-leads.test.ts` has a merge a member decided on.
- `docs/DECISIONS.md` and `docs/ARCHITECTURE.md` say what became of TINB4S08g's sentence on a full `records.count`.

| Run after the repairs | Result |
|---|---|
| `offers/`, `limits/exact-count`, `inbox/inbound-storage`, `inbox/ai/reply`, `limits/import-job`, the two of `packages/db` | each passes |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |

Run on `aa184cb60e`, 1 January 2027: `packages/permissions`, `packages/config`, `packages/db/test/platform`, `packages/server/test/{offers,limits,workflows,permissions,procedures,inbox,schedule,jobs,isolation,request-path,signup}`, `packages/server-admin/test/trials`: 636 of 637 files, 37,741 tests passed, 1 failed. The one is main's `packages/permissions/test/opened-fields.test.ts` ("with two roles held, read and written"): it computes for 7 seconds on this machine and has 5, alone too; with more time it passes. Neither it nor the code it tests differs from main. Its limit was not raised. `typecheck`, `lint` and `check` exit 0.

**Not run:** the six parts of the long gate on the joined state, browser suites, the KPIs again. The whole run is GitHub's.

## Main 954aa3f539

Taken in after the review (TOF1's first half is in it). Five files met, all of them documents or records: `docs/DECISIONS.md`, `docs/KPI_LOG.md` and `docs/contracts/permissions.md` keep both sides, `tools/contract-frozen.json` the hashes of the joined files, `autobuild/state.json` this track's own run. Main has a new §2.17 in permissions.md (what roles open together), so `limitWrites` is §2.18, its text unchanged. No code of the two sides met: main builds no record store and no policy that it did not build before, and what a company's offer leaves out is taken off after the roles were joined.


## Main 19a0e5aa2d and 5a021f0f7d

Taken in after TOF1S08b (TUI26's first part; TWS1, the websites). One file of code met: `packages/db/src/platform-api.ts`. Main gave every call its time limit and the counts of strangers their share of the pool; the one transaction of this track (a signup is provisioned with its offer's lock) goes through main's new way too. `tenancy.md` keeps this track's three rows of offers beside main's `provision_tenant`, whose new body (4502) is that of 3111 with one check more. Four hashes of `tenancy.md` were recorded anew as before.

## TOF1S09a (16fe832ac9)

Joined after that. Git found no conflict in code; `typecheck` found one place where the two sides meet: S09a asks whoever works out what a company may use for the seats it bought (`AllowanceOf`), and main's websites gave two values. `siteAllowance` hands the seats on; the workspace's own question (`procedures/sites.ts`) is about features alone and gives none. In `docs/HUMAN_TODO.md` two items had the number 7.TOF1-2: S09a's is 7.TOF1-3.

**Runs on the joined head `8f0834ab09`:** `typecheck`, `lint` and `check` 0. The tests of the database, the contract, the jobs, the signup, the offers, limits, billing, menu, sign-in, request path, websites, staff trials and lifecycle, and the seed: 344 files, 7,588 passed, 1 failed. `apps/` and `packages/runtime/`: 413 files, 10,842 passed. The browser suites `offers`, `signup-trial` and `signup`: 6 passed.

The one that failed is "each reminder, the trial reminders, restricted and shut are mailed once …" of `packages/server/test/billing/advance-notices.test.ts`, at its limit of 5 s, each time it ran on this machine. It sweeps seven times over every company of the test database, which holds 4,936 here. `billing_state` for all of them takes 0.28 to 0.53 s with the body of 5990 and the same with that of 5998, so the change is not what it waits for. Nothing was changed for it; GitHub's run on a new database decides.

## Main a068347301 (TIMPS, the load of an import)

Git found conflicts in `docs/DECISIONS.md` alone, both sides' own lines. Three places met in meaning; an independent look at the first two asked for the third and for a test with a real offer:

- **`intake/load-start.ts`** asked the quota of records without the count of the moment. The check `quota-count` of TOF1S07b found it; it passes `liveRecordsOf` now.
- **`intake/room.ts`**, which asks again for each batch, looked only at `limits.enforce`. It asks `amountsHold` now, so the amounts of an offer hold for a load as for every other way a record is made. The slices of the import job asked that way already.
- **`intake/preview-read.ts`** showed the last measure beside a limit that the start judges by the records there are. It shows those now, by the function the page of the limits has (`recordsNow`, moved to `limits/record-room.ts`).

The kinds of an offer hold for a load without a change: its rights come from `accessFor` (`recipientAccess`), and `intake/known.ts`, which builds a store, only reads; it is on the list of `store-callers.test.ts`.

Tests of TIMPS that changed: `load-start.test.ts` and `load-procedures.test.ts` name the measured number of records, and a limit of at most 5,000 is counted and not measured (part 42, 4.4), so their limit is above that and the numbers beside it moved with it (both files as TOF3 has them, 230d8b9d35). Added: a small limit at the start of a load and in the preview, an offer's own at a batch, and a load of a company whose offer names kinds, which change before its job comes.

Left as it is: the setup of an import can offer a new record type to a company whose offer names kinds; the load then refuses it. Only an offer with kinds on a plan with the builder meets it.

**GitHub's run 1818 on `454c72f036`** (before this merge and TOF1S09ab): every job green but two. `static`: the review of S09a did not name the frozen file it was recorded for; it does now. `tests (8)`: `ended-cost.test.ts`, the first sweep, 2.14 where 1.5 is allowed. It is not this track's: main's own run was red on it too (1.96, board order 1481), and migration 6004 of keeper 66 repairs the sweep; it comes with pull request 387. The reminder case that runs out of its 5 s on this machine passed there.

**GitHub's run 1825 on `43c7dcbcd3`** (S06aa to S09ab, main a068347301): every job green but `tests (5)`, which had one red file, 551 passed. `signup/start-values.test.ts` (TOF1S08b) made a plan with features that a new test database has only when another file made them first; the order of that run had none before it. The seed itself writes every feature before its plans, so only the test was wrong: it makes them itself now. Tried with a feature no database has: the same error without the new lines, green with them. `ended-cost.test.ts` passed there. The line "every job green" comes with the run of TOF1S09c (agreed with the chain session).
