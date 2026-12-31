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

## The open briefs against main c235e15c7 (25 December 2026)

Written by the planner, reviewed twice by an agent that did not write it; all twelve findings are applied. Added by the orchestrator afterwards: the time of the full `pnpm verify` in the eight briefs that name it (93 minutes measured), and the rule in `RUN.md` that main is not merged between TAS5S28 and TAS5S20.

### Changes to the plan of TAS5 after main c235e15c7

Base of every file: 28d082bc7b. The order and the ids of the steps are unchanged; no step is split. No question to the owner, so `docs/OPEN_QUESTIONS.md` is unchanged. The checks of S11r on "5.7" stay: `ab.mjs` runs only the checks of the step at hand.

### Steps

- S27: a copy converts no amounts and says so in one line where the screen shows them converted; reason: `print/load.ts` has no rates, days or "without a rate", so converting would be a second reporting path. Floors 26 to 29, 23 to 27, 14 to 15; a fourth DECISIONS line; a check that `copy.ts` asks for `money.currencies`.
- S13r: headings in place of line numbers; TAS8 is in the branch; the test workspace needs an open account if the job is used.
- S18: builds only what main lacks: `sharedNext()` in `next-path.ts`, used by `authRoute` and the `unauthenticated` listener. Falls away: `shared-link.ts`, the search member `shared`, every change in `login.tsx`, tests of foreign addresses (main holds them), the second-factor caveat, notes for TUI01. Reason: main has `/login?next=` with `safeNext`.
- S18: the page is `screens/shared.$shareId.tsx` with `access = 'member'`, no `loadData` (it is not given the id); reason: pages are found by file.
- S18, S19, S28: a section "Blocks first", a line `NOT FROM BLOCKS: ...` in the report and a check for it; reason: rule 17, and no piece of part 60 is in main.
- S19: the text of the copy says amounts are not converted (goes with S27); `sendOnce` is named as not for this form (it repeats a write by itself).
- S19, S28: the bundle check asks the manifest for `src/screens/...`; reason: the lazy entry is the screen file now, not the view.
- S28: the page registers its own entry in Settings (`registerShellEntries`, order 99); reason: main does it so for every module. `packages/server` is no longer protected whole; a check allows changes in `screens-shared.ts` (added lines only) and `entries.test.ts` (most expected rows change; the reviewer reads that diff) and nowhere else there; tests of `test/shell` join the gate. The report line `For TUI01:` and its check go.
- S20: no `withPlan`; `globex` gets both features in `tools/e2e/reset.mjs`; reason: two waits, up to a minute in all, would take most of the room `test:a11y` has. `acme` and `gallery` are out, because tests there name every entry in Settings.
- S20: `test:e2e` is not run whole: on this machine it ran into its 2,400 s before this test existed. In place: this test, all files on `globex` once, `test:a11y` whole, the three parts of GitHub in S16r, GitHub's `e2e` at the closing merge. No limit raised, no test skipped.
- S20: only `minPassed` of `test:a11y` rises; the floor check leaves out the one line of `test:e2e`, which main left red; 90 s for the test in place of 120 (aim 60, orders 124 and 132); also in S14r.
- S25: the page's file in place of the route; `account_not_open` also ends as `not_sent`, the texts stay true.
- S14r: 5.8; reading list with the new files; questions on the assistant's card and classes, on accounts that are not open, on `noteOpening`, on addresses that count as no web address, on `next`; main's sign-in and the rest of the assistant are protected; floors as in S27.
- S16r: `accept:run --only test:e2e` is replaced by `node tools/e2e/shard.mjs 1/3`, `2/3`, `3/3` (1,800 s each), a check that adds up their counts, and a report line; reason: the whole suite cannot pass here whatever this track does. The rule rows are there, 5.8, the lines for part 60, the list of expected conflicts.
- S17r: three items in HUMAN_TODO in place of four (`TAS5-4`, the rows of TAS8, is done), its check with it; an unpaid account ends a share and is no accepted risk any more; the export names its columns; headings in place of line numbers; two more words checked (`sharedNext`, `account_not_open`).

### Whole plan

- `plan.json`: `protect` of the open steps holds main's new packages, screens, sign-in files and browser tests; requirements Q46.103, 108, 109; no floor is lowered.
- `SPEC.md`: 5.8, what c235e15c7 brought, Blocks first with a table, the way of the browser suites, the entry in Settings, `next`, the unpaid account.

### For the chain session, not in a file here

