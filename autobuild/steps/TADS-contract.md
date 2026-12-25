# TADS: what every step shares

Written by the planning agent. Every brief lists this file under "Read". Order when texts disagree:
the merged code; then `autobuild/specs/part-41/NOTES.md` section 8, "From the running tracks"; then
`autobuild/SPEC.md`; then `docs/design/part-41.md`. A brief that says "differs from the spec" has settled
the point: follow the brief. `node autobuild/steps/tads-checks.mjs req Q41.1151 …` prints requirements from
the spec; read the ones your brief names in full, not the whole file.

## 1. The gate, and what you run

A full `pnpm verify` takes about **3,650 s** on this container (TADSS01, 25 December 2026; 1,150 to 1,900 s before), longer than a gate may (1,000 s;
`autobuild/CHAIN_C.md`, difference 8). So the gate of a step runs the step's own checks, then
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for proof of one full run
that the **builder** made:

- `pg_ctlcluster 16 main start` first. **Once, last**, when every other "Done when" item holds:
  `mkdir -p .tmp; nohup flock .tmp/machine.lock node autobuild/steps/tads-checks.mjs save <step id> > .tmp/save.log 2>&1 &`
  (the lock waits for the short runs of the second lane and keeps them out while the full run goes). Wait for it in
  calls of under ten minutes; never end your turn while it runs. It writes `autobuild/reports/<step id>.verify.json`
  (never edit it) and prints `Verify: exit 0 in <s> s (…)`: copy that line to the start of a line of your report.
  A code change after it makes it void (`verified` fails); a change of a document does not.
- **Before every full run the local databases are made anew** (section 5; order 165 of 24 December 2026): `erp_test` grows with every run
  and slows the tests that read every tenant's rows. Never while another test run or server of this checkout is up.
- A test closes the connections it opens when it ends, not when the file ends: the server has 100 for all files (TADS-F5).
- A run with a failing test is not `exit 0`. A failing test of this track is fixed at its cause. A test the track
  does not touch: run that file alone; when it passes alone, write it at the end of `autobuild/FINDINGS.md` (id
  `TADS-F<n>`, file, test, how many runs) and in the report, and run `save` again. A step never closes on a red run.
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
Not in `main`: `advertising/funds/` (TADY), TADM, TADI, TADR, TINT, every binding.
- Never edited by any step: `packages/ads*/**` (except the files TADSS02c and TADSS02d name; `tads-checks.mjs only <step>` holds each to its own), `advertising/transport/**` (except `wire-types.ts` in TADSS07b),
  `advertising/funds/**`, `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts`,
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
  `tools/db/lib.mjs` under `databases`, `pnpm db:setup`, both `db:migrate` commands, then
  `pnpm test tools/seed/platform.test.ts` once before any other test.
- **Our numbers:** 4110 to 4114 tenant, 4115, 4117, 4119 platform (applied by the free half); 4118 platform (TADSS05d); 4116 **tenant**
  (TADSS04b). `advertising.manage` came with `main` (3901), so 4116 is no longer a permission. All ten are used: a further need of the
  database goes into an unmerged file of ours (above), never into another number.
