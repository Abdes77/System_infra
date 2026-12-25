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
- The screens (24 December 2026): the rule of 9 December that kept them out had ended (order 79), so three steps were added before the independent review: TAS5S18 (the page `/shared/<id>` and the way back to it after sign-in), TAS5S19 (the share form in `@erp/runtime`, own shares at `/settings/shared`), TAS5S20 (one browser test with the scans). No other track plans them.
  - TAS5S14r depends on them, reads them and answers one question more (Q11, the browser and the sign-in); `apps`, `e2e` and `packages/runtime` are no longer protected there as a whole, only what is not this track's. Its other checks stand; three were added (the component tests, the browser test, no other browser test touched). TAS5S16r asks for their reviews.
  - TAS5S17r no longer lists screens that wait. Its check for three rows of missing screens became one that refuses such rows and asks that the documents name the files. `TAS5-3` is now a try on real telephones.
  - The briefs of TAS5S10r to S12r say `UI deferred:` and "Screens for later"; both are still true for those steps, so they were left alone.
  - No limit, model or count was lowered or raised; the browser suite grows by one test of at most 120 s inside its 2,400 s.
  - TAS5S12r: one test more (12 instead of 11, in the brief and every check that counts them): a sender whose rights depend on an attribute. Asked for by the review of TAS5S10r.

# Review of the screen steps (24 December 2026)
Verdict: fit to apply, after the corrections below. Read against the code of the branch at 0ff40dd36 plus the open work of TAS5S10r. No test, server or database command was run.

### Must-fix, corrected

1. **S18, `/login` search.** "Dropped" would not have been dropped: the router (1.172, `matchRoutes`) lays the result of `validateSearch` over the raw search string, so a `{}` leaves a bad `shared` in `useSearch` and `beforeLoad`. The brief now asks for `{ shared: undefined }`, keeps `error` (set by the server after a refused company sign-on), and tests both.
2. **S18, a share taken back stays on screen.** TanStack Query keeps the last answer beside a new error: opened, left, taken back, opened again could show the old title and screen. An error now goes first, with a test.
3. **S18, other ways to sign in.** The app's sign-in page knows the mailed code only; company sign-on, second factor and passkeys have server routes and no screen. The brief did not say so. It now says nothing is wired for them, must not be claimed, and what their builder has to carry (`next` of `/api/sso/start`).
4. **S18, sign-out.** A request answered 401 during a sign-out makes the listener go to `/login?shared=...`; now named and tested.
5. **S19, mailed links.** "Copy address" and "Open" stood only for state `open`. A mailed link that works is `sending`, `sent`, `partly_sent` or `not_sent` (`shareWord` in `share/store.ts`). Now every link but `taken_back` and `expired`.
6. **S19, untrue sentences.** The link's text said only lists filtered by an amount or typed text are left out; `literalStays` drops any part filtered by a number too, and the viewer does see the typed title and the sender's name. A copy does hold the screen's texts. Taking back a copy spoke of a link. All corrected.
7. **S19, `screen: null` for the owner.** `ShareScreen` needs a `ScreenDoc`; it is no longer mounted then. Also: the features come from `useBlockRuntime().features`, the runtime's own context has none.
8. **S20 contradicted itself.** Over 2,280 s it told the builder to speed up other browser tests, which it forbids and protects. Now: make this test faster, hand on the ten slowest, `BLOCKED` when the suite passes its limit.
9. **S20 could not run as written:** Playwright's 30 s limit ends before `withPlan` has the features on; `test.setTimeout(240_000)` added. A text on the block holding both parts would make it "2 parts"; said.
10. **S14r protection was loose:** all of `apps/client/src` but the shell, and all client tests, were open. Now only `router.tsx`, `login.tsx`, `root.tsx`, `shared-link.ts`, `shared-screen.tsx`, `settings/shared.tsx` and `shared-*.test.tsx` are; `index.html`, `tailwind.ts` and the two `tsconfig.json` are protected in S14r and S18 to S20.
11. **New e2e files were not stopped** by path lists. S20 and S14r got a check that nothing under `e2e` but `shared-screens.spec.ts` is new or changed.

Test floors raised with the new cases: the shared page 12 to 13 (S18) and 14 to 16 (S19, S14r); back after sign-in 9 to 10. The bundle check also asks that `shared-screen` is a lazy file. The orders 80 and 97 are cited from the board, not from `COORDINATION.md`.

### Checked and right