- `autobuild/RUN.md` line 22: strike "TUI01 ... keeps `/login`'s search member `shared` and adds the menu entry"; line 6: `sharedGet` is `never`, not `read`.
- `docs/HOWTO.md`, `CLAUDE.md` and `docs/design/part-46.md` need no change.
- **Before S18**, when the full verify has ended: `pnpm accept:run --only test:a11y --strict` once, without our test, and commit its entry; S20 takes its room and its number of tests from there. About 45 tests are expected (counted in the files, not run). Is less than about 70 s left, it goes to the keeper before S18 starts.
- The last entry has 33 passed for a floor of 34: no test is missing, entry and floor came from two branches in one merge (b7ba74706a). So `run.mjs --floor` is red for two lines today; the run above mends one.
- When S16r's gate has passed: copy `three parts: <n> passed` and the seconds of each part into the closing merge.

### After the review

`REVIEW.md` of this folder; each finding was checked against the code first. All twelve are applied, none refused.

1. S16r: each part writes to `.tmp/tas5-e2e-<n>.txt`, and a last check adds them up: more passed than `minPassed` of `test:e2e`, none failed, skipped, flaky or not run, no part missing. Reason: `shard.mjs` hands on the exit code alone, which is 0 with skipped, flaky or fewer tests.
2. S20, SPEC: no fixed readings of `test:a11y`; the room and the number of tests come from the newest entry, which the chain session takes before S18, and the new entry must have more passed tests than that. The wrong words on "33 of 34" are gone.
3. S18: `sharedNext` answers nothing on the app host, with its test; floor 11 to 12 in S18, S19, S28 and S14r.
4. S14r: `rules.test.ts` and `card.test.ts` are free for the cases of our four procedures, every other file there is protected and a check refuses any other change or new file; both files run in the gate. A fault in `export-columns.ts` goes to the chain session and holds the verdict back.
5. S27: the sentence is conditional ("Where the screen shows an amount converted into another currency, this copy does not."); `sum` or `avg` in a `list`, a `money` field in a `board`; the DECISIONS line no longer says that nothing is missing.
6. S20: a check holds the entry of `test:e2e` as it was at the commit of S28; the `minPassed` that is owed stands under `For the chain session:`.
7. S20: above 60 s the keeper has to grant the seconds; the gate stays red above 90 s.
8. S18: the wrong reason about the router is struck (it sets the new location before `beforeLoad`); the listener's early return stays.
9. S18: a check refuses a changed or removed line in `next-path.ts`.
10. S20: `pnpm test:second-factor` runs once, with a report line and its check. Reason: it starts from the same `reset.mjs` on `globex`.
11. S16r: `"added": "TAS5"` for the line that names `TBLK12`; the report and the DECISIONS line name order 132.
12. S28, this file: the texts say what the check allows (added lines in `screens-shared.ts`, changes in `entries.test.ts`), and the reviewer reads the diff of the test.

### Checked on private clones without a remote, deleted since

`ab.mjs validate`: valid, 29 steps, one known warning (the last step is no `accept`). `ab.mjs replan`: accepted. All 317 checks and the 49 scripts in them parse (`bash -n`, `node --check`); no floor is lowered; every protected path exists.

The check that adds up the three parts was run on real output of the installed Playwright (small tests without a browser, outside the repository): 220 passed is green, also with server lines between; 216 passed, one skipped, one flaky, one failed with one not run, a missing part and an empty part are red. The new checks of S14r, S18, S20 and S28 were tried in both directions; of the part commands, output file and exit code with a stand-in for the suite.

Not run: any test of the repository, a browser suite, `pnpm verify`. How long the three parts take on this machine is not measured.

### Independent review of plan-draft4 (TAS5 after main c235e15c7)