- **One step at a time** in this track: the tool keeps one current step, and a full run needs the machine.
- The shared lists: `packages/db/src/{tenant-tables,contract,platform-api,index}.ts`, `packages/db/src/schema/*.ts`,
  `packages/db/test/{tenant-rows.ts,tenant-tables.test.ts,client-role.extras.json}`,
  `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/{client-functions,platform-api}.test.ts`,
  `packages/server-admin/src/{lifecycle/delete.ts,restore/outside.ts}`, `packages/i18n/locales/*.json`, `docs/DECISIONS.md`. Other tracks
  add lines there too: add yours at the end of the list they belong to, change nothing else.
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
| spending by country read, our cost recorded | TADSS22d |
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
| our jobs (`runJob`, and the schedules before it) | the job's feature in `tenant_runtime`: plan and override, **not** the billing stage, a trial's offer or `readonly_features` | a plan or override without the key; a closed tenant runs no job at all |
| our procedures | stage first (`lockExempt` passes), then the feature, reduced by a trial's offer and in stage `restricted` by `readonly_features`, but never by a key that a `lockExempt` procedure names | all of these; a tenant that is closed, or whose trial has run out, answers `NOT_FOUND` |
| the door (TADH, TADHS16e) | the keys of platform, account kind and connector | the same; without them only **pauses and removals** leave (no lower budget, cap or end day), and by its own list **reads of an account the row already holds**: one object, its list, its figures |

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
- **What was open ends by itself:** pauses are read back, the last days are read, settled and booked, then `advertisingSettled` is true.
- **For TADY:** so a refund or a deletion waits for the last days as after any stop, no longer. Only when the door refuses a read does it
  wait until staff give the key back; an alarm says so. **A trial that ends unpaid is closed by `billing_advance` in the database, past
  `tenants.close`, and a closed tenant runs no job:** the watch stops advertising when `close_at` of `billing_state` is less than 48
  hours ahead, so the money's last work has at most those 48 hours before the closing.
- **For TADA:** a stop with `feature_off` is a stop like any other: state `stopping`, then `off`; plan nothing.
- **For TADO:** show the reason, and whether days are still open; the override is only for a read that was refused.

**Our jobs, by name** (for the list of another chain's rule in `runJob`, order 652: in a restricted or shut workspace only jobs on a list run). No job here is refused a run by the billing stage; what it may **do** there is decided inside, by `tenantAllowance` at the claim and by the guard: **nothing raises, spends or answers a customer**.

| Job | Feature | `account` | In `restricted`, `shut` | Key off | What it does there |
| --- | --- | --- | --- | --- | --- |
| `advertising.pause` | `core` | `records` | **must run** | runs | sends and confirms pauses |
| `advertising.apply` | `core` | `records` | **must run** | runs | lets only pauses and removals leave; records, reads back what is in doubt, settles what is half done; a raise, a start, a cap and a lower budget wait |
| `advertising.watch` | `core` | `records` | **must run** | runs | makes the stop, puts pauses back that have no job, tells the money's port what it is owed |
| `advertising.read-figures` | `core` | `records` | **must run** | runs, open days of managed accounts alone | the last days are read, settled and booked; else no refund and no deletion ends |
| `advertising.end-days` | `core` | `records` | **must run** | runs | upkeep alone (exact exposure, old rows, lost routes); no end day, no cap |
| `advertising.money` | `core` | `records` | **must run** | runs | takes TADY's three events; starts nothing |
| `advertising.read-structure` | `advertising.core` | `records` | **must run** | no | once and then every 60 minutes under a stop: finds what somebody switched on again |
| `advertising.sweep` | `advertising.core` | `records` | **must run** | no: the watch does its part | makes due what got lost; the lines of `registerSweep` |
| `advertising.month` | `advertising.core` | `waits` | need not | no | the notice of the month |

**`account`** is chain F's field (order 684; `defineJob({ account: 'waits' | 'drops' | 'records' })`, packages/jobs/src/{account,registry}.ts, not in `main` yet): a job that names nothing **waits** in an account that does not pay, and then no pause would leave. Each step that defines one of our jobs writes the value of this table at its `defineJob` as soon as the form is there; until then the value stands here and
in the hand-over (33). `test/advertising/jobs-account.test.ts` (TADSS24b) reads the registry: every job `advertising.*` must be in this table, and **once the form exists every one must have the value of the table, else the test is red**; as long as it does not exist the test says so by name and passes. **`advertising.apply` and `advertising.money` also start things**, so they ask the stage
themselves: a start and a raise are refused inside in `restricted` and `shut`, a case for each job.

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
- `objects` is passed for every request of a managed row, every identity, upload, Microsoft request and Microsoft `Poll`. Never send
  Microsoft `findTargets` or LinkedIn `sendResults` without an element. `sign_in_again` on a managed row means our own credential is dead: staff work.
- `noteRate`: after discovery with `connection:<id>`; never for Meta's limits of one object (613/1487632, 613/4841018); give `retryAfterMs`
  for TikTok 40100. The check of `registerPlatformStop` runs at least twice for one request. A fifth of every platform's rate is
  kept for pauses; TikTok ad creation is 3 a second.
- Unpaid, locked and closed workspaces keep their features today: stopping a start there is work of this track.

## 11. A platform's own fee and tax: our cost, never the customer's (25 December 2026; board orders 484 to 545)

Google and Meta bill a fee by the country in which an ad was **shown**, on top of budget and spending cap; Microsoft and TikTok add a tax by
the **advertiser's address**, which for a managed account is ours. **Do not confuse it with the fee and tax a customer pays us** (`feeMinor`, `feeBp`,
`taxMinor` of TADY and of `budget.get`). In code and texts the platform's one is always `platformFee…`, or stands in `platform-fees/`.