- `/login` can lead only to `/shared/<uuid>` or `/`; it asks nothing about the share, so it does not tell whether one exists. Data of the page goes at sign-out and at the next sign-in (`forgetSession`, `queryClient.clear`).
- Every field shown is in `sharedGet`, `sharedList` or `share` as they stand (`sharedGet` as TAS5S11r's brief defines it: not built yet). Eight share states and four address states match the contract.
- Hosting and service worker serve `/shared/<id>` already; no protected file has to change.
- 191 browser tests stand in the tree and the floor is 191, so one more passes S20's "higher than before". The floor check was tried on a copy: red unchanged, green raised, red with a raised limit. The new e2e check: green clean and with the own file, red with another.
- S16r and S17r: nothing weakened. S17r's check for three rows of missing screens is turned round on purpose.
- `apply.py` on a fresh copy: S10r, S11r and S12r unchanged in plan and briefs; `validate` valid, 20 steps, one old warning (the last step's kind); a second run stops and writes nothing; every check parses in bash; every protected path exists.

### Open points

- **S19 is large** (a form and a list page, over 30 tests). Left whole: a split costs a second full verify and review. If its first attempt fails for size, split off `/settings/shared`.
- **Time of the browser suite.** 2,090 s is the reading of 23 December, before the last merge of main; about 2,210 s is expected with this test. If main has grown, S20 blocks rather than trims.
- The acceptance (S16r) runs with `apps` in the diff for the first time; TUI01 changes `login.tsx`, `router.tsx` and the shell on its branch, so the closing merge will conflict there.
- `apply.py` only between two steps: TAS5S10r is open now. If TAS5S11r's `sharedGet` comes out different from its brief, S18's table has to follow.

# Hardening steps and the merge of main b069e2035 (24 December 2026)

Two early readings of the code (requirements; security) and a comparison of the open briefs with main b069e2035 led to TAS5S21 to S25 and to corrections in every open brief. An agent that did not write the plan reviewed the draft: 4 must, 9 should. Each was checked in the code of the merged tree. **All 13 applied, none rejected.** Everything here is from reading; no test of the new steps exists yet.

| # | Finding | Answer |
| --- | --- | --- |
| M1 | S24: a third case of `mail.test.ts` breaks ("leaves out the quote without a note"), and the template cannot tell a typed title from the catalog's | right; three cases named, the way to tell written down |
| M2 | S22: features and rights asked at the start would end a share whose mails are all out as `rights_changed`, against the decision of TAS5S07r | right; asked only while a recipient is not final, with a case |
| M3 | S14r: the independent reviewer's reading list misses the question before each mail and the freed `sharedRevoke` | right; `sendAll`, the contract file and `middleware/allowance.ts` are in the list |
| M4 | S22: "a read-only plan counts as for a request" is false: `tenantAllowance` takes nothing away without `readonlyFeatures`, nor in `shut` | right; the sentence and the decision line say what is true, no new behaviour; S14r asks about it in Q10 |
| S5 | S22: the question can eat the time left before a claim | applied: it stands before the checks of the signal and of the time, with a case (11 cases in all) |
| S6 | S23: with 1,000 shares due, old addresses would wait behind openings after all | right (`left` is 0); a run whose slice was full leaves the other rules the whole 1,000, tested with 1,000 due |
| S7 | S21: slow is not failed | written down, behaviour stays |
| S8 | S11r: the table of ARCHITECTURE needs a row of its own for `sharedRevoke` | right (`contract.test.ts` reads the first cell); applied |
| S9 | S24: the name of the workspace may hold a web address too | written down as accepted: whoever runs the workspace chose it |
| S10 | C46-1: "as built" and "in no plan until answered" contradict each other | the default is what is built; the condition is gone from the spec and the decision line |
| S11 | S14r's gate does not run the tests of `print` and `notifications` | a check more; two floors raised in S14r and S16r |
| S12 | S19: `rights_changed` said "not sent" on the page | applied: "Stopped, because what you may see changed"; the comment in the contract goes with S11r |
| S13 | S25 depends on S20 in fact | in the plan |

### From the merge (`autobuild/reports/merge-main-b069e2035.md`)

- `noteOpen` is awaited (S11r); `mapped` stands in `store-errors.ts` (S11r); no job sets `fromRequest` (S12r, S22); `jsonbHolds` uses main's `unstorableText` (S24, which owns the file for it); member and portal roles are apart (S11r, S13r, S14r); stored totals, `audiences` and the chat part `proposal` ask nothing of the shared page (S18); an export of a tenant holds the rows of both tables (S14r, S17r).
- K1 was measured at 70 of 70 jobs, so S12r makes 71. The limit of `test:a11y` is 566 s. The limits of the suites add up to 12,594 s, 15,849 s with the extras. Line numbers and paths in the briefs were compared with the merged tree.

### Findings of the two readings that got no code

- A limit of mails for one address or one person: Q46.101 fixes 50 shares of 5 addresses, and no document names another number; owner question C46-1 with that default.
- The stored screen that outlives its use (F-TAS5-5) and two duplications (F-TAS5-6): `autobuild/FINDINGS.md`.
- A repeated `screens.share` is checked anew and may be refused: on purpose, pinned by `share.test.ts`; S11r writes the decision line.

Order from here: S11r, S12r, S21, S22, S23, S24, S13r, S18, S19, S20, S25, S14r, S16r, S17r. S21 to S23 are Opus at high (loader, job, store); S24 and S25 are Sonnet at medium. Every review is Opus at high.

# Races, paper and the wall between tenants (25 December 2026)

Two more early readings (races and what paper leaves out; isolation) and the red register of the merge led to TAS5S11m, S26 and S27 and to corrections in S11r, S12r, S28 (then a part of S19), S21, S22, S24, S25, S14r, S16r and S17r. Each finding was read in the code again before it was planned. Everything here is from reading; no test of the new steps exists yet.

| Finding | Verdict | Where |
| --- | --- | --- |
| Races 1: a mail that may be out is later recorded `not_sent` (must) | right, and wider than reported: also after a 5xx, and when a later attempt's row of refusal is read by the give-up or the daily job | TAS5S26 |
| Races 2: a chart on paper shows one currency and 50 groups without a word (must) | right for the copy; for report pages the currency is a decision (T10BS12, pinned by `chart.test.ts`) | TAS5S27, F-TAS5-7 |
| Races 3: S22's "the run comes again" never ends (must) | right: `again` starts the attempts anew | brief of TAS5S22 |
| Races 4: a calendar prints the oldest 1,000 entries, a board loses its last columns | calendar right; board true but said on paper | TAS5S27, F-TAS5-8 |
| Races 5: web addresses with invisible or look-alike characters | right | brief of TAS5S24 |
| Races 6: `rights_changed` after a renamed label says that rights were lost | right; the stop is safe and stays, the words change | briefs of TAS5S25, S28, S11r |
| Races 7: a row twice or missing between two pages of a list | right; twice is repaired, missing accepted | brief of TAS5S21, F-TAS5-9 |
| Isolation F1: who is a member | true, accepted since TAS5S05 | F-TAS5-10, Q9 of TAS5S14r |
| Isolation F2: write rights of the client login | true, the default of a frozen contract | F-TAS5-11 |
| The register of `owner_id` (merge of main) | right: two files missing; four comparisons read as assignments | TAS5S11m |

Order: S11m, S11r, S12r, S21, S22, S23, S26, S24, S27, S13r, S18, S19, S28, S20, S25, S14r, S16r, S17r (29 steps in all).

An agent that did not write this change reviewed it: 3 must, 7 should. Each was checked in the code. **All 10 applied, none rejected.**

| # | Finding | Answer |
| --- | --- | --- |
| M1 | S22: a run whose signal is over can neither end the share nor needs to throw, and a case of today would go red | right (`cut()` in `jobs/src/run.ts`); such a run answers as today |
| M2 | S26 mends the word of the address, the notice and the badge go on saying "not sent" of a mail that may be out | right (`sentCounts`, `shareWord`); words in S25 and S28, no state |
| M3 | An open step is not parked by `replan`, and in a rescue every new step loses its own rescue | right; installed in two parts, the first with TAS5S11m only |
| S4 | S27: the loader does not take fields hidden by the policy out of the record types | right; `hiddenFor` with the policy of the export |
| S5 | S27: a month without an amount would vanish from a line | right; a gap, as in `report.chart` |
| S6 | Floors that count cases of steps not depended on | right; S27 asks for 38, S25 depends on S24 |
| S7 | S12r's calendar entry could be outside the month printed after S27 | right; dated today |
| S8 | S24: an `@` or a dot before the host hid an address | right; tried on 14 addresses and 8 others |
| S9 | S26: a required member would break a case that may not be edited | right; optional |
| S10 | S27: a filter that does not fit would be wrapped unchecked; the line of the period could speak for a list without one | right; checked first, and the line stands above the bounded lists |

# The briefs with screens, and sharedGet (25 December 2026)

One more reading took the briefs of S18, S19 and S20 before they are built (3 must, 12 should), another the code of `screens.sharedGet` from the open work of S11r (no critical or high finding, 1 medium, 3 low, 1 info). Each point was looked up in the code or in the installed libraries first; nothing was run but a small build that shows how Vite names a page's chunk.

| # | Finding | Verdict | Where |
| --- | --- | --- | --- |
| M1 | A command id used too long answers with an older share, also one taken back | right (`createShare`); and compared by content, or a parent that hands in a new object at each render would send mails twice | S19 |
| M2 | Without a connection the mail goes out later, by itself | right (`mutation.ts`, `retryer.ts`); the rest of the app has the same default | S19, S28, F-TAS5-13 |
| M3 | A take back that fails is not described | right; the words say "not certain", because without an answer nobody knows | S28 |
| S1 | Each visit asks twice and draws the screen twice | right (`withMadeIds`, the key of `AnswerScreen`) | S18 |
| S2 | An open page stays open after the take back | true; not built: every new opening is refused at once, nothing new is shown. The confirmation no longer promises more | F-TAS5-12, words in S28 |
| S3 | Focus, one `h1`, roles, right to left | right | S18 |
| S4 | "Share" where it can only be refused | right (`applyReadOnly` keeps all features under one policy; `me.stage`, `me.support`) | S19, S28 |
| S5 | Cost of polling, a list that vanishes | right | S28 |
| S6 | "None at 0" hides mails that may be out | right (`revokeShare`) | S28 |
| S7 | Which address, and what no answer means | right | S19 |
| S8 | Addresses and links in right to left | right | S19, S28 |
| S9 | The target is lost with a slash at the end | right, read in the router's source | S18 |
| S10 | "Says so" is not true at a cold start | right; words only | S18 |
| S11 | S19 is too big; the gate misses the page's file | right: S19 is the form, TAS5S28 the page. The check asks Vite's manifest by the source file, not a name that another chunk could have | S19, S28 |
| S12 | What the browser test lets through | right; the limit of 120 s stays | S20 |
| F1 | Clause 5.7 promises "no typed filter value", a typed date stays | right; D15 decides that it stays, so the clause says exactly what stays (of a calendar only the entry goes) and tests pin it. The words of design section 6 are not taken over as they stand | S11r, Q1 of S14r |
| F2 | The opening of a preview | noted, with the reason: else a grant for the builder opens links without a trace | S11r |
| F3 | The ways to "no" differ in work done | accepted, a line | S11r |
| F4 | An opening answered after the take back | accepted, a line and a test | S11r |
| F5 | The language of the catalog title; support of the owner | as they are, a line; the typed title is never filled in by the form (S19) | S11r |
| Tests | Nine claims whose tests stay green when they are broken | taken: each has its case now | S11r |

An agent that did not write it reviewed this change: 1 must, 5 should, each looked up in the code. **All 6 applied, none rejected.**

| # | Finding | Answer |
| --- | --- | --- |
| 1 | Clause 5.7 said "a block goes", of a calendar only the entry goes | right (`screen-refs.ts`, pinned by TAS10); in the brief, the check of S11r and Q46.102 |
| 2 | The preview as roles could be tried without the feature that makes it count | right (`previewRoles`); the test shows that the header counts |
| 3 | S14r sent its reader to the older sentence of the design | right; both places name the contract |
| 4 | A round of the list can overtake a take back; a failure after closing is lost | right; two cases more, own shares 21 |
| 5 | After a 5xx the share may exist | right; the text for no answer, the command kept |
| 6 | A part filtered by a chosen person is missing too | right (`literalStays`); in the sentence of the form |

## The open briefs against main b0f3c081f (25 December 2026)

An agent that did not write the briefs read them against the new main: 3 must, the rest wrong numbers, names and paths. Each was looked up in the git objects before it was taken over. **All applied, none rejected.** More than a correction of fact:

| Finding | Answer | Where |
| --- | --- | --- |
| The list of namespaces is pinned by `i18n.test.ts`, which the brief did not let the step edit | one row more is allowed there, nothing else | S18 |
| An answer that comes after somebody else signed in must not reach their cache (K4R2) | the take back goes through `ownCache`; a case more, own shares 22 | S28, the check of S14r, Q11 |
| `test:a11y` has less room than 1.5 times its reading (402 of 566 s) | the limit stays; the test is made cheap without leaving out a screen, a language or a width; what is left is reported | S20 |
| Files that are new on main were not protected | added to `protect` of S18, S19, S28, S20, S14r | plan.json |

A second agent that had not seen the work reviewed this change: no must, 2 should. **Both applied, none rejected.**

| # | Finding | Answer |
| --- | --- | --- |
| 1 | The case "somebody else signed in" stays green without `ownCache`: a take back changes a row by its id, and the next one's list has no such row | right; the case now looks at what a plain client would really do: stop the next one's read and ask a second time. Tried by hand it must be red (S28) |
| 2 | Nothing holds "one row, nothing else" in `packages/i18n/test/i18n.test.ts` | right; `packages/i18n/test` is protected in S19, S28 and S20, and S18 has a check that allows the one added line only |