Read against 28d082bc7b and its code; only commands that read were used, no test, no gate. (One `git fetch origin` moved `origin/main` in the clone to bc26938457, to read main's newest suite entries; no file and no branch of ours changed.) Reviewer built and wrote nothing of this track.

**Verdict: good to take over once findings 1 to 4 are corrected. No high finding.** 4 medium, 8 low. No step has to be split or reordered, no limit is raised, no floor is lowered, nothing waits for part 60.

### Medium

**1. S16r: the three parts prove no number of tests; the floor of `test:e2e` (217) is compared with nothing.**
File: `plan.json`, checks of TAS5S16r (`node tools/e2e/shard.mjs 1/3`, `2/3`, `3/3`).
Problem: `accept:run --only test:e2e --strict`, which they replace, passes only with at least `minPassed` passed and 0 failed, skipped, flaky, not run (`floorProblems` in `tools/accept/run.mjs`). `shard.mjs` hands on Playwright's exit code only, and that is 0 with skipped tests or with fewer of them. S20 leaves the line of `test:e2e` out of its floor check too, so from S20 to the merge nothing looks at that number. This is the one place where a check gets weaker. (`e2e-gate` finds a written skip, `e2e-shards.test.ts` a lost file; neither counts.)
Correction: each part writes its output to a file, a last check adds them up:
- `mkdir -p .tmp; rm -f .tmp/tas5-e2e-1.txt; node tools/e2e/shard.mjs 1/3 >.tmp/tas5-e2e-1.txt 2>&1; c=$?; tail -n 60 .tmp/tas5-e2e-1.txt; exit $c` (same for 2 and 3, 1,800 s each)
- `node --input-type=module -e 'import {readFileSync as r} from "node:fs";import {parseCounts} from "./tools/accept/run.mjs";const c=[1,2,3].map((n)=>parseCounts(r(".tmp/tas5-e2e-"+n+".txt","utf8")));const sum=(k)=>c.reduce((a,x)=>a+x[k],0);const min=JSON.parse(r("tools/accept/suites.json","utf8")).suites.find((s)=>s.id==="test:e2e").minPassed;const bad=["failed","flaky","skipped","didNotRun"].filter((k)=>sum(k)>0);if(c.some((x)=>!x.passed)||sum("passed")<=min||bad.length){console.error(sum("passed")+" passed, more than "+min+" needed; "+bad.join(", "));process.exit(1)}console.log("three parts: "+sum("passed")+" passed")'`
("more than", because this track's test is one more than main's 217.) The chain session copies that line and the seconds of each part into the closing merge: S16r's builder has ended by then, and no file of the plan says who writes them down.

**2. S20: "440 s of 566, so 126 s are left" does not describe the suite of today.**
Files: `TAS5S20.md` ("Time"), `SPEC.md` ("The browser suite's limit"), `CHANGES.md`.
Problem: the entry is from 13:08 UTC with 33 tests. HEAD has 42 tests in `e2e/a11y` and one more in a loop over three cases, so about 45 (counted in the files, not run): abf03bc85a (17:22, the scans wait for their content first) and b16aa6bdfe (17:57, calendar and data-in split, each with a set-up of its own) came later. Main's newest entry (19:40, at bc26938457) says 456.6 s for 37 tests. The room is therefore below 110 s, by how much nobody has measured, and S20 can end `BLOCKED` for a reason known only after S18, S19 and S28 are built.
Correction: when `merge3-verify.log` has ended, the chain session runs `pnpm accept:run --only test:a11y --strict` once without our test, and its number replaces "440 s ... 126 s". Is less than about 70 s left, it goes to the keeper before S18 starts. In the brief: "the entry of 13:08 has 33 tests, the suite has more today; the newest reading counts".
On the 33 for a floor of 34: real, and no test is missing. Both numbers came together in a merge of parallel branches (b7ba74706a: entry of one side, floor of the other). So `--floor` is red for **two** lines today, not for the one of `test:e2e`; one whole run mends it. `CHANGES.md` ("When a run still counts 33 ... one of main's tests did not run", "at least 35") should say that about 45 are expected without our test: with 35 many would be missing.

**3. S18: on the app host the way back now ends at "not found"; the old brief had this case.**
Files: `TAS5S18.md`, "The way back" and "Done when".
Problem: `authRoute` and the listener in `views/root.tsx` run on `app.<domain>` too, and `sharedNext` looks at the path only. Signed out at `app.<domain>/shared/<uuid>` a person gets `/login?next=/shared/<uuid>` and after signing in `NotFound` (`screenRoutes` answers so on the app host), where today the choice of workspaces stands. The old brief had "the app host" among its tests; the new list has not, and nothing of main holds it.
Correction: "On the app host `sharedNext` answers undefined (`isAppHost()`), so sign-in ends at the choice of workspaces as today", one test, floor 11 to 12 in S18 and wherever `'back to the shared screen after sign-in=11'` stands (S19, S28, S14r).

**4. S14r: Q3 cannot be repaired with a case, because the tests it needs are protected.**
Files: `TAS5S14r.md` ("Rules for this step", "Owns"), `plan.json` (protect of S14r).
Problem: the brief allows repairs in `assistant/rules/screens.ts` and `assistant/screen-rows.ts`. Their cases stand in `packages/server/test/assistant/rules.test.ts` (line 461 pins `sharedGet` to `never`) and `card.test.ts` (lines 536 to 579), and all of `packages/server/test/assistant` is protected; the brief also calls it "TAS10's, never changed". A changed class makes `rules.test.ts` red and the gate refuses its change. The same for Q10: `packages/server-admin` is protected whole, so a fault in our two tables in `export-columns.ts` cannot be closed either.
Correction: take `packages/server/test/assistant` out of the list and put every file of it but those two in; add under "Owns": "in `rules.test.ts` and `card.test.ts` the cases of `screens.share` and `screens.shared*`". For `export-columns.ts` one sentence: "a fault there goes under `For the chain session:` with its proof, and the verdict is `does not ship` until it is closed".

### Low

**5. S27: the sentence on paper is not true in every case.** `TAS5S27.md`, "Amounts the screen converts". "The screen can also show them converted" is wrong without a default company: `ConvertGate` and `MoneyValue` then convert nothing, so "the line is true without one too" does not hold. With all amounts in the base currency, or none with a rate, there is nothing converted on the screen either. As a notice it is enough (every place that converts is named: `figure`, `chart`, `list` totals, `board` sums, `detail`; list cells and cards pass `converted={false}`), but make it conditional, then it is always true: "Amounts in this copy stand in their own currencies. Where the screen shows an amount converted into another currency, this copy does not." Two small ones: for `board` say "a `sumFieldId` of type `money`" and for `list` "a `sum` or `avg` of such a column" (a `count` is never converted); and the DECISIONS line "nothing is missing from it" is wrong for a chart of more than four currencies, whose others are only named: "every amount it prints is in its own currency".

**6. S20: nothing holds the entry of `test:e2e` that the brief forbids to touch,** and the floor check drops that line whatever it says, also "3 failed". Add a check that the entry `test:e2e` in `docs/acceptance/suites.json` is the one of the commit of S28 (as the check beside it does for `tools/accept/suites.json`). `HOWTO.md` asks a track with a browser test to raise `minPassed` of `test:e2e` too; that is owed until a whole run ends in time: one line under `For the chain session:`.

**7. S20: red above 90 s, but the board gives one track 60 s** (orders 124, 132: 74 s were granted once, by the keeper). 90 is less than the old 120, so nothing gets looser. Still say: "above 60 s: the seconds under `For the chain session:`, the keeper has to grant them".

**8. S18: a wrong statement about the router.** "While a link is being followed `router.state.location` is still the page before": in the installed `@tanstack/router-core` 1.172.0 `loadClientRoute` sets `stores.location` to the new address before any `beforeLoad` runs. `latestLocation` gives the same value there, so nothing breaks; strike the reason, or the builder looks for a race that is not there. The listener's early return on `/login` has to stay as it is.

**9. S18: only words hold "one new function, nothing that is there" in `next-path.ts`.** It is main's rule for sign-in. Add S28's pattern: no removed line in `git diff -U0 $b -- apps/client/src/next-path.ts`.

**10. S20: `pnpm test:second-factor` also starts from `tools/e2e/reset.mjs` and works on `globex`,** and GitHub's `e2e` waits for it, but the list of S20 leaves it out. By reading I expect no change (`inside()` looks at the address only). Run it once in S20, or name it as not run.

**11. S16r: the line for part 60.** A new line that names `TBLK12` needs `"added": "TAS5"` (`docs/design/part-60.md` 4.10), else the check is red at the merge. The DECISIONS line and the report should also name order 132 as the rule that allows "not run whole locally": `autobuild/CHAIN.md` ("A track is finished when") still says that `pnpm test:e2e` exits 0.

**12. S28: two texts promise more than is checked.** `CHANGES.md` says only added lines are allowed in `entries.test.ts`; the check looks at `screens-shared.ts` alone, and rightly, as most expected rows of the test must change. Say so in the message of the check, and let the reviewer read that diff: every old row keeps its entries and gains only `shared`.

### The eight questions

1. **Browser suite.** Allowed by main: order 132 says word for word that GitHub's `e2e` and the own specs are the proof and that the row reads "not run whole locally"; `CHAIN.md` line 241 names parts as the way, `HOWTO.md` line 1359 the command. 1,800 s are GitHub's 30 minutes. That the whole suite cannot pass here is true: main's newest run (20:20) also stopped at 2,400 s, after 220 passed. No limit is raised, no test left out; the only weakening is finding 1. "Not run whole locally" stands in S20, S16r, SPEC and as a check. The parts are not timed here (about 2,400 s and more in all), and `CHANGES.md` says so.
2. **`globex`.** No test and no KPI changes. The specs on `globex` check names in Settings with `toContain`, `not.toContain` or one exact link (`org-units`, `builder-gates`); `smoke` compares eight keys, none ours; K6 and the pictures use `acme` and `gallery`; the rehearsals do not use this database. Every member there gets "Settings" in the menu; no spec on `globex` denies it.
3. **`/login?next=`.** `safeNext` refuses other hosts, `//`, `\`, control characters, anything outside ASCII, more than 512 characters, the sign-in pages and `/api` also when encoded. An encoded `%2F%2F` or `%5C` stays a path of this host, and the router blocks such an address once more. The second factor carries `next` both ways, sign-up comes back to its own page, the server's `/api/sso/start` has the same rule. Lost from the old brief: only the app host (finding 3).
4. **Amounts.** Finding 5. Enough as a notice, with the conditional sentence.
5. **The entry.** Right place, icon known, order 99 between `voice` 98 and `device` 100, floor 36 = 34 + 2 is exact. The check on `packages/server` can be red and can be green (an import and a call are additions).
6. **Blocks first.** Allowed by the rule's own words: rule 17, last sentence ("Until a track of part 60 is in `main`, what needs its pieces is built as the brief says and gets that line too") and R-B of part 60 for S19 and S28; for S18 rung 4 (the frame of somebody else's screen, cut for each viewer; what stands in it is blocks). Nothing has to be a block now, nothing has to wait.
7. **S14r.** 5.8, `sharedGet` `never`, `account_not_open`, the card and the exported columns are all named, for the builder and for the reviewer. Fable stays with that one review, under 70 percent, as orders 871, 874 and 877 say; `models` and every other step hold none. Gap: finding 4.
8. **Lists and checks.** All paths in `protect` exist; no file a step owns is protected, but for finding 4. `covers`, order and models are unchanged. No check can never be green. Too weak: findings 1, 6 and 9. No step is too big.

### Second look

Only at the corrections named in `CHANGES.md`, "After the review". Repository at 28d082bc7b, nothing changed there. The new checks of S16r, S14r, S18 and S20 were run on copies and made-up output in a scratch folder, deleted since; no test, browser suite or gate was run.

**Verdict: take over.** All twelve findings are solved. One new, low point (A); it bites only when `main` is merged between S28 and S20.

- **S16r, the sum.** 218 passed is green; 217, one skipped and a missing part are red. The parts remove their old file first and keep the exit code; `[WebServer]` lines are not counted. The limit is the house floor (217), not the number of tests that exist (about 230 by count of the files), so a dozen missing tests would not show here; `tools/test/e2e-shards.test.ts` in `verify` holds that the parts are the whole suite. Enough.
- **S14r, the two files.** Green with nothing changed and with changes in `rules.test.ts` and `card.test.ts`; red for a third file, for a new file in a new folder, and still red for a third file after a commit of S14r. The protected list is every other entry of the folder. "Only the cases of our four procedures" stays a matter for the reviewer: the check sees files, not cases. The brief says the same in "Owns", "Rules" and its commands.
- **S20, the newest `test:a11y` entry.** With the chain session's entry committed before S18, S20 is red until its own later run has at least one passed test more. `minPassed` works whether or not the chain session raises it. Later lines of `kpi.json`, `KPI_LOG.md` or other suites do not matter: the check compares only the entries `test:e2e` and `test:a11y`. The entry must be **committed** before S18 is issued (`docs/acceptance` is protected in S18, S19 and S28); `CHANGES.md` says so.
- **The others** (S18 app host, router and `next-path.ts`; S27; S28; `globex`, second factor, 60 s; order 132 and `"added"`): applied as proposed. The check on `next-path.ts` lets an added import and function through and refuses a changed line. Floor 12 stands in all four steps.

**A. (low) S20: both comparisons take the commit of S28 as their base.** If `main` is merged between S28 and S20 and brings another `test:e2e` entry (main's newest is one) or another number in `tools/accept/suites.json`, the check is red and no work of the builder can mend it (tried for the entry: red). If it brings a `test:a11y` entry with more tests, that entry alone would satisfy the comparison of entries.
Correction, in both checks: `b=$(git log -1 --format=%H --invert-grep --grep='^TAS5S20: ')`, the base S14r, S18 and S28 already use. Or: merge nothing from `main` between S28 and S20.


**TAS5S14r** was reviewed on Fable at high on 29 December 2026 (the account's Fable usage stood at 58 percent): `Verdict: ships`. Main 5067f0a71 (documents) was merged before that review; `models` and `review` are back on Opus.

**TAS5S16r**, 29 December 2026: the check `pnpm verify` ran into its 3,600 s (no test failed; it takes 69 to 93 minutes here). It is now seven checks, the same phases and tests as GitHub runs them: typecheck, lint, check and four parts of the tests. No limit raised, nothing left out.