**Settled, the default in force until the owner answers:** a customer's prepaid money bears no platform fee and no platform tax. They are our cost.

| Number | Is the platform's fee in it? |
| --- | --- |
| `funds.receivedMinor` and every sum of the guard and the watchdog | no |
| `bookSpend(… spendMinor)` | **no**: what the platform charged for the ads alone. Order 517's sentence that `spendMinor` includes the surcharge is replaced by order 545, point 3 b |
| `notBookedMinor`, `leftMinor`, what a customer is shown as left | no, as built |
| the tenant's ceiling (`ceilingOf`, `budgetTotal`) and the accounts' limits | no: they say what may be planned |
| **`shareLeft`** (TADSS13b) | **yes, and only here**: `mostWithFee(left, dearest rate of the platform's table)`, rounded down, whatever places the plan names: 100.00 left at 5 % is 95.23 |
| `set_account_cap.moreMinor` | it **is** `shareLeft`. Nobody, a binding neither, takes the rate off a second time |
| the exposure over all tenants (`ads_exposure_put`) | **yes**: what may still be spent plus the dearest rate on it, rounded up, because the platforms would bill it to us |
| `tenant.ads_platform_fee_days` (TADSS04b, 22d) | the fee itself, by country served, as our cost; read by staff only |

What is held back is not lost to the customer: it was never booked, so the next cap is worked out from the same money again and the rest
is spent bit by bit. That is why TADSS20b compares a new cap with what the present one still leaves, not with the whole cap.
Spending whose country is unknown, `known: false` or not assigned counts at the dearest rate.
**The guard "United States only" of the bindings stays.** No step here lifts it; that is the chain session's word once this is in `main`.

## 12. Caps, keys and pauses for money (fifth round, 25 December 2026; one rule, the briefs only point here)

**The cap.** `limits/cap.ts` (TADSS13b), pure: `nextCaps(facts)` says what to write and what to pause, `capMayLeave(facts, accountId, moreMinor)` is asked by the claim, `capEffect(facts, accountId, moreMinor)` says whether it raises. The rule looks at the **state alone**: no run is another kind of run, nothing is remembered between runs. What differs between platforms is a
**fact the binding states** (`capTraits`, TADSS07b), never a platform's name here.

**Confirmed** is one fact of a platform: is the unit settled in which it takes and gives the limit and the counter? `registerCapUnits(platform, { confirmed })` (TADSS07d), filled by TADR; no filler, a throw or anything but `true`: not confirmed. It is asked at **each** judgement (writing, claim, before each changing step, reading) and never kept: it can go away in between. **While it is not confirmed every change of an
account's limit waits, a lower one too, whatever the two numbers say** (Q41.2208, 1). At Meta 23.50 is read as `2350` and 100.00 is written as `100.00`: four times as much looks like less. Pauses, lower budgets and nearer end days leave as always.

