# TADS: what every step shares

Written by the planning agent. Every brief lists this file under "Read". Order when texts disagree:
the merged code; then `autobuild/specs/part-41/NOTES.md` section 8, "From the running tracks"; then
`autobuild/SPEC.md`; then `docs/design/part-41.md`. A brief that says "differs from the spec" has settled
the point: follow the brief. `node autobuild/steps/tads-checks.mjs req Q41.1151 …` prints requirements from
the spec; read the ones your brief names in full, not the whole file.

## 1. The gate, and what you run

A full `pnpm verify` takes 1,150 to 1,900 s on this container, longer than a gate may (1,000 s;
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

**A reviewer never runs the full `pnpm verify`**: it runs the step's own checks and the three `--only` phases. When it
changed code its report has the line `Changed after the full run:` naming every changed file by full path; the gate then
accepts the older proof and the next step's full run covers the change.

## 2. Reviews owed on Fable

No agent runs on Fable (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). A brief whose "Review" says
**Fable owed** is reviewed on Opus at high effort by an agent that did not see the work. That reviewer, not the builder,
adds one line at the end of `autobuild/FABLE_OWED.md` in the form of the lines there:
`| TADS | <step id> | second look at <what the brief names> (review done on Opus at high) | git log --oneline --grep '^<step id>' |`
The gate (`owed`) asks for it after the review.

## 3. Free steps and steps that need TADK or TADH

- The title and the line `Mark:` of a brief say whether the step is free. **A free step** uses only what `main` had on
  22 December 2026 (`7cdb2546`). It imports nothing from `@erp/ads` or `advertising/transport/`, names no feature key
  `advertising.*` (event topics, audit actions and the staff right `advertising.manage` are other names), and never copies, stubs
  or guesses a piece of them. The gate runs `free` over every file the track changed.
- **A step that needs them** starts only when both are in `origin/main` and `main` is merged in here. The gate runs
  `needs`. The first of them, TADSS01, checks every name again and writes the differences to `docs/DECISIONS.md`
  ("TADS: names that differ from the specs"): **read those lines before you use a name of `@erp/ads` or the door**; the
  merged code wins over a brief.
- Never edited by any step: `packages/ads*/**`, `advertising/transport/**` (except `wire-types.ts` in TADSS07b),
  `advertising/funds/**`, `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts`,
  `templates/crm/**`, `tools/checks/**`, `docs/design/**`, `docs/plan/**`, `autobuild/specs/**`, an applied migration of
  another track. A need there: `STATUS: BLOCKED` with the exact need.

## 4. Rules of the track

- **No call to an advertising platform or to Stripe, no real credential, nothing that spends money, no screen, no browser
  test, no feature key switched on, no deploy.** A screen a step would need: one line in the report for
  `autobuild/UI_DEFERRED.md`.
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
  by TADSS10a (its brief says why). **A step that was cut in two** (09a/09c, 10b/10c, 11b/11c, 14/14b, 15d/15c, 16/16b, 17/17b, 23/23b): a
  case that names the first and can only run in the second gets the second as its `step`, set by the first, with a DECISIONS line.
- **The tenant's lock** is `lockSettings(tx)` of `core/settings.ts` (TADSS12a), always the first; then `ads_months`, `ads_funding`,
  `finder_shares`, limits, accounts, changes, objects. The share of lead finding is read only through `budgetTotal`.
  Where a brief names the hand-over at `24c34d597` and git does not know it: `git fetch origin claude/final-build-tlfr`.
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
- **One step at a time** in this track: the tool keeps one current step, and a full run needs the machine.
- The shared lists: `packages/db/src/{tenant-tables,contract,platform-api,index}.ts`, `packages/db/src/schema/*.ts`,
  `packages/db/test/{tenant-rows.ts,tenant-tables.test.ts,client-role.extras.json}`,
  `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/{client-functions,platform-api}.test.ts`,
  `packages/server-admin/src/{procedures/delete.ts,restore/outside.ts}`, `packages/i18n/locales/*.json`, `docs/DECISIONS.md`. Other tracks
  add lines there too: add yours at the end of the list they belong to, change nothing else.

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

A binding that uses none of it behaves as before; a test of TADSS10c proves it for the five simulated wires.

## 8. Changed against the spec: stopping never depends on the billing stage or the plan

Decision of the chain session, 23 December 2026. It replaces the point "A feature key switched off while campaigns run" of Q41.1143.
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
- `advertising.stop` and `accounts.disconnect` have the feature `core` and `lockExempt`.
- What must work at every stage **pauses or removes, never lowers**. A lowering that cannot leave becomes a pause.
- A feature lost while campaigns run: the watch stops the tenant (cause `stopped`, reason `feature_off`), at most 3 hours later, tells
  the tenant once (`advertising.stopped`) and staff once (`feature_off_running`). **The money received stays in the tenant's funds
  under the usual refund rules**; TADS books, moves and refunds nothing because of it. Having the key back starts nothing.
- **What was open ends by itself:** pauses are read back, the last days are read, settled and booked, then `advertisingSettled` is true.
- **For TADY:** so a refund or a deletion waits for the last days as after any stop, no longer. Only when the door refuses a read does it
  wait until staff give the key back; an alarm says so. **A trial that ends unpaid is closed by `billing_advance` in the database, past
  `tenants.close`, and a closed tenant runs no job:** the watch stops advertising when `close_at` of `billing_state` is less than 48
  hours ahead, so the money's last work has at most those 48 hours before the closing.
- **For TADA:** a stop with `feature_off` is a stop like any other: state `stopping`, then `off`; plan nothing.
- **For TADO:** show the reason, and whether days are still open; the override is only for a read that was refused.

## 9. Screens (the owner's order 79; pull request 159 is in `main` since 23 December 2026, 19:03 UTC)

"No screen" in section 4 and in the briefs ends for this track: it has no row in `autobuild/UI_DEFERRED.md` and adds none. The screens
its design gives it (the terms before `advertising.start` and again for newer terms, TADSS07a and 19d; those of 25c, 26a and 26b) are
built by the track. **TADSS01 merges `main` with `autobuild/designs/vanyre/` and takes commit 4af85186c; until then no step builds a
screen**, and the orchestrator adds the screen steps to the plan before TADSS33. A brief that says "one line for UI_DEFERRED.md" now
means: one line `Screen:` in the report, from which that step is written. Shell, navigation and tokens belong to TUI01.

## 10. What TADH reported when it was ready (24 December 2026; use it once TADH is in `main`)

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
