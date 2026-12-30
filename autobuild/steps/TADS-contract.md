# TADS: what every step shares

Written by the planning agent. Every brief lists this file under "Read". Order when texts disagree:
the merged code; then `autobuild/specs/part-41/NOTES.md` section 8, "From the running tracks"; then
`autobuild/SPEC.md`; then `docs/design/part-41.md`. A brief that says "differs from the spec" has settled
the point: follow the brief. `node autobuild/steps/tads-checks.mjs req Q41.1151 …` prints requirements from
the spec; read the ones your brief names in full, not the whole file.

## 1. The gate, and what you run

A full `pnpm verify` takes about **3,650 s** on this container (TADSS01, 25 December 2026; 1,150 to 1,900 s before), longer than a gate may (1,000 s;
`autobuild/CHAIN_C.md`, difference 8). So the gate of a step runs the step's own checks, then
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for proof of one full run of exactly this code.
**Since 30 December 2026 (order 1031) that run is the session's, not the builder's.** This wins over every brief, also over one that still says `save` "builder only" (TADSS10d).

**The builder** starts `pg_ctlcluster 16 main start`, runs the step's own checks, the three `--only` phases and every test file it touched or added, the last ones **in all node projects** (`pnpm test <files>` or `tads-checks.mjs tests <files>`; never `--project node` alone, which leaves out the files of the
other node projects). It neither starts nor waits for a full run. Its report says `STATUS: DONE` when everything else holds, with the line `Full run: left to the session` at the start of a line.

**The session** makes the full run between the builder's end and the gate, in one of two ways. Both write `autobuild/reports/<step id>.verify.json` (never edit it) and put `Verify: exit 0 in <s> s (…)` where the builder's line stood. A change of code after it makes it void (`verified` fails); a change of a document does not.

- **Here:** `mkdir -p .tmp; nohup flock .tmp/machine.lock node autobuild/steps/tads-checks.mjs save <step id> > .tmp/save.log 2>&1 &`
  (the lock keeps the short runs of a second lane out while the full run goes); wait in calls of under ten minutes.
- **By GitHub:** the step's work is committed and pushed first, on a branch with an open pull request to `main` (GitHub runs nothing else). In this order:
  1. The builder has ended with its report; the gate is not started. `git status` shows the step's files alone. Do not touch `autobuild/state.json`; it is committed as it stands.
  2. `git add -A && git commit -m "<step id>: <title of the step>"` (with the closing lines), `git push`, `sha=$(git rev-parse HEAD)`. The first line begins with the step id.
  3. Push nothing more until the run has ended: a second push cancels its browser parts. A pull request in conflict with `main` gets no run at all: then the run is made here.
  4. `node autobuild/steps/tads-checks.mjs github <step id> $sha`: again until it no longer says `has not ended`. It asks for every job of `ci.yml` (static, all parts of tests and browser, second-factor, e2e, verify), ended and green, the newest run of each, and for the same code here as in that commit.
  5. Only then `node autobuild/ab.mjs gate --wait 90`. It makes its own commit on top (state, report, record).
  6. Red: the builder repairs it, new commit, new push, new `sha`, from 2. A step that ends **blocked** after such a commit leaves its work on the branch (`ab.mjs` parks only what is not committed): `git revert` it, and say so in the hand-over.
- What an early commit changes for `ab.mjs`: nothing. "No work" is asked only when there is no report; `base` is the commit at the issue and `built` that of the gate, so the reviewer's `git diff base built` holds the early commit too. For that reason merge `main` never between the issue and the gate. `only`, `scope`, `free` and the hash
  of `verified` read commits and working tree together.
- GitHub tests the branch **merged with `main`**, not the branch alone. A red there that comes from `main` is still a red.
- A known red (below) never counts as green, here or there.

- **Before every full run the local databases are made anew** (section 5; order 165 of 24 December 2026): `erp_test` grows with every run
  and slows the tests that read every tenant's rows. Never while another test run or server of this checkout is up.
- A test closes the connections it opens when it ends, not when the file ends: the server has 100 for all files (TADS-F5).
- A run with a failing test is not `exit 0`. A failing test of this track is fixed at its cause. A test the track
  does not touch: run that file alone; when it passes alone, write it at the end of `autobuild/FINDINGS.md` (id
  `TADS-F<n>`, file, test, how many runs) and in the report, and make the full run again (at GitHub: the failed jobs again). A step never closes on a red run.
- A full run has the container to itself: no second test run, server or browser beside it. One step is built at a time.
- **Slow commands side by side** (chain C, 23 December 2026). Every test and check still runs, as often as before; only the waiting gets
  shorter. Commands that do not depend on each other go into one call, each with its own log and exit code:
  `node autobuild/steps/phases.mjs` runs the three `--only` phases side by side (80 s); it is what the gate runs. Long test folders are split into two runs that share no file, at most two test runs at once (four
  CPUs); test files that build their own scratch database, or watch time limits, go in one of the two, not in both. Look at every exit
  code. A script you write to check or measure ends in about a minute, unless a reliable answer needs longer. Never beside a full run.
  When a run fails under this load on a time limit, run that file alone before you call it a failure or a pass.
- **The long proofs** (KAD1, KAD2, KAD3, KAD11, KAD12) run through `node autobuild/steps/tads-checks.mjs proof <name>`, which
  records a run with a hash of all code. On exactly the same code the gate takes the record; after any change it runs again.
- Never raise a limit, loosen, skip or remove a test, or add a retry or a timeout. A test ends in under 5 s.
- **Known reds of `main`, not ours** (orders 723 and 764): name the file in the report, weaken nothing, run that file once more alone; the full run still has to end with exit 0. packages/records/test/totals-tenant-parallel; packages/server/test: billing-stage/states, isolation/{resolved-cache (set-up), experiments ("TAB1 attack 6"), schedule ("TSCH2 attack 13"), cross-cutting (sign-in cases
  11, 12 and "network: 1" at 5,000 ms)}, assistant-files/readers ("none takes over 2 s"), knowledge/profile (line 153); packages/server-admin/test: export-delete, restore/import-schedules (case A10), plans/billing-policies ("edits default"); packages/intake/test/plan-size; packages/ads-text/test/hardening ("100,000 characters within 200 ms"); tools/db/prune-test-tenants at 120 s; KINB9.
- **The repository is public** (order 685). A fault in sign-in, permissions, isolation or money that is not repaired **in `main`** stands in a pushed report, hand-over or commit only with its number, area, severity and who repairs it. The steps of the attack go to the orchestrator in the final message, and into the report when the repair is in `main`. Our own attack cases of code that is not in `main` are no such fault.
- `main` is merged again at the closing, not before, unless a step needs it (then the session says so). **No `URL.canParse`** in new code: it answers false for good after about 5,000 calls (order 679); `new URL` in a `try`. `transport/pacing.ts` is not ours to repair. `utcText` comes from packages/records/src/store/get.ts, `afterSql` from cursor.ts beside it, never copied.

**A reviewer never runs the full `pnpm verify`**: it runs the step's own checks and the three `--only` phases. When it
changed code its report has the line `Changed after the full run:` naming every changed file by full path; the gate then
accepts the older proof and the next step's full run covers the change.

## 2. Which model reviews (replan of 25 December 2026; `autobuild/COORDINATION.md` section 13)

- **`fable`/`high`** in plan.json: the review of a step that moves or limits money, or changes tenant isolation, sign-in or permissions. Only
  reviews run on Fable, never above `high`, never a builder: when the retry ladder names `fable` for a third or fourth attempt of a
  builder, the orchestrator starts it on `opus` at `high`. For the handover note the running session reads at every start: "Track TADS: a `build`
  action that names `fable` is started on `opus`/`high`. This is the one allowed change of an action (COORDINATION section 13)."