*What is known.* Every reading of level `account` first asks the platform for its counter and the limit that stands there (`capCounter`), then for the figures, and is stored as one (`ads_accounts.cap_reading`, 4116). **Every judgement, the claim's too, stands on the newest complete reading**, not on the one a change was written from. The reading is due at the instant at which a counter
starts anew by itself (`restartsAt`), when the platform has one.
- **Spent**, for a cap = the higher of our figures and **base + counter**. The figures may be `figuresLagMinutes` behind the counter, so the figures alone would give the same money out twice. **Base** is what our figures hold and the counter does not, so counter and figures need not begin on the same day and it **may be below 0**. At the first complete reading of an account where nothing of ours ever ran: figures less counter.
  Else 0, the counter counts in full. **When the counter has stood still for the lag, the figures have caught up: base = figures less counter, exactly.** Never at another moment: while the figures lag, that would lose what was spent.
- **Another counter** (another `counterId`: Microsoft's insertion order, Google's account budget), **a lower one, or figures above base + counter** (it began anew and has grown past the last reading already) began anew, or was corrected: nobody can tell which. What was spent stays spent: base = the higher of figures and spent of the reading before, less the new counter. The base is **settled** by a reading that began
  `figuresLagMinutes` after it: those figures less the counter as first seen. It is never money that came back.
- **May leave** = the highest limit that can be at work, less the counter, at least 0. Limits that can be at work: the one of the reading, until the next reading; every one we set since that reading began, or that is under way; and **the one a cap replaces**, as the step read it there, from the moment the cap leaves until `worksAfterMinutes` after it was **found** applied. **No limit there** is a fact too: `withoutLimit` `endless` (it may
  leave everything, so no start leaves before a cap is applied and works; but nothing as long as none of its campaigns may be active, so that a new account does not shut the others; a start is judged as if it were active) or `nothing`. **Leaves** (without "may") is the same with the newest limit alone: the last one applied since the reading, else the reading's.
- **While not confirmed** a reading gives the figures alone: base, counter and limit stay those of the last confirmed one, and the counter counts as **spent less base**, so that what the figures see is taken off. One thing more is looked at: another id, or a number lower than at the reading before, means that it began anew, and then the limit counts as untouched (counter 0).
- **Money left** = received less all that is spent; **share** = `shareLeft` on that; **room** = `mostWithFee` of (money left less what every other account may leave, **with the fee on it**); **smallest** = the platform's smallest daily budget; **want** = the lower of share and room. **The caps fit** when what all accounts may leave, with the fee, is not more than the money left.
- A cap sets **the counter of the reading + `moreMinor`**, never "live counter + more", so that what was spent since is taken off by itself. Written in the platform's unit, rounded down.

*What is done.*
1. **Under way** is `sending`, `unknown`, or a changing step of it open or recorded, whatever its key (`isCapUnderWay`, corrected by TADSS13b): never cancelled, never judged again, only read back and ended, also while not confirmed. **A step that left keeps the facts it left with** (`facts.cap` as of `open_step`): it is read back against that limit, and repeated, when it is found not done, with that limit alone, never
   with one worked out from a newer reading; a raising one only by number 5. If it may not be repeated the change ends and is judged anew. Its end makes `end_days` due, and `figures` after a lowering. A cap written and not sent stays while the same amount is wanted; another amount: cancelled, `overtaken`.
2. **Lower** (share below what it may leave, and below what it leaves), written with `share`: when the caps do not fit; when another account is shut and has room only then; for a mere difference once a day. It waits for no reading. Lowering ones first.
3. **Raise** (want above what it leaves, at least the smallest), written with `want`: when the account is shut (leaves less than the smallest); when the money received is another than at the last cap applied or under way; from 5 % on once a day, measured against what it leaves. Its own reading is at most `RAISE_READING_MINUTES` old, else `figures` is made due and the completed
   reading asks again. The others' readings need no age: an old one makes the sum higher, never lower. **None is written while its platform is not confirmed** (nor is a reading asked for because of it), **and none for any account of the tenant while the base of one of them is not settled**: the money left is one sum.
