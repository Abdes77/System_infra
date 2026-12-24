# Review of the plan of track TAS5

One round, 23 December 2026: three critics that did not write the plan. Each finding was checked against the code before it was applied. "Settled" is a decision of the track session.

Step ids: the review step the spec's outline and design 5.4 speak of (S07 there) is **TAS5S14**. The outline's S01 to S06 became TAS5S01 to S13 with TAS5S06a, S08 and S10 became TAS5S17, S09 became TAS5S16. TAS5S15 does not exist (merged into TAS5S17, finding 9).

## Step design

| # | Finding | Answer |
| --- | --- | --- |
| 1 | S02: `@erp/blocks` does not depend on `@erp/print` | right (`packages/blocks/package.json`); applied: `package.json` and `pnpm-lock.yaml` owned, lock file not protected in S02. No cycle: print depends on config, formula, records. The browser gets only the subpath `@erp/print/markdown`; a check refuses any other import from print, the report shows the build sizes |
| 2 | S13: pairs cannot be made from screens with planted hidden ids | right for the purpose, one number wrong: of 16,667 screens planted for the five other roles, `full` accepts 11,255, but almost none with a planted **field** (2 to 28 a path; none for the board's field paths; `board typeId` 201). Applied as proposed; measured again: 5,004 pairs from 8,442 numbers of seed 2001, rarest path (`chart measure.field`) hidden 82 times, 0 leaks |
| 3 | S12: the first case of `isolation/jobs.test.ts` runs all of A's waiting jobs | right (`runJobsUntilIdle` for A); applied: the rows are inserted with `seedWorkflowRows`, without the job's event, as `printOutputId` is. The `prepare` hook is not needed then |
| 4 | S12: the kill test must use the real cut | applied, with a check |
| 5 | S10: more of TAS10 to check | applied: both `screens.ts` files, and `Verdict: ships` in `autobuild/archive/TAS10/reports/TAS10S08.review.md` |
| 6 | A reviewer's change needs its own `Verify: exit 0` | applied to S01 to S14. Confirmed in `ab.mjs`: a passed build gate commits everything, so at the review gate only the reviewer's changes are uncommitted, and `.review.md` exists (`quickChecks`); at a build gate it does not |
| 7 | The mail path as a step of its own | applied: TAS5S06a, Opus at high; the three files are protected in S07; the notification kinds are in S06 |
| 8 | S07: where the features come from | applied |
| 9 | S15's checks count wrongly; merge it into S17 | applied: distinct items, rows and all four procedures; S16 depends on S14 |

## Architecture

| # | Finding | Answer |
| --- | --- | --- |
| 10 | Rights as of now are up to 30 s old | right: `recipientAccess` uses the shared role and attribute caches (the configuration's version is read each time); applied: an optional `AccessOptions` argument, two new caches a run, tests with warm caches |
| 11 | First claim and lease are two things | applied. Added: after no answer at all the lease runs on, so that `other_payload` is read as `sent` only when the earlier call is certainly over; and a limit of 8 tries, because `again` starts the queue's count anew |
| 12 | A send without an end | right: the driver's `fetch` has no signal; applied (S06a, S07) |
| 13 | A permanent refusal, no host, every ending | applied |
| 14 | The kill test must meet a provider that keeps payloads | applied: the child replaces its own `globalThis.fetch`, which the driver reads at each call, and sends the calls to the parent's server. So the product gets **no** variable for the provider's address. The tests of today use the driver's option `baseUrl` or a stubbed `fetch` |
| 15 | A `commandId` the log has forgotten | right: `command_log` is swept after 14 days, a share lives up to 90, the unique index would have refused with a database error; applied |
| 16 | `sent` beside `not_sent` shows who is a member | settled: accepted; promise removed from S05, S14's Q9 rates it, test in S12, DECISIONS lines (S05, S17), row in the threat model |

## Models and cost

| # | Finding | Answer |
| --- | --- | --- |
| 17 | Nothing but the one review may reach Fable | applied as TAS9 does it: `models` without `fable`, S14 planned on Opus, `SPEC.md` "Independent review" |
| 18 | S14 is too long for Fable | applied: Q1 to Q5, Q9, Q10; its own reading list and the commit range |
| 19 | The full measurement only with `SHARE_KPI=1` | applied for the times. For the pairs the reason does not hold: 5,000 pairs take about 5 s (measured without the judge), so `pnpm verify` runs all of them. **Openly:** should they take more than 15 s there, `pnpm verify` runs a short form of at least 500 pairs over all six roles; the printed line says how many, and the full 5,000 run in the gates of S13, S14 and S16. `SHARE_KPI` goes into `.env.example` (the check `env-example` asks for it) |
| 20 | Time of verify, order, kill test at 5 minutes | applied |
| 21 | Rules repeated in the briefs | applied: a pointer at rules 4, 14, 15, 16; S16 and S17 have no code rules |

## Not applied

- **Skipping K1, K4, K2 or the kill test at a gate when the review changed nothing**, and **taking K2 out of S10, S11 and S14**: no check is run less often than planned, and permissions are this track's subject.

## Warnings of `node autobuild/ab.mjs validate`

0 errors. One warning, "the last step should be kind accept": the documents come last, as the assignment asks and as in TAS9 and TAS10; the acceptance (TAS5S16) is the last step that runs suites.

## Which model reviewed TAS5S14

(The track session adds the line here.)

## Corrections during the build

- TAS5S02 (23 December 2026): the plan put the moved Markdown reader into `@erp/print`; `packages/blocks/test/standard.test.ts` allows a block's folder no import of that package. The brief was wrong, not the test: the reader goes to `@erp/config`. The test is unchanged.
- Replan after TAS5S04 (23 December 2026): TAS5S02's second attempt was finished and verified, but the gate refused it and blocked the step with everything behind it. Cause, by the orchestrator: the correction above had put `packages/blocks/package.json` and `pnpm-lock.yaml` under `protect` while the first attempt's edits of them were still in the tree, and the same correction told the builder to undo them. No check was changed for it. The tool keeps a blocked or skipped step closed, so the twelve steps come back under their id with an `r` (TAS5S02r, TAS5S03r, TAS5S07r to TAS5S14r, TAS5S16r, TAS5S17r); TAS5S02r starts from the saved patch and is checked and reviewed in full.
- Merge of main 4f3f199ba (23 December 2026): the briefs TAS5S06 to TAS5S17r were brought in line with the merged code; paths, lines and counts only, but for this:
  - **The right to export.** Main has one per role, type and condition (`actions.export`; clauses 1.3, 2.13, 3.11), used by CSV, print and report files through `exportAccess`. Read in the code: `permissionsVersion` with the attributes notices every change of it (the rule stands in the published role; `roleVarsUsed` looks at named actions too), so the job needs no check of its own for "taken away since". A condition on a record is applied when the PDF is built. There are no masked record values, only hidden fields.
  - Decided: `share_no_export` also when the sender may export records of none of the screen's types (`mayExportTypes`, asked by TAS5S10r at the request and by TAS5S07r after the cut: `no_export`). When they may export a part, the copy goes out, holds that part and says so in one line, as does the mail (TAS5S06). A link needs no right to export. Refusing every copy whose right is narrower than reading was rejected: report files do not.
  - **Finished code of TAS5S03r changes in TAS5S07r**, which owns it now: `reports/may-export.ts` (`mayExportTypes` added), `share/copy.ts` and `share/page.ts` (the line `exportOnly`), its key in `print/locales/en.json`, new cases in `copy.test.ts`. `CutForSender` answers `typeIds` as well.
  - Correction of `autobuild/reports/merge-main-4f3f199ba.md`: a **type** of which nothing may be exported is counted in `missing` (the store refuses it; measured: 6 for the test's screen, 1 for one list); only single **records** left out are not. Report files on main say nothing of such records either; the line is ours and is no second rule.
  - Checks: numbers raised only (`the send job` 24 to 30, `the copy` 9 to 17, `screens.share` 20 to 23, `the copy from end to end` 9 to 11, new `the right to export a type` 3), two `grep` checks added, words added to that of TAS5S17r. No limit, model, effort or `protect` list changed.
  - Asks nothing of the coming steps: the network check (before the handler, `harden.test.ts` walks the contract), the standby (copies every table), the restore (both tables stand in `TENANT_TABLES`) and the tenant move (by the merge report, which read it), audit rule T12GS06b (our rows count shares and mails, never records). The erasure of a person (T12I) is not built: TAS5S14r and TAS5S16r name what it must cover.
- Merge of main d156b873f (24 December 2026): the briefs TAS5S10r to TAS5S17r were compared with the merged code. Beside lines and counts:
  - **TAS10 is here** (screens of blocks), as its briefs said: every name and signature in TAS5S10r's table holds. New for us: `checkScreen` refuses a date of the year 0000; a document that is no screen is `BAD_REQUEST` from the input, not `VALIDATION`; a zero character or
    half a surrogate pair passes `checkScreen` and is refused by `jsonb`, so TAS5S10r refuses it (TAS10S07 left that to whoever stores a screen); a field may be hidden by the policy alone (F-TAS10-1), so TAS5S11r has a case of it.
  - **"A signed-in member" is a person.** API keys (T09A) call only procedures marked `publicApi`; none of our four is, so a key gets 404 or 401. Company sign-on (T12E) changes how a member signs in and who can take a membership away, not what a member is. `tenantMemberByEmail` still decides only the
    wording and the limit an address counts under, never who may open. TAS5S10r and TAS5S11r each got tests for both.
  - **Clause 5.6 is taken** by main (the device copy); ours stays 5.7, TAS8's gets a later number. Finding ids carry the track (`F-TAS5-5` on). TAS8 is not in main, so TAS5S12r's rows for it stay "when it is there".
  - **The rule on screens changed** (order 79): rule 16 asks for the screens with the feature and forbids new rows in `autobuild/UI_DEFERRED.md`. The briefs say plainly that no step here builds one, and TAS5S17r writes its three rows into `docs/HUMAN_TODO.md`; the check moved with them and asks for the same. Who builds the screens is open: `autobuild/SPEC.md`, "Screens for later".
  - From the reports of TAS5S07r to S09r: `share-worker.ts` keeps defining the job itself with its lease; the kill test takes 90 s. From TAS5S06: TAS5S14r repairs "1 parts" and titles and notes of zero-width characters; it owns the files (none is protected there).
  - Checks: numbers raised only (`screens.share` 23 to 26, `screens.sharedGet` 14 to 17, `the share mail` 14 to 19 with the 16 of today, after TAS5S14r `screens.share` 27), one check added (the two texts). No limit, model, effort or `protect` list changed. The pattern for this track's commits in TAS5S14r missed the ids with an `r`: corrected.