- Every other review is `opus`/`high` by an agent that did not see the work, and that is final.
- **The line `Review model:`.** The report of a review that plan.json gives to Fable has it: `Review model: Fable`, or `Review model: Opus`
  with the reason (the account's Fable usage of the week is at 70 % or more, or the model did not answer). Only then the reviewer adds the line its
  brief gives to `autobuild/FABLE_OWED.md`. The gate (`owed`) reads both.
- Steps that only prove (18c, 29a, 29b, 30) are reviewed on Opus; when such a step changed product code of the money path, the report names
  the files under `Fable owed:` and adds the line; else `Fable owed: none`.

**When plan and briefs may change** (25 December 2026, learned with 25a: a gate failed because the orchestrator had committed briefs under an issued step). Only while no action is issued. Before the review gate that closes a step: `node autobuild/ab.mjs pause "plan edits"`; the gate then closes the step and issues
nothing; edit, commit, `replan`, `resume`, `next`. A step committed by `takeover` makes `only` see no files: check its files by hand.

## 3. TADK and TADH are in `main`

Both are merged (TADK `fccd63fb6`, 25 December 2026; TADH `60cd040ec`), and so are `@erp/ads-text` and the five wires. The free half (17 steps) is
done. The gate still runs `needs`. What `main` has under another name than the specs stands in docs/DECISIONS.md ("TADS: names that differ
from the specs", TADSS01) and in autobuild/PLAN_REVIEW.md, "Replan of 25 December 2026"; the merged code wins over a brief.
`main` 4117a9995 was merged on 29 December 2026 (autobuild/reports/TADS-merge-main-2.md and its review).
`main` 37dc321c4c was merged on 30 December 2026 and **brought TADY**: `advertising/funds/` is here, with its port registered at the start of both apps and the worker (section 17).
Not in `main`: what TADY did not build (`FundsViewPort` and `chargeRefusal`, chain E's; section 17, 4), TADM, TADI, TADR, TINT, every binding (of TADL2's the pure rules alone are there, `platforms/linkedin/`).
- Never edited by any step: `packages/ads*/**` (except the files TADSS02c and TADSS02d name; `tads-checks.mjs only <step>` holds each to its own), `advertising/transport/**` (except `wire-types.ts` in TADSS07b, and the files TADSS07e names),
  `advertising/funds/**` (except the files TADSS22e and 22f name), `packages/server/src/advertising/platforms/**` and `packages/server/test/advertising/platforms/**` (TADL2's, in `main`), `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts`,
  `templates/crm/**`, `tools/checks/**`, `docs/design/**`, `docs/plan/**`, `autobuild/specs/**`, an applied migration of
  another track. A need there: `STATUS: BLOCKED` with the exact need.

## 4. Rules of the track

- **No call to an advertising platform or to Stripe, no real credential, nothing that spends money, no screen, no browser
  test, no feature key switched on, no deploy.** The screens are built by TADU1 and TADU2 (section 9); no row goes into
  `autobuild/UI_DEFERRED.md`. `docs/OPEN_QUESTIONS.md`, `docs/REQUIREMENTS.md` and `docs/plan/` are edited by no step.
- **Size.** Aim at about 770 changed lines without tests. More is no failure: finish, report `STATUS: DONE` and write the size
  (`Size: <code> + <tests>`). Only a step that would pass about 1,500 lines with tests **and** has a clean cut is reported
  `STATUS: BLOCKED` with the cut, its first half built whole. Table-driven tests keep it small. Never cut a rule to fit.
- **Folder.** Paths without a folder are below `packages/server/src/advertising/`; tests below
  `packages/server/test/advertising/`. `T` is `pnpm test packages/server/test/advertising`.
- **Money** is whole minor units (`bigint` in the database, a safe integer in code, `BigInt` in the arithmetic) with a
  currency. What limits spending rounds against us: costs and rates up, allowed budgets down. **A day** is `YYYY-MM-DD`
  in the account's zone, **a month** `YYYY-MM`. Every function that decides takes `now`; only `core/clock.ts` reads
  the clock.
- **Writes** only through `commitChange`, one audit row per change of state, never a token, a platform's message or another
  tenant's name in it. `commitChange` wants at least one event: where the spec names none, use
  `advertising.<subject>.changed` with ids and codes only (nothing listens; the dispatcher settles it).
- **Ids** from `newId()`. An id from outside (input, payload, plan) is looked up in this tenant's rows before use; another
  tenant's id reads as "not found".
- **`commitChange`, a claim or a definer function is never called while a request to a platform is open, and no request while
  a transaction is open.**
- **No suite of ours in the acceptance core** (order 764: it is full): a new suite has its own command and reading and stands in the closing report as "not in the acceptance run yet". **No first caller of `writeAdTexts`** (`ads.text`) in product code before the keeper's monthly AI quota is in `main`.
- **Use what exists** (builder rules 14 and 15): the brief names it. The report has the line `Rule 14:` with what was used
  or looked for. No new package is expected in this track.
- Test tenants: `createTestTenant`, `purgeTenant`, `withConn`, `grantTenantFeature` of `@erp/db/testing`; a file cleans
  what it made and counts only its own rows (`docs/HOWTO.md`, "Write a test that runs beside the whole suite").
- **Attack cases.** Each case of `test/advertising/attacks/*.json` names the step that runs it. The gate runs
  `attacks --step <step id>`: every case with your id must be called as `attackCase('<id>')` (that literal form) in a test. Find yours
  first: `grep -n '"step": "<step id>"' packages/server/test/advertising/attacks/*.json`. A case your step really cannot run gets a
  later step as its `step`, with a line in docs/DECISIONS.md: one whose checks have `attacks --step` and that stands no later
  than TADSS28, never one that is built already.
- **A new attack case.** The files of TADSS02a are closed as a step, not as files: a step whose brief asks for one more case (or that
  finds a hole) adds it itself, before its code, to the file of the group, with the next free number and its own id as `step`, and
  runs it. If it belongs to an item of the table in `cases.test.ts`, add it there. No existing case is changed or removed, but A2-4
  by TADSS10a and A4-20 by TADSS24b (their briefs say why). **A step that was cut in two** (09a/09c, 10b/10c, 11b/11c, 14/14b, 15d/15c, 16/16b, 17/17b, 22c/22d, 23/23b): a
  case that names the first and can only run in the second gets the second as its `step`, set by the first, with a DECISIONS line.
- **The tenant's lock** is `lockSettings(tx)` of `core/settings.ts` (TADSS12a), always the first; then `ads_months`, `ads_funding`,
  `finder_shares`, limits, accounts, changes, objects. The share of lead finding is read only through `budgetTotal`.
  The hand-over of part 39 is `autobuild/specs/part-39/HANDOVER.md` in `main`.
- **A database of its own.** All test files share `erp_test`. A test file that commits a change to `platform.ads_platforms`
  (stop, seal, breaker, ceiling), depends on the sum of all exposure, counts failures of a platform, calls `ads_due_tenants`, or runs
  simulated days works in a scratch database made with `createFromScratchTemplate` (`@erp/db/testing`): once per file, in
  `beforeAll` with that hook's own time limit, dropped in `afterAll`. Patterns: `packages/db/test/dated/scratch.ts`,
  `packages/server-admin/test/staff-roles/scratch.ts`; for tests of the server after the merge `sim/world.ts` (TADSS08a). Nothing in
  `erp_test` is "put back afterwards": another file reads it in between.
- **A test file that changes process-wide things** (mocks a module, stubs or writes the environment, moves the clock, fills a registry or a seam) starts with `vi.hoisted(() => vi.resetModules())` and undoes everything in `afterAll`, `vi.resetModules()` last: copy the block of
  `packages/server/test/advertising/linear.test.ts`; one that writes `process.env` also takes the copy `envBefore` and calls `restoreProcessEnv(envBefore)` (`vitest.config.ts`, `FRESH_MODULE_REASONS`). No gate wants it, but without it the file gets a process of its own and costs about two seconds more.
- **The count baseline** (`tools/test/count-baseline.json`) is written anew by every step that adds, renames or moves tests, **before** the full run, because the file counts as code: run the test files you added or changed with vitest's JSON reporter and put their entries in place, in the form `node tools/test/count.mjs --write` gives. After the full run
  `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` (`docs/HOWTO.md`, "Keep pnpm verify under its limit") shows that nothing is missing or skipped more; a name that is gone is named in the report with its reason. After a run of GitHub there is no `.tmp/verify`: the builder then makes the comparison for the files it touched, and the next full run here makes the whole one.
- **Time in tests of the platform functions.** They refuse a time more than 5 minutes from the real one. Outside a scratch database with
  the row of `platform.ads_test_clock` keep `now` real and move the stored times back as the migrator.
- **Runs that `ads_due` asks for**: put wakes, begin takes, done moves later. `ads_due_begin` is the first act of a run, before it
  reads anything; `ads_due_done` the last (TADSS05a).
- **Two lists every step keeps** (review of TADSS00). A new `for update` stands in `LISTED` of `test/advertising/locks.test.ts`, a new table in its `ORDER`,
  and every new path that locks or writes two of the tables has a case there, also when it locks by an update alone. A new statement over many rows
  has a case in `linear.test.ts`; it joins nothing row by row: what it needs is read into an array or a hashed `in`.
- **Killing a process in a test.** A child that starts `tsx` takes 4 to 5 seconds under load, the limit of a whole test. Start it once in
  `beforeAll` and only kill and check in the case; or, where the brief says "a stop" or "a fault seam", throw at a seam in the
  same process and end the database connection.
- **Room for later tracks.** TADM, TADP, TADA, TADI and TADV will add a call or a line in claim, record, journal, send, steps, read-back,
  figures, plan preview and launch, budget, identity, platform states, sweep, account life and `limits/guard-input.ts`. Keep each
  of these one function with one clear place where it decides, its input one object. Build nothing for them: no hook, no option.
- `docs/DECISIONS.md`: a choice of yours is one line `- <step id>: …` at the end, under
  `## Final build, track TADS` (add the heading once). `autobuild/`: only your report, `FINDINGS.md`, and what section 2 says.
- A frozen file (`packages/*/test/contract/**`, `docs/contracts/**`) is not expected to change. If one must:
  `docs/HOWTO.md`, "How to change a frozen contract", the clause and reason in `docs/DECISIONS.md`, and the reviewer lists
  the full path.

## 5. The local database and the shared lists

- `pnpm db:migrate` and `pnpm db:migrate --target test` bring the local databases up. A migration applied once
  refuses a changed file (`MigrationChangedError`). **Until the track is merged, a mistake in one of our own migrations 4110
  to 4119 is corrected in the file itself**, then the local databases are rebuilt: drop every database listed in
  `tools/db/lib.mjs` under `databases` (13 since the merge of 29 December 2026; the list counts, not the number), `pnpm db:setup`, both `db:migrate` commands, then
  `pnpm test tools/seed/platform.test.ts` once before any other test.
- **Our numbers:** 4110 to 4114 tenant, 4115, 4117, 4119 platform (applied by the free half); 4116 **tenant** (TADSS04b); **4177 platform (TADSS05d), no longer 4118**: TADY's 4173 writes the same check anew
  and runs after 4118 in every new database, so our codes would be gone (section 17). 4177 is free by board order 446; the chain session names it on the board before 05d is issued. As a **tenant** migration 4118 is TADSS22e's (the kinds `country_fee` and `fee_back`; it runs after TADY's 4105 to 4109). `advertising.manage` came with `main` (3901), so 4116 is no longer a permission. A further need of the
  database goes into an unmerged file of ours (above), never into another number.
- **One step at a time** in this track: the tool keeps one current step, and a full run needs the machine.
- The shared lists: `packages/db/src/{tenant-tables,contract,platform-api,index}.ts`, `packages/db/src/schema/*.ts`,
  `packages/db/test/{tenant-rows.ts,tenant-tables.test.ts,client-role.extras.json}`,
  `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/{client-functions,platform-api}.test.ts`,
  `packages/server-admin/src/{lifecycle/{delete,export-columns}.ts,restore/outside.ts}`, `packages/server/test/export/export-secrets.test.ts`, `tools/test/count-baseline.json`,
  `packages/server/test/jobs/accounts.test.ts`, `packages/i18n/locales/*.json`, `docs/DECISIONS.md`. Other tracks
  add lines there too: add yours at the end of the list they belong to, change nothing else.
- **What a customer gets of a new table or column** (part 11's export; `packages/server/test/export/export-secrets.test.ts` is red without it). Every new tenant table and column gets its line in `TENANT_COLUMNS` of `export-columns.ts`, or in
  `COLUMNS_LEFT_OUT` with a reason; an id of staff gets a line in `REPLACED_VALUES`. A name that matches `SUSPECT` of that test, and every column left out whose name does not, is decided in the test's two lists. A table whose title in `tenant-tables.test.ts` holds a count renames
  that test, so the baseline gets the new name. A table of kind `keep` needs no entry in `restore/versions.ts`. These files are in "Owns" of every step that adds a table or a column.
- **Six columns that go to the customer have no writer yet**: `ads_changes.error`, `.guard`, `.before`, `ads_objects.data`, `ads_accounts.resume_plan`, `ads_assets.label`. A platform's own words (but for the label of a place, section 15) and raw answers belong in `error_message`, `noted` or `steps`, which are left out. A step that
  needs them in one of the six moves that column to `COLUMNS_LEFT_OUT` and raises `EXPORT_RULE`.
- **A tenant procedure that is mounted needs its row** in `packages/server/src/assistant/rules/` (check `assistant-actions`; `docs/HOWTO.md`, "Tell the assistant about a new procedure"): one file for the group `advertising`, one import in its `index.ts`. A file that reads record events calls `registerRecordReaction` and is imported by `assistant/index.ts`.
- **A schedule needs its line** (check `automations-registered`, in `main` since 30 December 2026): each step that calls `defineSchedule` (23, 24a, 24b, 27) adds the schedule's name to `schedules` of `packages/server/src/automations/exceptions.json`, in one entry of ours with a reason of at least 20 characters that says what it decides. The name is a string or an exported constant, never built. A file that names
  `askModel`, `askText`, `runModelSteps` or `inboxModelTurn` needs a line under `callers`. The check `neutral-words` refuses words of one industry in code and texts (`docs/HOWTO.md`, "When `neutral-words` is red").
- **Also shared between steps of this track**: `packages/server/test/advertising/{locks,linear}.test.ts`, `test/advertising/attacks/*.json`,
  `packages/server/test/isolation-jobs/advertising-tads.ts`, `packages/server/src/advertising/jobs.ts`. When two steps were prepared side by side, the
  second runs these tests again after the two are joined.

## 6. The report

Line 1 `STATUS: DONE` or `STATUS: BLOCKED`; then each "Done when" item with command and result; `Verify: exit 0 in …`;
`Rule 14:`; `Deviations:`; `Provides:` (exported names with their signatures, for the next builders); `Skipped:`.
**A label and its answer stand on the same line**: the gate reads one line, and `Provides:` or `Left out:` with its list only below it
fails (it cost TADSS02a an attempt). More lines may follow.

## 7. Part A: what the core carries for the five bindings

`autobuild/steps/TADS-part-a.md` holds Q41.1519 with its types and eleven points, table A1, and what LinkedIn, Meta and TikTok need of
the core, word for word. **The contract of a binding is Q41.1103 of the spec plus Q41.1519; Q41.1103 alone is out of date.** These
steps build it, and each brief names its interfaces under "Read":

| Interface | Built by |
| --- | --- |
| all types, `refuse`, `pauseAfterFailedCheck`, `tieConversion` | TADSS07b |
| keys by object, `doneFor`, `fineWhen` with `transient`; `raises`, `name`, LinkedIn's exception | TADSS09a; 09c |
| `findPlace`, `asset`, the facts | TADSS09b |
| one source for each id, `namedAs`, a report id; `objects` at the door | TADSS10a; 10b |
| `onError`; `waitWhen`, `confirm`, `whenFine`, `carry`, `idsOf`, refusals of our own | TADSS10b; 10c |
| the identity's route at three platforms; `identityRefusal`, `identityNames` | TADSS11a; 11c |
| a campaign's end day, LinkedIn's empty group; `shareLeft` | TADSS13; 13b |
| budgets nobody can read, a late second object | TADSS14b |
| `partial` after `open_group`; what waits, `holds: 'account'` | TADSS15d; 15c |
| facts filled, `conflict`; stops between steps, `ErrorVerdict`, failed checks | TADSS16; 16b |
| `readBack`, `markerSettleMinutes`; many requests, objects made differently | TADSS17; 17b |
| the cap from `shareLeft`; what the breaker never counts | TADSS20b; 24a |
| **new on 25 December 2026:** `ObjectId` (an id with its kind), `account` for every change, `places`, `placeFound`, `countrySpend` | types TADSS07b |
| `owned` by kind and id, the task of a lead file (`LeadTaskPort`) | TADSS10d |
| the dated table of platform fees, `mostWithFee`, `splitByCountry` | TADSS07c |
| `places` and `placeFound` filled and stored; recorded with the create | TADSS09b; 15d |
| spending by country read, the platform's fee recorded; the customer's part charged; our percentage on it back; shown | TADSS22d; 22e; 22f; 25d |
| what a change does to spending (`spendEffect` of `@erp/ads`; section 13), given to a binding as `facts.effect` | **TADSS02d**; type 07b, filled 16 |
| a key of its own for a second change of one day (`runnerBasis`; section 12) | TADSS15b, used by 19c, 20a, 20b and 23b |
| the cap of an account (`nextCaps`, `capMayLeave`; section 12) | TADSS13b; claimed 15c, proposed 20b |
| the type of a check in the claim, the money's view, the needs of other tracks | TADSS07d |
| the platform's own answer for a place by its id, a step in doubt, registering, the two seams for tests (section 15) | 07b, 09b, 17, 10b |

A binding that uses none of it behaves as before; a test of TADSS10c proves it for the five simulated wires.

## 8. Changed against the spec: stopping never depends on the billing stage or the plan

Decision of the chain session, 23 December 2026. The point "A feature key switched off while campaigns run" of Q41.1143 says the same since 25 December.
Written for TADY, TADA and TADO too.

**What the code does** (read on `packages/jobs/src/run.ts`, `packages/server/src/middleware/{allowance,stage}.ts`, migration 0641):

| Layer | Asks | Taken away by |
| --- | --- | --- |
| our jobs (`runJob`, and the schedules before it) | the job's feature in `tenant_runtime`: plan and override, for a job that `records` **not** the billing stage, a trial's offer or `readonly_features` | a plan or override without the key. For a job that `waits` the stage and a trial's offer count too (`packages/jobs/src/account.ts`). A closed tenant runs only jobs that `settles`, until its deletion begins to remove rows |
| our procedures | stage first (`lockExempt` passes), then the feature, reduced by a trial's offer and in stage `restricted` by `readonly_features`, but never by a key that a `lockExempt` procedure names | all of these; a tenant that is closed, or whose trial has run out, answers `NOT_FOUND` |
| the door (TADH, TADHS16e) | the keys of platform, account kind and connector | the same; without them only **pauses and removals** leave (no lower budget, cap or end day), and two reads for a purpose the caller names and the door checks: **the read-back of a pause under way**, of that one campaign (TADSS07e), and **the spending figures of an account this workspace holds** (TADSS07e, part 2) |

**Reads without the features** (decided on 23 December 2026, docs/DECISIONS.md, "reads for a workspace that lost the feature"; TADH left it unbuilt, TADSS07e builds it). The door in `main` 4117a9995 lets none out: `closedFor` in `transport/connected.ts` skips the features for `onlyReduces` alone. With that step it lets two reads out, each for **a purpose the caller names and the
door checks**; without a named purpose a read stays refused.
- **The read-back of a pause or removal under way** (`readBackOf`, the id of the change): the door looks it up in `ads_changes` itself: this workspace, this account, this campaign, state `sending` or `unknown`, `open_step` set. So it is sent **before** the step is recorded.
- **The spending figures of an account** (`readsFigures`): by the door's own list of whole requests per platform, levels `account` and `campaign` alone; the account must have its route in `platform.ads_routes` for this row, and Microsoft's poll and download a report of this account under way in `ads_reads`. So `report_id` is stored before the first poll.
- For both: a stopped or unavailable platform stays closed as for a pause, and a connected account's token that has run out is not renewed: then `feature_off`, and the steps keep their way for a door that refuses. Everything else stays in: lists, structure, levels below the campaign, spending by country, discovery, manager calls, audience search. An unpaid, locked or closed workspace keeps its
  plan's features, so all its reads leave.

There is no stage "closing": the stages are `ok`, `past_due`, `restricted`, `shut`.

**What follows**
- Jobs that stop, clear up or record have the feature `core`: `advertising.apply`, `.pause`, `.watch`, `.end-days`,
  `.read-figures`. The claim asks for
  `advertising.core`, the account's keys and the stage (`tenantAllowance`) and lets only a pause or a removal through without them.
  `.read-structure` and the sweep keep `advertising.core`. Without it `.read-figures` reads only unsettled or unbooked days of managed
  accounts, and nothing once the last day is booked.
- `advertising.stop`, `advertising.running` and `accounts.disconnect` have the feature `core` and `lockExempt`. **`advertising.running`** (new) is the read a
  customer needs to stop: state, how many campaigns run, how many are being paused, which accounts we cannot stop, and whether the caller may stop. `status` and
  `budget.get` are gone in stage `restricted` when the policy has `readonly_features` (packages/server/src/middleware/allowance.ts, `applyReadOnly`), and in stage `shut`.
- What must work at every stage **pauses or removes, never lowers**. A lowering that cannot leave becomes a pause.
- A feature lost while campaigns run: the watch stops the tenant (cause `stopped`, reason `feature_off`), at most 3 hours later, tells
  the tenant once (`advertising.stopped`) and staff (`feature_off_running`: from the stop until every pause is confirmed, again each day while one is not).
  **The money received stays in the tenant's funds under the usual refund rules**; TADS books, moves and refunds nothing because of it.
- **It pauses and never removes**, and it is the same `stopIn` as for unpaid. **Having the key back starts nothing**: the way on is the one of `ok` after `restricted`,
  the tenant's own `start`, which asks the terms, the money and every other check anew. **Taken away and given back between two watch runs: nothing is paused**;
  that time is 180, 60 or 15 minutes (`nextCheckMinutes`), and nobody is told, because nobody has looked.
- **The basis of this is in `main`** (read on 25 December 2026): `onlyReduces` in `transport/reduces.ts`, `closedFor(…, reduces)` in `transport/connected.ts`;
  `packages/server/test/advertising/transport/send-wire.test.ts`, "a pause or a removal at every billing stage" (one of its stages is "advertising not in the plan"), and the same in
  `managed.test.ts`. A job of the feature `core` reaches such a tenant (`packages/jobs/src/{run,schedules}.ts` compare the job's own feature).
- **What happens to running ads** (the written rule, Q41.1143): `past_due`: they go on; `restricted`, `shut`: the next watch stops them; closed: `tenants.close` refuses
  while one may run and makes the stop itself; module gone: as above. **There is no state "suspended"**: `platform.tenants.status` is `active` or `closed` (migration 0002); the word
  stands in one comment (3610) and means the billing stage.
- **What was open ends by itself:** pauses are read back, the last days are read, settled and booked, then `advertisingSettled` is true. Without the keys by the two purposes above.
- **The last day to book is TADY's `lastDayOfStop`, for every managed account, also with 0** (section 17, 1), not the day of our own stop. Only then a refund goes back after 7 days instead of 35.
- **For TADY:** so a refund or a deletion waits for the last days as after any stop, no longer. Only when the door refuses a read does it
  wait until staff give the key back; an alarm says so. **A trial that ends unpaid is closed by `billing_advance` in the database, past
  `tenants.close`, and there only jobs that settle run (below):** the watch stops advertising when `close_at` of `billing_state` is less than 48
  hours ahead, so everything but the pauses and the last bookings has at most those 48 hours before the closing.
- **For TADA:** a stop with `feature_off` is a stop like any other: state `stopping`, then `off`; plan nothing.
- **For TADO:** show the reason, and whether days are still open; the override is only for a read that was refused.

**Our jobs, by name** (for the list of another chain's rule in `runJob`, order 652: in a restricted or shut workspace only jobs on a list run). No job here is refused a run by the billing stage; what it may **do** there is decided inside, by `tenantAllowance` at the claim and by the guard: **nothing raises, spends or answers a customer**.

| Job | Feature | `account` | In `restricted`, `shut` | Key off | What it does there |
| --- | --- | --- | --- | --- | --- |
| `advertising.pause` | `core` | **`settles`** | **must run** | runs | sends and confirms pauses |
| `advertising.apply` | `core` | `records` | **must run** | runs | lets only pauses and removals leave; records, reads back what is in doubt, settles what is half done; a raise, a start, a cap and a lower budget wait |
| `advertising.watch` | `core` | `records` | **must run** | runs | makes the stop, puts pauses back that have no job, tells the money's port what it is owed |
| `advertising.read-figures` | `core` | **`settles`** | **must run** | runs, open days of managed accounts alone | the last days are read, settled and booked; else no refund and no deletion ends |
| `advertising.end-days` | `core` | `records` | **must run** | runs | upkeep alone (exact exposure, old rows, lost routes); no end day, no cap |
| `advertising.money` | `core` | `records` | **must run** | runs | takes TADY's three events; starts nothing |
| `advertising.read-structure` | `advertising.core` | `records` | **must run** | no | once and then every 60 minutes under a stop: finds what somebody switched on again |
| `advertising.sweep` | `advertising.core` | `records` | **must run** | no: the watch does its part | makes due what got lost; the lines of `registerSweep` |
| `advertising.month` | `advertising.core` | `waits` | need not | no | the notice of the month |

Two jobs `advertising.*` are **TADY's, not ours** (in `main` since 30 December 2026): `advertising.funds` (feature `advertising.funds`, `records`) and `advertising.funds-closeout` (feature `core`, `settles`). `jobs-account.test.ts` (TADSS24b) knows them by these names and values and asks nothing more of them.

**`account` is in `main`** (`packages/jobs/src/account.ts`, four values: `waits`, `drops`, `records`, `settles`). Each step that defines one of our jobs writes the value of this table at its `defineJob`; the check `job-account` refuses a job without it, and one that waits would let no pause leave. `packages/server/test/jobs/accounts.test.ts` holds the exact lists
of the jobs that wait, drop and settle: `advertising.month` gets its name in the first, the two that settle get a line with their reason in `SETTLES`. `test/advertising/jobs-account.test.ts` (TADSS24b) reads the registry: every job `advertising.*` must be in this table and have its value, else the test is red.
**`advertising.apply` and `advertising.money` also start things**, so they ask the stage themselves: a start and a raise are refused inside in `restricted` and `shut`, a case for each job.

**Two jobs settle in a closed workspace** (replan of 29 December 2026; TADSS19c writes the DECISIONS line; `main`'s list is closed, so each has its reason there and an independent review). A trial that ends unpaid is closed by `billing_advance`, which asks nobody: a pause no platform had confirmed by then would be tried by nobody, the ads would spend on until their end day, and the last days would never be
booked, so no refund and no deletion could end. `advertising.pause` only pauses and `advertising.read-figures` only records what already happened outside: that is what `settles` is for. **Nothing else of ours settles**: apply, watch, money and end days can start, raise or judge, and do nothing in a closed workspace. How it runs there:
- `advertising.pause` goes on by its own `again` while a pause is open. A schedule with `due` never names a closed workspace, so the net for a lost job is a second schedule, `advertising.pause.daily`: once a day, no `due`, `mayWait: true` (as `payments.daily`; TADSS24b). In a closed workspace that run also writes the pause of a campaign of ours
  that may be active and has none (`stopIn`), notes the tenant's stop (reason `closed`) when its state is `starting` or `on` and none is noted, and queues `advertising.read-figures` while a day of a managed account is not booked. In an open one it only gives an open pause its job back.
- **Staff can open a closed workspace again** (`tenants.reopen`, in `main`). So every closing leaves a noted stop, and `tenants.reopen` notes it before it opens when none stands (TADSS24b): nothing of ours starts by itself after it.
- In a closed workspace neither job starts, raises, lowers or creates anything, sends no other change and tells the customer nothing; staff hear by the alarms.
- The 48 hours before `close_at` stay: this is the net below them, not in their place.

**Schedules and a database that sleeps.** Only a `dedicated` database sleeps, and it holds one workspace. A schedule without `mayWait` keeps it awake as soon as its job would run for that workspace (`wakingSchedules`); with the feature `core` that is every workspace, every minute, for ever, and each such database is paid for by the hour. `mayWait` alone is no way out for us: on a
database that may sleep it is claimed after a write from outside and once an hour, and our own jobs' writes do not count, so a pause could wait two hours. The feature of the module instead of `core` is none either: a workspace that lost the key would never be stopped. **The rule** (built by TADSS23, used by 24a and by the tracks after us):
- A schedule of ours that runs more often than once a day has `due` where it is about single workspaces, no `mayWait`, and **`wakes: advertisingLive`**: a new optional member of `defineSchedule`, `wakes?: (tenantId: string) => Promise<boolean>`, asked by `wakingSchedules` alone, after `wouldRun`. No for the one workspace: the schedule does not keep the database awake or wake it. A throw counts
  as yes. It changes nothing about which schedules are claimed or whom they name, and nothing for a schedule without it.
- `advertisingLive(tenantId)` is one read by key: `ads_settings.state` is not `off`. So a workspace that starts, runs or stops advertising has its database awake, every minute counts and no bound of section 12 moves; one that never advertised, or has stopped, sleeps as before. There a run is late by an hour at most (the longest sleep), and nothing can spend.
- `due` is asked **after** the claim: the platform away at a tick costs one interval, so a schedule with `due` runs every minute or few, never once a day. It gives jobs to active workspaces only.
- A job that must come again in a minute while something is open goes on by `again` (the queue counts as work, so the database stays awake).
- A loop of our own over tenants or databases uses `sweepLocalTenants`, `localDatabaseIds` and `regionCursor` (check `region-sweeps`; `docs/HOWTO.md`, "Loop over tenants or databases in client code").

## 9. Screens (25 December 2026; replaces the older text here)

This track builds no screen and adds no row to `autobuild/UI_DEFERRED.md` (`autobuild/RULES.md`, rule 16; `docs/REQUIREMENTS.md` section 23). Two
tracks build the eleven screens of design part 41 section 12: **TADU1** the customer's three, **TADU2** the staff's eight. What this track owes
them: the types of its procedures early and complete (TADSS25a), the handlers (TADSS25c, 26a, 26b), the texts of the terms. A screen never needs
a second call that only the server could make. Shell, navigation and tokens belong to TUI01.

## 10. What TADH reported when it was ready (24 December 2026; TADH is in `main`, and TADH-F8 is still open there)

The table to copy for a call through the door: `packages/server/test/advertising/transport/door.test.ts`. The whole list:
`autobuild/archive/TADH/reports/TADHS17.md`, "For the chain session". What binds the steps here:

- **`feature_off` on a pause means NOT stopped** (TADH-F8): a connected account whose token has run out cannot be paused once the plan has
  no advertising, because the refresh asks for the features. Such an account is never reported, stored or counted as paused: the ads go on
  until they are stopped at the platform, it stays in the exposure, and the owner and staff are told so. Pause a connected account before
  or as the plan loses the features. Every step that pauses or shows a pause tests this case.
- A stop is `setStatus` `paused` on a campaign, an ad set or an ad and nothing else in the request: no amount, no end day, no Google
  keyword, no Microsoft insertion order (these keep the feature check).
- **LinkedIn's door is stricter since 29 December 2026**: before any id is compared it refuses an id of fewer than five digits, a list not written as the wire writes it, a `PUT` that is not the tie of a campaign to a conversion rule, and a bare `DELETE` of what is no draft. Ids in your cases have five digits or more, else the door refuses for
  that reason and the case proves nothing. The door gives the two ids of a tie no kind; `owned` says which is the campaign and which the rule.
- `objects` is passed for every request of a managed row, every identity, upload, Microsoft request and Microsoft `Poll`. Never send
  Microsoft `findTargets` or LinkedIn `sendResults` without an element. `sign_in_again` on a managed row means our own credential is dead: staff work.
- `noteRate`: after discovery with `connection:<id>`; never for Meta's limits of one object (613/1487632, 613/4841018); give `retryAfterMs`
  for TikTok 40100. The check of `registerPlatformStop` runs at least twice for one request. A fifth of every platform's rate is
  kept for pauses; TikTok ad creation is 3 a second.
- Unpaid, locked and closed workspaces keep their features today: stopping a start there is work of this track.

## 11. A platform's own fee and tax: the country fee is the customer's, once accepted; everything else is our cost

Decided by the owner on 26 December 2026 (C41-1: "the customer pays the platforms' country fees, as a line of its own"; docs/DECISIONS.md of `main`, board orders 979 and 1103). It replaces "our cost, until the owner answers" (orders 484 to 545). Written on 30 December 2026.

Google and Meta bill a fee by the country in which an ad was **shown**, on top of budget and spending cap; Microsoft and TikTok add a tax by
the **advertiser's address**, which for a managed account is ours. **Do not confuse either with the fee and tax a customer pays us** (`feeMinor`, `feeBp`,
`taxMinor` of TADY and of `budget.get`). Names: `platformFee…` is the whole of what a platform bills on top, for staff alone; **`countryFee…` is the part a customer pays**, and the only one a customer sees.

**The rules.** Each is a test; the letters are the attack cases of TADSS22e.

- **CF1 Never inside the ads' spending** (g). `spendMinor` of `bookSpend`, `notBookedMinor`, `results` and every figure of an ad is what the platform charged for the ads alone. The country fee is an amount and a line of its own: kind `country_fee` in the ledger, one line for each account, day and country.
- **CF2 Only after the acceptance** (a). A customer is charged only when it accepted a version of the terms that holds the sentence. `TERMS_COUNTRY_FEES: number | null` in `core/terms.ts` is the first number of the terms that holds it; `holdsCountryFees(version)` is true when it is not null and the number before the dot is not lower. `startAdvertising` (19d), the one place where terms are accepted, sets
  **`ads_settings.country_fees_at`** (4116) to `now` in the transaction that stores such a version, **only when it is null**: later versions, a stop and a new start never move or clear it. It stands beside `terms_at`, which moves with every acceptance and so cannot say it. Who accepted, and which version, is in the audit row. While the constant is null nothing is charged, whatever the column holds.
- **CF3 Never backwards** (b). A day is charged when `day > localDayOf(country_fees_at, <the account's time zone>)`: the day of the acceptance itself is not, in no zone. `day` is the day the ad was served, in the account's zone, as in the figures; neither the day of booking nor the day of a correction counts. One pure function, `countryFeeDay(acceptedAt, timeZone, day)`, asked nowhere else.
- **CF4 Only what the platform names** (d). Charged is a row of `splitByCountry` (07c) with a country and `known: true`, at a rate of kind `country` that is `confirmed`, not `reserveOnly`, and holds on that day. A country without a rate, `known: false`, unassigned spending, a day whose known rows are together more than the account's booked spending (`differs`): nothing is charged, the cost is ours. **`known: true` needs more than a country**: a binding says it only after the live check showed that the platform's fee goes by
  that country **and** that the figure does not hold the fee already (Meta: TADF2-9), else it would be paid twice.
- **CF5 Rounded down for the customer, up for us.** Per account, day and country `floor(spend × ratePpm ÷ 1,000,000)`, `BigInt` inside; the parts are never added before rounding. Our own cost (`fee_minor`) stays rounded up. So the customer never pays more than rate times what was served.
- **CF6 Once** (c). `bookCountryFees(tx, { accountId, day, currency, fees: { country, feeMinor }[], mayRaise })` names the whole day; the ledger's own rows of that account and day say what is booked, and only the difference is written, under the lock of `ads_funding`. A country that is not named any more goes to 0. The same call twice writes nothing.
- **CF7 A figure that changes later** (e). The day is worked out anew from the new figures, with the rate and the acceptance of its own day. Lower: the difference goes back into the prepaid money, in full, however late, and never fills a loss of ours from elsewhere (CF8). Higher: charged up to 35 days after the day (`COUNTRY_FEE_DAYS`, as long as TADY waits for spending), later it is our cost. **A rate that is corrected in our table afterwards** can lower a day that is booked, never raise it: where a day and country has a `customer_rate_ppm`, the lower of that and the table's holds. **A day never costs the customer more than the rate it was first charged at, whatever happened in between**: once set, `customer_rate_ppm` never becomes null and never rises; a country that is gone, `known: false`, `differs` or given back in full leaves the row with `customer_minor` 0 and its rate, so a country that comes back is charged at that rate at most. A country that became another one: the money back first, then the new line, in one transaction.
- **CF8 Never below zero** (f). The ledger never goes below 0: what is not there is `absorbed`, our loss, and a later payment never pays it. **Each line has a loss of its own**: the `absorbed` row of a country fee carries its account, day and country; a fee that falls undoes that loss first and the rest goes to the customer. It never fills the loss of ads or of another line, and money that comes back for ads never fills the loss of a country fee. The rows `fee_back` of a charge have a loss of their own in the same way. What a customer paid for a line is its rows `country_fee` less their own `absorbed`. **The reserve in `shareLeft` stays for every tenant, whoever pays**: `mostWithFee(left, dearest rate of the platform's table)`, whatever places a plan names. What it does not cover is our cost.
- **CF9 Renewal, refund, closing.** A booked country fee lowers `leftMinor` and `receivedMinor` of the port, as a `shared` row does. So a renewal fills up to the wanted budget and never above it; no code of the renewal changes, and nobody is charged a separate payment. A refund pays back what is left after it. It **never waits** for a reading by country: what is not booked when the money goes back is our cost, also when the customer starts and pays again: no day is charged, or charged higher, after a refund that was made later than that day. After a stop, in a closed workspace and in a deletion the same holds, and `advertisingSettled` does not ask for it. Money that
  comes back after the refund (CF7) is in the ledger and goes the way of a lowered spending there: staff pay it back (`funds.refund`). No job of TADY does it by itself, so staff are told: alarm `refund_left` (05d), raised by 22c for a lowered spending and by 22e for a country fee.
- **CF10 Seen before and after.** Before the yes: `countryFees` in `budget.quote` and `budget.get` has the rate of each country at the platforms the workspace may use, and the most that can go of this budget; the total to pay now does not change, because the fee comes out of the prepaid money. Afterwards: `results` has it as lines of its own with country, rate, spending and fee, in no sum with the ads or our fee. Staff see both sums: what the customer paid and what stayed with us (25d).
- **CF11 Who has not accepted goes on as before.** The number of the terms rises with the sentence, and that alone stops nobody: `TERMS_GOES_ON_FROM` (`core/terms.ts`) is the lowest number with which a running workspace goes on. Renewals, later tries, changes of the budget and the ads go on; only a first start and a start after a stop need the present terms (section 14, "Which terms are enough"). Its country fees stay our cost.
- **CF12 The tax by the advertiser's address stays our cost**, for everybody (rates of kind `address`; the owner's answer names the country fees alone; order 1104 asks the rest, default as written).
- **CF13 Our percentage is on the ads only** (order 1108; the safe default until the owner answers). One setting, `OUR_PERCENT_ON: 'ads' | 'all'` in `core/terms.ts`, beside `TERMS_COUNTRY_FEES`, today `'ads'`. `ads`: the prepaid money that ends as country fees carries no percentage of ours. `all`: the percentage stays on everything paid in, as TADY charges it. Both are built and tested; the owner's answer changes the value and which of two prepared sentences stands in the text. **Who may change it: the owner alone, by the reviewed change of the terms.** It is on purpose no
  setting of a workspace, a plan or the staff app, nor in the settings registry: whoever switched it there would charge something else than the customer accepted.
- **CF14 How it comes back** (22f). Our percentage was charged with the prepaid money, before anybody knew what becomes a country fee. So **the percentage that lies on a country fee becomes advertising money again**: kind `fee_back`, `mediaMinor` +x and `feeMinor` -x, a shift inside one paid charge. For each charge: `x = ceil(b × feeBp ÷ (10,000 + feeBp))`, `b` what this charge paid of country fees, `feeBp` its own percentage, **never above what the ledger still holds of its fee**. A charge bears at most the media it still holds: when its money went back by a refund, the country fee lies on the other charges' money and counts there (22f, "What a charge bears"). (Not `b × feeBp`: the x that comes back has its own percentage paid already, and goes back with it when it is refunded.) The total is worked out anew each time
  from the ledger and only the difference is written, in both directions. Example at 15 %: 95.23 of ads, 4.76 of country fee: 0.63 comes back.
- **CF15 A change of the setting never works backwards.** The value is accepted with the terms: `ads_settings.percent_on_all_at` is set when a version is accepted while the value is `all` (only when it is null) and cleared when one is accepted while it is `ads`. A day is `all` only when it is later than the local day of that instant in the account's zone (as CF3); every other day is `ads`, so a day first booked after a change is at most cheaper than what was accepted for it, never dearer. A line of the ledger keeps the value it was first booked with, through every correction. Who does not accept anew keeps what it accepted.

**The switch is off, and how that is seen.** The text a customer accepts is the owner's; the sentence does not exist. Until it does, `TERMS_COUNTRY_FEES` is `null`. Then: no version "holds" it, `country_fees_at` and `percent_on_all_at` are null in every workspace and nothing can set it, the ledger has no row `country_fee` or `fee_back`, `countryFees` is null in every answer, and staff see 0 as the customer's part. `terms.test.ts` holds the two together: the constant is a number exactly when `locales/en.json` has the paragraph `terms.countryFees`, and never higher than
`TERMS_NUMBER`. There is no environment variable and no feature key for it. The same test holds CF13: with `countryFees` stands exactly one of `terms.percentOnAds` and `terms.percentOnAll`, the one of `OUR_PERCENT_ON`, and a number of the terms never has two values (a list in the test, number and value, that only grows: 19d). **Switched on** by one reviewed change after 22e, 22f and 25d are in `main` and TADU1 shows the line: the paragraph with the owner's words, `TERMS_NUMBER` one higher, the constant set to it. The finished proposal of the sentence is in the brief of 19d and goes into `docs/HUMAN_TODO.md`, for the owner (he is a lawyer himself: docs/OPEN_QUESTIONS.md, 26 December 2026). A second thing keeps it at 0 meanwhile: no binding says `known: true` yet, and managed ads run in the United States alone, where no country fee exists.

| Number | Is the platform's fee in it? |
| --- | --- |
| `bookSpend(… spendMinor)`, `notBookedMinor`, `booked_through` | **no** (CF1) |
| `funds.receivedMinor`, `leftMinor`, what a customer is shown as left | lowered by the country fees that are **booked**, by nothing else. The guard, the watchdog and `shareLeft` take nothing off a second time |
| the tenant's ceiling (`ceilingOf`, `budgetTotal`) and the accounts' limits | no: they say what may be planned |
| **`shareLeft`** (TADSS13b) | **the reserve, and only here**: `mostWithFee(left, dearest rate of the platform's table)`, rounded down: 100.00 left at 5 % is 95.23 |
| `set_account_cap.moreMinor` | it **is** `shareLeft`. Nobody, a binding neither, takes the rate off a second time |
| the exposure over all tenants (`ads_exposure_put`) | **yes**: what may still be spent plus the dearest rate on it, rounded up, because the platforms bill us |
| `tenant.ads_platform_fee_days` (TADSS04b, 22d) | the whole fee by country served (`fee_minor`, staff only) and, filled by 22e, the customer's part (`customer_minor`, `customer_rate_ppm`; both null: never charged, ours; 0 with a rate: charged once, and nothing of it is taken now: rounded to nothing, given back or `absorbed`) |
| `tenant.ads_funds`, kind `country_fee` (22e) | the customer's part; less the `absorbed` rows with the same account, day and country it is what was really taken, and that is `customer_minor` |
| `tenant.ads_funds`, kind `fee_back` (22f) | our percentage on that part, back in the prepaid money: raises `leftMinor` and `receivedMinor`, lowers `feeMinor` of the ledger; no country fee and no spending |

What is held back is not lost: it was not booked as spending, so the next cap is worked out from the money that is still there, less what was booked as country fee meanwhile. That is why TADSS20b compares a new cap with what the present one still leaves, not with the whole cap.
Spending whose country is unknown, `known: false` or not assigned counts at the dearest rate **in the reserve and in our cost, never in the customer's line**.
**What this can cost us, said openly:** days between the serving of an ad and the booking of its fee can let the next cap use the reserve of that fee. When the money ends right then, that fee is `absorbed`: at most the rate on the ads of the days whose fee is not booked. The cap rule is not changed for it.
**For whoever reads section 12 anew** (board order 1011): a country fee that is booked lowers the money received **without a refund**. A cap that was raised meanwhile out of the reserve of days whose fee was not booked yet can then be too high for a moment. Section 12 knows only a refund and a counter that began anew as reasons for that ("without a refund nothing else does either"), so this event (and a `fee_back` that is taken back after a dispute) has to be judged
there, as a small refund, and belongs among the events of `cap.test.ts` (13b). 22e makes `end_days` due after each such booking, so that a lowering cap is written before anything has to pause. While the switch is off it cannot happen.
**TADY-F7 (money, ours to repair; `autobuild/FINDINGS.md`) is this section**, closed when 04b, 07c, 13b, 20b, 22c, 22d and 22e are in `main` (22f belongs to our own percentage, not to it). Its wording (the fee inside `spendMinor` and in the ceiling) is not followed: CF1.
**The comparison by hand of staff** (`advertisingFunds.funds.compare`, not `ok` above 1 %) compares an invoice with the ads in the ledger: the sum of `platformFees` (22d) of that month belongs beside it before anybody corrects anything. Never `adjust` the difference into a customer's ledger.
**The guard "United States only" of the bindings stays.** No step here lifts it, nor does the owner's answer; that is the chain session's word once this is in `main`.

## 12. Caps, keys and pauses for money (sixth round, 25 December 2026; one rule, the briefs only point here)

> **Being read anew** by track TADF2 of chain A (board order 1011, 29 December 2026). The result comes as a report on the branch `claude/final-build-tadf2-a`. Until the orchestrator has taken it in here by a reviewed replan this text stands as it is, nobody changes it, and TADSS13b, 15c and 20b are not built.

`limits/cap.ts` (TADSS13b), pure: `nextCaps(facts)` says what to write and what to pause, `capMayLeave(facts, accountId, moreMinor)` is asked by the claim, `capEffect(facts, accountId, moreMinor)` says whether it raises. The rule looks at the **state alone**; what differs between platforms is a **fact the binding states** (`capTraits`, TADSS07b).

**The rule in five lines.** (a) A cap is raised only while the money spent and all that the limits may still let out, of all accounts, is not more than the money received. (b) For that sum counts **every limit that can have been at work at any moment since the newest reading began**. (c) What was spent is **base + counter**; the base is made only when nothing of the account has run for the figures' lag, and may otherwise only rise. (d) **A sign that a
counter began anew: the account is paused**, and no account of the tenant is raised or started, until such a base was made. (e) Too much out there and no cap that helps in time: pause.

**Why nothing too much is let out.** Say *held* of an account = base + the highest limit of (b), with the platform's fee on what is unspent.
1. The platform lets nothing out above its limit, so spent = base + counter is never above *held*.
2. A raise or a start leaves only while the sum of *held*, with itself and every other cap written or under way, is not above the money received; the claim asks this under the tenant's lock. So after it the sum of what is spent and may be spent is not above it either.
3. Nothing else lets *held* fall too early: a lower limit counts only from a reading that began when the old one could not work any more; a lost answer counts both; time alone does nothing; a payment only makes room.
4. The base is exact when made: nothing ran for the lag, so the figures hold everything and the counter stands still. In between it only rises (to figures less counter), which makes *held* larger.
5. Three things break the sum from outside: a refund, a counter that begins anew, and a person who raises or removes a limit at the platform while ads run (it counts from the next reading). Then lowering and the pauses hold (number 5). **What no data show, no rule can know**: a counter that fell and grew past its last value between two readings; it can let out what it lost, until a reading shows the sign.

**Confirmed** is one fact of a platform: is the unit settled in which it takes and gives the limit and the counter? `registerCapUnits(platform, { confirmed })` (TADSS07d), filled by TADR; no filler, a throw or anything but `true`: not confirmed. It is asked at **each** judgement (writing, claim, before each changing step, reading) and never kept. **While it is not confirmed every change of an
account's limit waits, a lower one too, whatever the two numbers say** (Q41.2208, 1): at Meta 23.50 is read as `2350` and 100.00 is written as `100.00`. A reading then gives the figures, and of the counter only the signs "another id" and "lower"; base, counter and limit stay those of the last confirmed one. Pauses, lower budgets and nearer end days leave as always.

*What is known.* Every reading of level `account` first asks the platform for its counter and the limit that stands there (`capCounter`), then for the figures, and is stored as one (`ads_accounts.cap_reading`, 4116). Every judgement stands on the newest complete one. A reading is due: when a lowering cap has been applied for `worksAfterMinutes`, when a paused account with a sign has stood still for `figuresLagMinutes`, at `restartsAt`, and as section 7 and TADSS22b say.
- **Base**: figures less counter, which may be below 0 (staff used the account before it was taken on, or the counter reaches further back than our figures: that spending is not the customer's), at every reading that began when nothing of the account had run for `figuresLagMinutes`, or ever (its pauses read back, no start since). At any other reading the higher of the old base and figures less counter.
- **A sign**: another `counterId`; a counter lower than at the reading before, or a base that rises, by the *smallest* or more. Less than that is a correction, and the figures bring it into the base. *Smallest*: the platform's smallest daily budget. **No sign counts at a reading that makes the base**: at the first cap, when Meta may count anew, nothing has run yet.
- **May leave** = the highest limit of (b) less the counter: the reading's, every one applied, sent or in doubt since it began, and the one each of them replaced, as the step read it there, unless it had been out of work (`worksAfterMinutes` after the cap was **found** applied) before the reading began. In the sum for another account a cap that is written and not sent counts too, while it is not above its share. **No limit there** is `withoutLimit`: `endless` (everything, but nothing
  while none of its campaigns may be active; a start is judged as if one were) or `nothing`. **Leaves** is the same with the newest limit alone.
- **Money left** = received less all that is spent; **share** = `shareLeft` on that; **room** = `mostWithFee` of (money left less what every other account may leave, with the fee on it); **want** = the lower of the two. **The caps fit** when what all accounts may leave, with the fee, is not more than the money left.
- A cap sets **the counter of the reading + `moreMinor`**, never "live counter + more", in the platform's unit, rounded down.

*What is done.*
1. **Under way** is `sending`, `unknown`, or a changing step of it open or recorded, whatever its key (`isCapUnderWay`, corrected by TADSS13b): never cancelled or judged again, only read back and ended, also while not confirmed. **A step that left keeps the facts it left with** (`facts.cap` as of `open_step`): it is read back against that limit and repeated with that limit alone, a raising one only by number 4; if it may not be repeated, the change ends and
   is judged anew. Its end makes `end_days` due. A cap written and not sent stays while the same amount is wanted; else cancelled, `overtaken`.
2. **Lower** (share below what it leaves), written with `share`: when the caps do not fit; when another account is shut and has room only then; for a mere difference once a day. It waits for no reading. Lowering ones first.
3. **Raise** (want above what it leaves, at least the smallest), written with `want`: when the account is shut (leaves less than the smallest); when the money received is another than at the last cap applied or under way; from 5 % on once a day, measured against what it leaves. **No raise and no start (going on is one)** while its platform is not confirmed, while any managed account of the tenant has a sign, while the caps do not fit, while a stop stands, or on a
   cap reading older than `RAISE_READING_MINUTES` (then `figures` is made due and the completed reading asks again; the others' readings need no age: an old one makes the sum higher). At the claim all this is asked again, and whether the cap raises or lowers is asked **then**, not taken from the row: not above `want`, a lowering one not above `share`, else `overtaken`. A cap that meets a stop is `cancelled`, `stopped`; going on makes `end_days` due first.
   Before every start the binding's own check reads limit and counter anew and refuses (`waiting`, `funds`) when none of our caps is at work or more could leave than was judged.
4. **At the platform**, confirmed at that moment, else back to `waiting` with nothing sent: a raising step leaves only when the live counter is the one of the reading (same id, not lower), and never above counter of the reading + `moreMinor`; else `again`, with `figures` due. **A step whose limit is lower than the one that stands there now, read from the same object, always leaves**, also a second one of the same change when the counter fell after the
   first. A limit that stands there already: nothing is sent, `applied`, `nothing_to_do`. At most 8 caps of an account and day are sent (a platform takes 10), at most 4 of them lowering. One the platform refused may be written once more after 60 minutes, alarm `cap_failed`; `end_days` is due then.
5. **Pause**, cause `funds`, reason `cap_full`: **at once, in the very run**, an account with a sign; and, when the caps do not fit and it leaves more than its share, **at once** when it is known that no lowering cap gets through in time (not confirmed, no place left today, refused, in doubt, below `leastLimitMinor`, or `waiting` for whatever reason with a `next_at` later than the moment below), **else `LOWER_WAIT_MINUTES` = 12 after the lowering cap was written**,
   sent or not and whatever holds it. A cap that takes the place of one cancelled as `overtaken` at most 12 minutes ago takes over its beginning (`since`, in `guard`). **The pause ends when number 3 lets it start**: the caps fit, confirmed, no sign; every run asks.

**What it costs.** A counter that only grows: nothing. A sign: the account stands still for about 70 minutes, about 90 when its cap must be lowered first, and a raise or a start of the tenant's other accounts waits those minutes; they go on under the caps they have.

**Who wakes the run at that minute.** While the caps do not fit, `ads_due_done` of `end_days` gets `now` + 1 minute, in the transaction that writes the cap or the pause, and the schedule of `end_days` runs every minute (TADSS23). 12 minutes, one for the schedule, at most two for writing and sending the pause (`interactive`, `safety`): **paused at most 15 minutes after the first lowering cap was written**. A run that dies is asked for again 10 minutes later
(`ads_due_tenants`, 4115): then at most 25. The watch asks the same question in each of its runs (180, 60 or 15 minutes), as the second net. When no job runs at all nothing of ours acts: the limit that stands there, the end days and the budgets hold, and staff see `worker_down`.

| What holds a lowering cap, or loses it | Pause |
| --- | --- |
| not confirmed; no place left today; refused; in doubt; below the least limit; the platform's breaker open; sign-in expired or permission gone (`account`); the plan or the stage lets it not leave (section 8) | at once |
| the least time between two changes (`edit_rate`), or any other wait | at once when `next_at` is later than minute 12, else at minute 12 |
| another change of the account under way; the claim lost its lock; the job of the changes did not run, or died; `again` for whatever reason; the amount changes again and again | at minute 12 |
| no reading, or an old one | nothing waits for it: a lowering needs none. An account without any complete reading was never started |
| a stop of tenant, account or platform | cancelled; the stop pauses by itself, at once, and going on is judged first |
| the seal | nothing leaves, no pause either: as under "When the pause itself cannot be sent" |
| the reason of a later track, a state nobody thought of | number 5 looks at the row's age, not at the reason: at minute 12 |

**When the pause itself cannot be sent** (sign-in expired, platform down): `advertising.pause` tries every minute; `pause_failed` after the third try and then each hour tells **staff** (a managed account's sign-in is ours), and `advertising.running` shows the customer the accounts we cannot stop. **Until it is read back as paused the account counts as running**: with all it may leave, in the sum of the caps, so no other account gets that money, and in `exposureCents`.

**Which protection a managed account has** (chain session, 25 December 2026; design 4.8 and decision 13 stand: a hard limit is a second net and never replaces the guard). `protectionOf(account)`, one function (TADSS13c): `limit_and_guard` (a cap that can be set, or a prepaid balance that can be read), `guard` (**known** to have
none: Google and Microsoft with `capAvailable` false, LinkedIn: guard, end days, watchdog, slow start and exposure ceiling, none of which is ever switched off; no cap is proposed) or `unknown`. Unknown is: `capAvailable` throws or gives no answer; the limit in force or its counter cannot be read; **a platform with a cap that is not confirmed: no first cap can be applied there, so no managed start**; a platform with
the kernel's `hardLimit` `balance` whose balance nobody has said (`registerBalance`, TADSS07d, filled by TADM; not filled is unknown too). **Unknown fails closed**: no start and no raise of a managed account there (`waiting`, `limit_unknown`, asked again after 60 minutes; `status` gives the reason), pauses and lowerings of budgets leave as always. Connected accounts are not asked.
A balance counts for `RAISE_READING_MINUTES` = **60** from the instant it was asked for: one constant, the same for every reading a raise stands on; older, or from the future, it is null. Because nobody reads a balance every hour, the transaction that holds a change asks for a new one (`refresh`), and the new one wakes the change (`balanceRead`). No change is ever
refused for the day because of it.

**The key.** `changeKey` holds account, basis and action, so the same action twice on a day needs another `day` text. `runnerBasis(tx, { accountId, action, day, cause })` (TADSS15b) under the
tenant's lock: of the runner's rows of this account, day, action kind and object it takes **the one with the highest number**. Same action and same cause, and neither `cancelled` nor, for a cap, refused by the platform more than 60 minutes ago: its own text, so the
same key and nothing new. Else `<day>:<n>`, n one above the highest (the plain day is 1), at most 99. `day` is the account's local day.

| Kind that can truly happen twice on a day | `cause` |
| --- | --- |
| `set_account_cap` | `<id of the account's last applied cap, or ->:<the limit that stands there>:<the limit it would set>`: the same proposal has the same text until a cap was applied or somebody changed the limit |
| `set_status` `active`: going on after a stop (19c), after a safety pause (23b) | the id of the pause it ends |
| `set_status` `paused` with the basis `runner` (an ad whose claim is gone, TADA), started again by a person in between | none: written while the object may be active and no pause of it is open or under way |
| `set_end_day`: daily, after a payment, after a refund, and back (20b) | `<from>:<to>:<received>` |
| `set_budget`: the cut after a refusal, undone by a person, needed again (20a) | the id of the refused change |
| `set_status` `removed` with the basis `runner`: a campaign of an account that is left (TADM, `removeLeaving` alone) | the id of the removal; when that one failed or was cancelled a new number, at most 4 a day |

The runner makes no create, keyword or bid. Not by day, so nothing to do: `safety` has its instant `at`, `staff` its request, `undo` its change, `test` its number, `plan` its version. A
`policy` has a day: TADP takes the text from the same function. **No loop:** one follow-up for each refused change, and at most 4 `set_budget` and 4 `set_end_day` of the runner for one object and day; then the pause.

**A pause for money** always goes through `pauseCampaign` or `stopIn`: basis `safety`, cause `funds` (or `limit`, `total`), never `runner`, because only what `safety` paused goes on by itself. **It is never
held back by a key of the same day**; only one that is still open is not written twice. The kernel's list of causes is closed, so what is finer stands in `reason.code`: `last_day` (the plan is over) and
`no_end_day` never end by themselves; `cap_full` ends when the caps fit.

**What must always hold**, tested over sequences of one day (pay, late figure, refund, stop, go on, stop before sending, changed split, two accounts, a cap in doubt that arrived and one that did not, figures behind the counter, a counter that begins anew with the same and with another id, twice, unseen, or is corrected, a counter older than our figures, no limit at the platform, somebody who takes the limit away, a lowering held for each reason of the table above, "confirmed" that goes away between writing,
claim, sending and reading back, and comes again): (1) no raise and no start ever makes that more can leave than there is, but for what a counter lost without any sign; without a refund nothing else does either; (2) after a refund, or a counter that began anew, more may leave **until the lowering caps work or the campaigns are paused, and only then**; (3) an account with room for the smallest daily budget is not shut longer than the
next run, but for a sign, for the day's 8 caps, for a refused one, for a platform that is not confirmed, and for less than one unit of the platform; (4) no pause for money is withheld, and none outlasts its cause; (5) a repeated run writes nothing; (6) no cap leaves while its platform is not confirmed; (7) a repeated step is never higher than the one that left.
**The bounds of (2)**, for a platform that answers. After a refund: a lowering that gets through: the minutes to the next run, claiming and one request, then `worksAfterMinutes`; known that none gets through: the pause, 2 minutes; any other wait: 15 minutes. After a counter that began anew: until a reading shows the sign (the read after a cap in the same change, `restartsAt`, else the next one, at most 180 minutes), then the pause, 2 minutes.
What can leave too much in between is what the limit still allows; the guard's budgets hold all the while. It is no bound on a platform that answers nothing: then the pause is tried every minute, alarm `pause_failed`.

**Tried:** see autobuild/PLAN_REVIEW.md, "Round six".

## 13. What raises and what lowers: one answer, the kernel's

`spendEffect(input: GuardInput, change: Change): 'lowers' | 'raises' | 'neither'` of `@erp/ads` (TADSS02d). `guardChanges` uses the very same function. A caller needs the input that claim, preview and watchdog build
anyway (`buildGuardInput`), nothing of the kernel's inside. **Nobody in `packages/server` works it out again**, and the way through the basis `safety` is not used any more: it answers `not_lowering` for a cap too.

| Action | Answer (each tried on the kernel) |
| --- | --- |
| `set_status` `paused`, `removed`, also of an object nobody finds | `lowers` |
| `set_status` `active` | `raises`; `neither` for an item without cost (an ad, a keyword); not found: `raises` |
| `set_budget`, `set_end_day` | `raises` when higher or later than any the item may have, when the item costs more after it (also a cut that starts a month anew), or when it is not found; else `lowers` |
| `create_campaign` | `neither`; `raises` only when one that may be running already gets dearer by it |
| `set_account_cap`, `set_bid`, `add_negative_keywords`, `create_ad_group`, `create_ad`, `create_keywords`, `create_lead_form` | `neither` |

- `neither` is **not** raising: no fresh copy, no look of the watchdog and no exposure is asked for it. It is not lowering either: a stop holds it, and without the feature it stays in.
- **A cap has the server's word, not the kernel's**: `capEffect` (section 12) says `raises` above what the cap in force leaves, or when that is not known, else `lowers`. The kernel cannot say it: `GuardInput` holds no cap in force and the action only `moreMinor`; and an answer of `lowers` there would let the basis `safety` send a cap, against today's verdict. So the kernel
  stays as it is, and **one** server function, `effectOfChange(input, change, capFacts)` in changes/claim.ts, answers `capEffect` for a cap and `spendEffect` for all the rest. A raised cap is held wherever raises are held (checks of the claim, the watchdog's look), a lowered one never.
- **While the platform is not confirmed (section 12) `capEffect` is `null`, "cannot say", for every cap**, higher or lower, a first one too: the claim itself holds it (`waiting`, `limit_unknown`, asked again after 60 minutes), no check of a later track is needed for that, and number 5 of section 12 pauses at once if money needs it. No text of the platform is compared with one of ours: Meta reads and writes the same field in different units, Google
  reads and writes different fields of different objects.
- The claim asks `effectOfChange` once, with the input it judges on, and keeps the word: `guard.effect` of the row, and `raising` = `effect === 'raises'`. TADSS10c, 16, 20a and a binding (`facts.effect`) read it there. Before the claim nobody
  knows it: a row is written with `raising` true but for a pause or a removal, which means "not judged yet"; nothing decides on it.
- **For a binding** (TADR's `asksForPlaces(change, lowers)`): `lowers` is true for `lowers`, false for the other two, null for `facts.effect` null. Null, the strict side, where nobody judged it, and for a `set_end_day` later than the end day of
  **one** of the campaign's ad groups: the kernel knows the campaign's latest day alone, and that group would be shown again.
- **`lowers` says nothing about the data being sound**: on an account that cannot be read it is the guard's answer of today. The claim (TADSS15c) asks readability by itself.

## 14. Quote, charge and start: one rule

**What it costs.** `quoteBudget` and `setBudget` (TADSS12b) take their facts from one function, `budgetFacts`, with the same rates: a month's frozen rate where `ads_months` has one, else today's, read without storing (only a set
freezes). One pure `judgeBudget` answers refusal and managed part. **Managed part 0** (no managed account, or a budget below the connected limits): nobody is asked, `kind` `none`, `now` with zeros: known. A managed part and nobody
who can quote it: `now` null. The quote may read at the payment service through TADY's port, outside any transaction; it charges and stores nothing.

**The tax before paying.** `packages/server/src/adapters/tax-provider-stripe.ts` cannot give it: each call needs a tenant's own connected account (`taxAccountProblem`: `acct_…`) and that account's registrations, while this invoice is
one of **our** platform account with Stripe's automatic tax. What can: `invoices.createPreview` with `automatic_tax`, the customer and the same two lines with the same tax codes (in the types of the installed stripe 23.2.0; `main` uses
the call without tax in `billing/stripe.ts`). TADY puts it behind `quote` of `FundsViewPort`. It answers: the quote has the tax and the true total. It does not (no address, no answer, port not there): tax and total are null, named in `notKnown`.

**When a charge may leave.** All of these, asked by the server:
1. `chargeRefusal(facts)`, pure, in `limits/budget.ts`, answers null: `terms_changed` (the accepted version is not **enough**: "Which terms are enough" below), `terms_not_ready`, `staff_stop`, `platform_stop` (everything, or every platform the tenant may use), `stage` (not `ok`
   or `past_due`), `not_admin`, `not_started`, `above_wanted` (more than the wanted budget now). `start` uses it for its own refusals, but for `not_started`. Asked under the tenant's lock and once more right before the port. **Exported for every attempt of TADY to take money without a person** (a later try, a renewal): `{ person: false }` leaves `not_admin` out,
   because the person agreed when the charge was made.
2. The call comes from a person and names the amount and **`maxTotalMinor`**: the total with tax the screen showed, or null when it showed none. It goes to the port with the charge (`setBudgetUpTo`), and TADY keeps it with the charge, for its later tries too.
   TADY finalises the invoice, compares, and **pays only when its total is not higher**; higher: void, nothing charged, `total_changed` with the new total. **Null: the saved card is not charged**; the answer is the payment page, which shows the tax.
   **A lower budget** is one below `budgetInForce` while the state is `on`; it charges nothing and is never held back by point 1: in force at once, the port told with `maxTotalMinor` 0. An amount below a mere wish (`starting`) is an ordinary set. In `off` and `stopping` the port is never told of a budget, because that would end the refund under way.
   A registered money port without `setBudgetUpTo` charges nothing: `no_quote`. `setBudget` of `FundsPort` is not called by us any more; the file stays word for word.

**Which terms are enough** (30 December 2026; section 11, CF11). One pure function, `termsFit(accepted, feeBp, who)` in `core/terms.ts` (TADSS12b), for `chargeRefusal`, `start` and the watch:

| `who` | The accepted version is enough when |
| --- | --- |
| `start`: from `off`, and the first charge of a start | it is the current one, number and fee |
| `change`: a person sets another budget in `starting` or `on` | its number is `TERMS_GOES_ON_FROM` or higher, and its fee is the present one |
| `no_person`: a renewal, a later try | its number is `TERMS_GOES_ON_FROM` or higher, and **the fee of that very charge is not above the fee of the accepted version**. The present fee is not compared: a raised one is not charged (design part 41, A22) |

`termsFit` gets as `feeBp` the present fee for the first two rows, and for `no_person` the fee the charge is made with: TADY's `chargeableFee` (the lower of the fee its port wrote down as agreed and the present one) for a renewal, the charge's own `fee_bp` for a later try. The filler hands it to `chargeRefusal`; without it: `terms_changed`.
What is compared is the percentage alone. That a part of it comes back for country fees (section 11, CF14) changes no quote, no total to pay, no `maxTotalMinor` and no answer of `termsFit`; another value of `OUR_PERCENT_ON` stops nobody either: it holds from the next acceptance (CF15).
Why it is asked although TADY takes the lower one: "agreed" there is the fee of the last call of the port, not that of the last accepted version. The two part when somebody accepts newer terms with a lower fee and the fee then rises again, and in the moment of point 5 below.

Nothing accepted: never enough. `TERMS_GOES_ON_FROM` is 1; whoever changes the terms says whether older ones may go on, and raises it only when they may not (then a running workspace is refused `terms_changed`, as before). The number 2 (lead finding, 19d) and the one with the sentence on country fees leave it at 1. What the older rule was meant to stop, a charge while a start is refused, stays for every other reason of the list.

**The fee is compared before the port is called** (30 December 2026; section 17, 3). The port takes no expected fee and writes down the present one as agreed, so the comparison is ours, in this order, for every call of `setBudgetUpTo`, in `budget.set`, in `start` and when `port_owed` is told:
1. The person sees the fee: `feeBp` of the quote, and the terms, whose version ends with it (`termsVersion(feeBp)`). They accept that version.
2. Under the tenant's lock `chargeRefusal` asks `termsFit`: another fee is `terms_changed`. The amount is only stored.
3. The lock is given back. **Right before the port, with no transaction open, the fee is read once more** (`feeBp` of the port's `summary(db)`, which reads `feeOfTenant` anew; null: no fee is set; never a value kept from the quote) and compared with the fee of the accepted version.
4. Equal: the port is called, next, with nothing in between. **Different, higher or lower: the port is not called, nothing is charged and no agreement changes**; the answer is `terms_changed` with the new fee in `now` and in the terms to accept. No fee: `fee_not_set`.
5. What is left is the moment between 3 and the port's own transaction. `maxTotalMinor` holds the sum there; the fee written down as agreed can only be compared by the filler, under its lock (autobuild/PLAN_REVIEW.md, "Ask of TADY", 7).
**A lower budget** is in force on our side at once whatever the fee is, for it only takes away. The port hears of it only when its fee is **not higher** than the accepted one; else `port_owed` stays, the person sees the new fee and is asked to accept it, and until then `chargeRefusal` (`above_wanted`, asked before every renewal) keeps the higher budget from being charged. That is why the filler that does not ask it stays shut out (`no_money_port`).

**One call starts** (chosen over "store first"): `start({ termsVersion, amount, maxTotalMinor, only? })` accepts, stores, charges and starts. The amount is required unless it only takes newer terms while running; without it: `no_budget`. `budget.set`
in `off` and `stopping` stores the amount as a wish and charges nothing (`not_started`), also for a customer who accepted once before; in `starting` and `on` it charges. Stricter than Q41.1130, a DECISIONS line. An event never charges: `settleBudget` only reads what is in force.

| `start`, step by step | Killed or refused after it |
| --- | --- |
| 0 gate, `judgeBudget`, quote compared with `maxTotalMinor`; no lock held during the quote | refused: nothing stored, terms not accepted, nothing charged |
| 1 one transaction under the lock: gate again, terms, amount, `starting`, audit row | accepted and not charged. Nothing charges later by itself; the need `pay` and the same call go on from here |
| 2 gate again, `setBudgetUpTo`, no transaction open | charged and not started: **heals by itself**: TADY's sync sends `advertising.funds.received` (its job asks Stripe when the process died), `settleBudget` and `settleState` make it `on`; the watch of a tenant in `starting` calls both too |
| 3 one transaction: budget in force, `on`, event | done; the answer was lost: the same call answers how it stands |

- **What the port still has to hear is written down**: the transaction that lowers a budget or stops notes `ads_settings.port_owed` (`{ what: 'lower' | 'stop', budgetMinor?, currency?, userId, at }`, 4116); the answer of the port clears it; the watch tells it again until then, in `off` too, in the name of the person who asked. `settleBudget` never puts more in force than the wanted
  amount.
- **`start` and `stop` can cross.** Step 3 that does not find `starting` notes `port_owed` `stop` and calls the port's `stop` again; so does the watch of a tenant in `off` whose `summary().nextChargeOn` is not null. Only then the money lies in the tenant's funds and goes back by TADY's rule after a stop; nothing starts.
- A stop by staff, a stage or new terms do not stop a **later try** of a charge that was declined: only TADY can (it asks `chargeRefusal` before each). Until it does, a customer can be charged while nothing may start, and the closing report says so.
- **Closed in code until then** (ruling of the chain session, 25 December 2026): while `fundsView()` is null and the managed part is above 0, `chargeRefusal` answers `no_money_port`: `start`, `budget.set` and every attempt without a person take no money and store
  only the wish; the older `setBudget` of `FundsPort` is never the way round. A tenant with connected accounts alone starts as before. A filled port does not prove itself: TADSS12b ships `packages/server/test/advertising/funds-view-kit.ts`, the contract cases **any** filler must pass.

- `total_changed` in 2: `starting` stays, the need `pay` stays, nothing was charged; `stop` ends it.
- **A double click or a retry charges once**: the same amount finds TADY's open charge (`isAskedFor`, one lease per try) or its paid budget. A `start` in `starting` with an amount always goes on from 1, with newer terms too; without one it takes newer terms alone. **`start` in `on` also ends the account stops with the reason `feature_off` whose keys are back**, after the checks of a first start, and `resume` runs for these accounts; it charges nothing.
- **The answers come from the state, never from the order of calls**: `chargedBy: 'budget.set' | 'start' | null`, `now`, and what was charged as the money says it.
- **Unknown is a member, never 0**: `notKnown: { what: 'now' | 'tax' | 'payment_page'; because: 'no_money_port' | 'no_quote' | 'no_address' | 'provider_silent' }[]` in `budget.quote`, `budget.get`, `budget.set` and `start`; a nullable amount or address is null exactly when it is named there.
- A renewal whose total is higher than what was agreed is not charged: TADY pauses the collection and raises the need **`confirm_total`** (its own provider, 07d); the customer confirms with `budget.set` of the same amount and the new `maxTotalMinor`. The budget stays in force until the money or the month ends.

## 15. What the shared ground of the bindings (TADR) needs of the core

- **Places by their id.** `ads_assets.label` of a place is **the platform's own answer, word for word**, at every platform, never the plan's text and never cut: `noteAsset` cuts and cleans every label today, so for a place it refuses instead, and the change ends `place_unclear`.
  `facts.foundPlaces: Readonly<Record<string, { label: string; country: string | null }>>`, by the platform's id, is there before the first step; the input of a create holds the same ids and labels in `targeting.places`. An id nobody stored an answer for is not in it, and the wrapper refuses it.
- **A step in doubt is read back without its `build`.** The read-back takes `key`, `after`, `readBack`, `expect`, `keep` and `effect` of the step; it calls the `build` of a read alone, never that of the step in doubt, and **sends no changing request**: what was not done
  leaves by a new claim. `nextStep` is asked of the **bare** binding, not of the wrapper, so no rule of places can refuse the finding.
- **Registering.** `registerAdsBinding(binding)` throws `bare_binding` for one that did not go through a wrapper: `markWrapped(wrapped, bare)` of `binding.ts` keeps the pair in a private `WeakMap`, `bareOf(wrapped)` reads it. TADR's `withPlaces` calls `markWrapped` last; its entry
  `{ binding, live, raising, isUsPlace, start?, hardLimit? }` is a type of its own file, so nothing here depends on it. A test over the sources: only `platforms/` calls `markWrapped` and `registerAdsBinding`.
- **Two seams for tests**, as `setPaceScopeForTests` does it: each throws unless `APP_ENV` is `test`. `setAdsBindingForTests(platform, binding | null)` replaces or removes one, wrapped or not. `setSendObserverForTests((sent) => void)` of `core/send.ts` is told right before each request: tenant, account, change
  id, step key, operation, `objectIds`. Proven unreachable twice: no file below `src/` calls them, and a child process with `APP_ENV=production` gets the throw from both.
- **A pause is the one change that is sent again without a look** (Q41.1154 as corrected on 25 December 2026): at once, then every minute while it is still wanted; done only when a read shows it. It does not touch the rule that a read-back never calls `build` of a step that raises, creates or sets an amount.
- **A lost tie never fails a create, and hides nothing that costs money** (LinkedIn): `fineWhen` with `transient` counts only on a step with `after: 'repeat'` that neither raises nor creates **nor sets a status, a budget, an end day or a cap** (a pause is `repeat` too and must never count as done because its answer
  was lost), and only with `whenFine`, so that staff hear of every tie that is missing.
- **What we ask of a binding that sets a cap** (Meta, Google, Microsoft): `capCounter`, `capTraits`, and the limit `facts.cap.counterMinor + moreMinor`. Meta's plan (Q41.1548, 2 and 4) and Google's (Q41.1535, 5) add `moreMinor` to a **live** counter: with 200.00 received, a reading of 59 minutes ago and 30.00 spent since, that lets out 30.00 too much. The core refuses such a
  step (`limitMinor`), so nothing is overspent before the bindings follow, but no cap is set either.
- **Facts of a binding, not lists of platforms**: `billedUnitMinor(currency)`, the smallest amount the platform bills (default 1), by which a value read back may be lower ("equal within one unit downwards": Meta, Google with JOD, TND, RSD).
- **Fails closed**: a place of kind `platform` whose country nobody can read (`placeFound` answers null) is refused for a managed account.

## 16. Steps that can land alone

**The ten files of 25a are a published form** (pull request 244, 25 December 2026; the two contract packages: `schemas/advertising.ts`, `contract/advertising/core.ts`, `src/advertising/{schemas,tenant,plans,changes}.ts`, both `src/index.ts`, both tests). TADU1, TADU2 and TADV build on them.
Change one only in a step that is reviewed, and only when nothing else does; its report has a line `Published form:` with the file and why, which the orchestrator passes to the chain session.

TADSS25a, TADSS02d and TADSS02c (in this order, right after TADSS01) touch **nothing else**: no handler, migration, feature key or shared list, and no line in docs/DECISIONS.md: that line stands in the report as `Decision line:`, and TADSS07b writes the three in.
The chain session may put their files on `main` before the rest. `node autobuild/steps/tads-checks.mjs only <step>` refuses every other file. The builder proves it once and the reviewer again: `git worktree add .tmp/alone origin/main`, the step's files copied in **whole**,
`pnpm install --offline --frozen-lockfile`, then side by side `node tools/verify.mjs --only typecheck`, `--only check` and the tests of the packages it touches; then `git worktree remove --force .tmp/alone`. The report has `Landing alone:` with the files, the commands and
the exit codes. TADSS25a takes the two schema files of TADSS25b along.

## 17. The money of TADY as it was really built (30 December 2026)

Read on `claude/final-build-tady-c`, `fbbadb9285`; **in `main` since 37dc321c4c and here since the merge of 30 December 2026**. `packages/server/src/advertising/{funds-port,share-port}.ts`, `funds/`, its docs/ARCHITECTURE.md ("The port, and what TADS and TADM must do with it") and its migrations are the same in both states, byte for byte; nothing below had to change because of what came between. Nothing below `funds/` is changed by us. The barrel is `advertising/funds/index.ts`; what it does not export is imported from its own file, never copied.

**1. Booking to the last day.** Every managed account is booked every day, 0 included, in order, up to and including `lastDayOfStop(stoppedAt)`; else a refund waits up to 35 days.
- `lastDayOfStop` (`funds/spend.ts`) is the UTC day 14 hours after the stop: it can be a day after the stop, and so later than the last day an account spent anything. `stoppedAt` is `tenant.ads_funding`'s, read with `readFunding(tx)` (`funds/book.ts`): **the moment the port heard of a stop, or ended collection by itself, not the moment of ours**.
- **Two days, two functions**, `lastDayToRead` in `sync/spans.ts` (22b), `lastDayToBook` in `sync/booking.ts` (22c), asked by 22b, 23, 24b and `advertisingSettled`; nobody has a second rule. `lastDayToRead(facts)`, pure: null while the account is open and the tenant is in `starting`, `on` or `stopping`, whether its campaigns run or are paused; in `off` **the day after** the one on which the last pause was read back, or on which it was stopped when there was nothing to pause (the account's zone); of a closed account the day it was closed. `lastDayToBook(tx, account, now)`: the same day, or `lastDayOfStop` when that is later and the account's `booked_through` is not older than 35 days.
- Up to the first of them the figures are read, settled and booked. **The days between the two are booked with 0 without any request**: nothing of the account can run any more. They come up only when the money's stop is known, so the answer of the port's `stop`, the event `ended` and the daily net of a closed workspace each start the booking (19d, 24b).
- **An account that is closed counts too**: TADY looks at every account that has a booked day in the last 35 days. While nothing is stopped it is not booked on: TADY takes an account silent for 7 days out of its reckoning by itself.
- 0 is booked only for a day that is settled and was read whole, or for a day after `lastDayToRead`; never because a reading failed.
- The proof that it is right is TADY's own `isSpendOpen(db, now)`: false from 7 days after the stop on, once the last day of every account is booked.

**2. The two port files.** `funds-port.ts`: the interface is the same, word for word; TADY's file stays. `share-port.ts`: **TADY's file stays, ours goes, and there is no second one.** Ours has one member more, `look?(db: TenantDb, months)`, "No lock. For display only: nothing may decide on it", which design part 39 (9.6), TLFM and TADO (Q41.1907) count on. So the merge added that one optional member, its comment and the import of `TenantDb` to TADY's file, and the same
lines to `BLOCK` in `test/advertising/funds/share-port.test.ts`; the head comment says "`funds/share.ts` and `limits/share.ts` are its callers". Of ours nothing else changes: `limits/share.ts` and `limits/share.test.ts` hold as they are. TADY asks `view` with the present UTC month alone, we with `shareMonths`: both are right, `openMinor` does not depend on it.

**3. The fee a person was shown.** `setBudget` of `FundsPort` takes no expected fee, reads the fee itself and writes it down as agreed at **every** call, for a lower budget too and when nothing is charged. We do not call it (section 14), but whoever fills `setBudgetUpTo` builds on it. The order is section 14, "The fee is compared before the port is called".

**4. Differences in names, types and meanings**, by the step that meets them first:

| What | How it really is | First in |
| --- | --- | --- |
| `budgetInForce(tx, now?: Date)` | a `Date`, not our ISO text; answers `{ budgetMinor, currency }` or null. **It alone says what holds, never `paid`** of `setBudget`: that can be true while a lower one still holds | 12b |
| refusals | three reasons are answered (`fee_not_set`, `no_customer`, `currency`); the rest is **thrown** as `FundsError` with `code`: `feature_off` (its own key `advertising.funds` is missing, or the workspace is closed), `account_not_open` (`restricted`, `shut`, for a lower budget too), `agreement_missing` (no `userId`, or a `staffId`), `bad_input` (0, negative or no whole amount) | 12b |
| a managed part of 0 | no budget of 0 exists there: it is `stop(db, actor, { refundNow: false })` | 12b |
| currencies | `FUNDS_CURRENCIES` (`funds/currencies.ts`) is shorter than our list; a managed part in another one is `currency` before anybody is asked. A cost below `floorOf(currency)` is not charged and the budget holds: `kind` `none` | 12b |
| lower and higher in one month | what was paid before the lower one is not counted again: the difference is charged anew. The quote says so; we work out no amount | 12b |
| `view` | locks `ads_funding` **for share**; null while the ledger is empty; `shared` and disputes have lowered `receivedMinor` already, and it may be below 0. `openMinor` of the share port is taken off by us, once | 13 |
| `bookSpend` | locks `ads_funding` **for update** and makes the row when there is none, books 0 too, the same total again writes nothing; throws `LedgerError`: `currency`, `bad_entry` (a negative or no whole amount, no real day) | 22c |
| `summary` | null only while no fee is set. `feeBp` is the fee an order made now would agree to, `feeMinor` that fee on the **wanted** budget; `nextChargeMinor` is media and fee **without tax**, the most it can be; `nextChargeOn` null: no renewal | 25c |
| fee of a renewal | the lower of the agreed and the present one: a raised fee is not charged until somebody agrees anew | 19d |
| events | `.received` `{ chargeId, purpose }`, `.failed` `{ chargeId, code }`, `.lowered` `{ cause: 'ended' \| 'refund' \| 'dispute' \| 'adjusted' }`; a fourth, `.updated` `{ what }`, needs nothing of us | 19d |
| a country fee as a line of its own | **there is no way for it**: the kinds are eight, `adjusted` is staff's correction and names no account or country. TADSS22e adds the kind `country_fee`, the column `country`, a loss of its own for each line (today every sum that comes back fills any loss) and the function `bookCountryFees`; the interface `FundsPort` stays word for word (design 14.8 and two tests compare its text) | 22e |
| our percentage | `fee_bp` stands with each charge; the fee is charged with the media at the order, both lines with one tax code, and a refund takes the fee in proportion to the media of the same charge, newest charge first. **There is no way to give back a part of the fee without media**; a credit note would need Stripe for cents. TADSS22f adds the kind `fee_back`, a shift from the fee to the media of one charge: total and tax of the invoice stay | 22f |
| `stop` | can be repeated; a second one only brings the refund day forward; works without the key | 19d |
| deletion | `settleFundsForDeletion` ends collection, then throws `FundsNotSettledError` with `reason` `advertising_not_settled` or `advertising_refund_open`; `fundsUnsettled(tx, now)` asks in the closing transaction; `waitingFor: 'advertising'` stands in the progress | 24b |
| alarms | six codes under the platform `stripe` in `platform.ads_alarms`, migration 4173 | 05d |
| `FundsViewPort`, and `chargeRefusal` before each try | **not built by TADY**; chain E builds both now that TADY is in `main` (orders 609, 618, 648, 677, 688). `no_money_port` stays until then | 12b |
| registering | `startFundsPort()` in both apps and `registerFundsJobs()` for the worker, before anything of ours asks | 12b |

**5. Collection can end without us**: a dispute, a first charge nobody paid, the key away for 7 days, a deletion. Then `.lowered` comes with `ended`, `budgetInForce` is null, and what is left goes back after 30 days. An advertisement that goes on after `lastDayOfStop` spends money that is no longer the customer's to spend, and that is our loss. So in `on` with a managed part above 0 and nothing in force at the port,
all managed accounts are paused at once: by the event (19d) and by every run of the watch (23), with the basis `safety`, cause `funds`, `reason.code` `collection_ended`. Connected accounts go on. It ends only with a budget in force again (23b), never because money is still there.

**6. The merge that brought TADY** (30 December 2026, `main` 37dc321c4c; nine files were in conflict):
- `funds-port.ts`, `share-port.ts`: point 2. `packages/db/src/{contract,platform-api}.ts`: both sides; TADY's second form of `ads_alarm_note` (`stripe`, tenant or null, `AdsFundsAlarmCode`) stands beside ours, and `AdsPlatformKey` keeps its one definition in `ads-lists.ts`.
- **176 tenant tables, 93 of them `keep`** (88 without the change log's two and the three of the payments): ours 172 and 89, and TADY's `ads_funds`, `ads_charges`, `ads_funding`, `ads_refunds`. A step that adds a table counts from these.
- `lifecycle/export-columns.ts` and `test/export/export-secrets.test.ts` are in the order of the alphabet, TADY's lines between ours. `advertising.funds` is the ninth key `advertising.*`.
- `locks.test.ts` holds without a change: TADY takes `ads_funding` after our `ads_settings` and `ads_months` and before `finder_shares`, and the list of the folder leaves `funds/` out. Its `ORDER` does not know `ads_funds`, `ads_charges` and `ads_refunds`, which TADY writes under the lock of `ads_funding`: the first step of ours whose recorded path runs the real port to a booking (22c) adds them, with a case.
- `keep.test.ts` leaves `funds/` out as well. Of our tables `core/keep.ts` alone deletes.
- **`count-baseline.json` has no entries for TADY's own test files**: `main` has none either. The first full run after the merge gives them.
- **From now on the port is registered wherever an app or the worker was made** (`createApp`, `createAdminApp`, `registerFundsJobs`). A test of ours that needs "no port" says so itself: `registerFundsPort(null as never)`.
- TADY's migrations are tenant 4105, 4107, 4108 and 4109 and platform 4106, 4172 and 4173. A local database that has ours already is made anew (section 5).