4. **At the claim** it leaves only while it is not above `want`, or, when `capEffect` says **at this moment** that it lowers, not above `share`; what it was when it was written counts for nothing (a lowering cap that waited while money was paid may raise now); else cancelled, `overtaken`. While a stop stands nothing is proposed, and one that meets a stop is `cancelled`, `stopped`, never `refused`; going on makes `end_days` due first. **No start (going on is one) and no raise of a managed account leaves** while the caps do not fit, while a base is not settled, or on a
   cap reading older than `RAISE_READING_MINUTES` (`waiting`, `funds`). The binding's own check before a start reads limit and counter anew and refuses when none of our caps is at work, or more could leave than was judged (somebody took the limit away or raised it): the start waits the same way and does not end.
5. **At the platform**, confirmed at that moment, else back to `waiting` with nothing sent: a raising step leaves only when the live counter is the one of the reading (same id, not lower), and never above counter of the reading + `moreMinor`; else `again`, with `figures` due. **A step whose limit is lower than the one that stands there now, read from the same object, always leaves**: a second one of the same change too, when the
   counter began anew after the first (a new step, on the newest counter), and one for another counter. One whose limit is the one that stands there sends nothing: the change ends `applied`, `nothing_to_do`.
6. At most 8 caps of an account and day are **sent** (a platform takes 10), at most 4 of them lowering; cancelled ones do not count. One the platform refused may be written once more after 60 minutes, alarm `cap_failed`; `end_days` is due then.
7. **When no cap can help, a pause does.** The caps do not fit, and the account leaves more than its share. Cause `funds`, reason `cap_full`.
   - **At once, in the very run**, when it is known that no lowering cap gets through in time: not confirmed, no place left today, refused, in doubt (`unknown`), below the least limit that can be written (`leastLimitMinor`: at some platforms 0 means "no limit", so none is written and nothing is tried again), or `waiting` for whatever reason with a `next_at` later than the moment below.
   - **Else `LOWER_WAIT_MINUTES` = 12 after the lowering cap was written**, sent or not and whatever holds it. A cap that takes the place of one cancelled as `overtaken` takes over its beginning (`since`, in `guard`), when that one ended at most 12 minutes ago: a changing amount does not start the clock again.
   - **That pause ends as soon as the caps fit again and the platform is confirmed, whether or not a cap was applied**; every run asks. It goes on by number 4.

**Who wakes the run at that minute.** While the caps do not fit, `ads_due_done` of `end_days` gets `now` + 1 minute, in the transaction that writes the cap or the pause, and the schedule of `end_days` runs every minute (TADSS23). 12 minutes, one for the schedule, at most two for writing and sending the pause (`interactive`, `safety`): **paused at most 15 minutes after the first lowering cap was written**. A run that dies is asked for again 10 minutes later
(`ads_due_tenants`, 4115): then at most 25. The watch asks the same question in each of its runs (180, 60 or 15 minutes), as the second net. When no job runs at all nothing of ours acts: the limit that stands there, the end days and the budgets hold, and staff see `worker_down`.

| What holds a lowering cap, or loses it | Pause |
| --- | --- |
| not confirmed; no place left today; refused; in doubt; below the least limit; the platform's breaker open; sign-in expired or permission gone (`account`); the plan or the stage lets it not leave (section 8) | at once |
| the least time between two changes (`edit_rate`), or any other wait | at once when `next_at` is later than minute 12, else at minute 12 |
| another change of the account under way; the claim lost its lock; the job of the changes did not run, or died; `again` for whatever reason; the amount changes again and again | at minute 12 |
| no reading, or an old one; the counter began anew | nothing waits for it: a lowering needs none. An account without any complete reading was never started |
| a stop of tenant, account or platform | cancelled; the stop pauses by itself, at once, and going on is judged first |
| the seal | nothing leaves, no pause either: as under "When the pause itself cannot be sent" |
| the reason of a later track, a state nobody thought of | number 7 looks at the row's age, not at the reason: at minute 12 |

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

**What must always hold**, tested over sequences of one day (pay, late figure, refund, stop, go on, stop before sending, changed split, two accounts, a cap in doubt that arrived and one that did not, figures behind the counter, a counter that begins anew with the same and with another id or is corrected, a counter older than our figures, no limit at the platform, somebody who takes the limit away, a lowering held for each reason of the table above, "confirmed" that goes away between writing,
claim, sending and reading back, and comes again): (1) without a refund and without a counter that began anew no cap lets out more than the money left, at no moment; (2) after a refund, or after a counter began anew, the caps may stand above the money, **until the lowering caps work or the campaigns are paused, and only then**; (3) an account with room for the smallest daily budget is not shut longer than the
next run, but for number 6, for a platform that is not confirmed, for the `figuresLagMinutes` after a new counter, and for less than one unit of the platform; (4) no pause for money is withheld, and none outlasts its cause; (5) a repeated run writes nothing; (6) no cap leaves while its platform is not confirmed; (7) a repeated step is never higher than the one that left.
**The bounds of (2)**, for a platform that answers. After a refund: a lowering that gets through: the minutes to the next run, claiming and one request, then `worksAfterMinutes`; known that none gets through: the pause, 2 minutes; any other wait: 15 minutes. After a counter that began anew: first until somebody sees it (the read after a cap in the same change, `restartsAt`, else the next reading, at most 180 minutes), then the same; and until the base is settled the spent may be too low by at most
what was spent within one `figuresLagMinutes` before that reading. What can leave too much in between is what the limit still allows; the guard's budgets hold all the while. It is no bound on a platform that answers nothing: then the pause is tried every minute, alarm `pause_failed`.

**When a managed account has spending before our figures begin:** we open these accounts, and nothing of ours runs before the first complete reading and the first cap. So only an account staff made or used at the platform before it was taken on (TADM), or one whose counter reaches further back than the figures; what was spent there before is not the customer's, and the base takes it out. Accounts a customer brings are connected and have no cap.

**Tried:** see autobuild/PLAN_REVIEW.md, "Round five".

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
- **While the platform is not confirmed (section 12) `capEffect` is `null`, "cannot say", for every cap**, higher or lower, a first one too: the claim itself holds it (`waiting`, `limit_unknown`, asked again after 60 minutes), no check of a later track is needed for that, and number 7 of section 12 pauses at once if money needs it. No text of the platform is compared with one of ours: Meta reads and writes the same field in different units, Google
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
1. `chargeRefusal(facts)`, pure, in `limits/budget.ts`, answers null: `terms_changed` (the accepted version is not the **current** one), `terms_not_ready`, `staff_stop`, `platform_stop` (everything, or every platform the tenant may use), `stage` (not `ok`
   or `past_due`), `not_admin`, `not_started`, `above_wanted` (more than the wanted budget now). `start` uses it for its own refusals, but for `not_started`. Asked under the tenant's lock and once more right before the port. **Exported for every attempt of TADY to take money without a person** (a later try, a renewal): `{ person: false }` leaves `not_admin` out,
   because the person agreed when the charge was made.
2. The call comes from a person and names the amount and **`maxTotalMinor`**: the total with tax the screen showed, or null when it showed none. It goes to the port with the charge (`setBudgetUpTo`), and TADY keeps it with the charge, for its later tries too.
   TADY finalises the invoice, compares, and **pays only when its total is not higher**; higher: void, nothing charged, `total_changed` with the new total. **Null: the saved card is not charged**; the answer is the payment page, which shows the tax.
   **A lower budget** is one below `budgetInForce` while the state is `on`; it charges nothing and is never held back by point 1: in force at once, the port told with `maxTotalMinor` 0. An amount below a mere wish (`starting`) is an ordinary set. In `off` and `stopping` the port is never told of a budget, because that would end the refund under way.
   A registered money port without `setBudgetUpTo` charges nothing: `no_quote`. `setBudget` of `FundsPort` is not called by us any more; the file stays word for word.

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