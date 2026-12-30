# TADM: what every step shares

Written by the planning agent on 22 December 2026. When texts disagree: the merged code wins; then section 6 of this file; then
`autobuild/SPEC.md`; then `docs/design/part-41.md`. Read only the parts your brief names: `node autobuild/steps/tadm-checks.mjs part 1
4 6.10 7.deposit-amount` prints sections 1 and 4, point 10 of section 6 and that file of section 7. Requirements:
`node autobuild/steps/tadm-checks.mjs req Q41.1201 …`; not the whole spec.

## 1. The gate, and what you run

A full `pnpm verify` takes 1,000 to 1,900 s here, longer than a gate may. So the gate of every step, free or not, runs the step's
own checks, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of **one full run
that the builder made** (`autobuild/CHAIN_C.md` difference 8, `autobuild/CHAIN_E.md` difference 12):

- `pg_ctlcluster 16 main start` first. **Once, last**, when every other "Done when" item holds:
  `mkdir -p .tmp; nohup node autobuild/steps/tadm-checks.mjs save <step id> > .tmp/save.log 2>&1 &`. Wait for it in calls of under
  ten minutes; never end your turn while it runs. It writes `autobuild/reports/<step id>.verify.json` (never edit it) and prints
  `Verify: exit 0 in <s> s (…)`: copy that to the start of a line of your report. A later change of code makes it void.
- A run with a failing test is not `exit 0`. A failing test of this track is mended at its cause. A test this track does not touch:
  run that file alone; when it passes alone, add a line at the end of `autobuild/FINDINGS.md` (id `TADM-F<n>`, file, test, how many
  runs, that it passes alone), say it in the report, and run `save` again. **A step never closes on a red run.**
- **A full run has the container to itself**: no second test run, builder, reviewer, server or browser beside it.
- **Small steps of one package may be one step** (order 1031, point 2): one entry in the plan, named after the first, with the union of
  `covers`, `checks`, `depends_on` and "Owns". Each part is built and reviewed by its own brief; the report and the review have a heading
  for each part, and there is one full run and one gate for all.
- Never raise a limit, loosen, skip or remove a test, or add a retry or a timeout. A test ends in under 5 s.
- The long proofs (KAD17, KAD22, KAD23, KAD24, KAD25, KAD2) run through `node autobuild/steps/tadm-checks.mjs proof <name>`,
  which records a run with a hash of all code; on exactly the same code the gate takes the record.

**A reviewer does not run the full `pnpm verify`**: it runs the step's own checks and the three `--only` phases. When it changed
code, its report has the line `Changed after the full run:` that names every changed file by full path (one line).

**For the orchestrator** (this wins over `autobuild/ORCHESTRATOR.md` where they differ):

- **Models.** `models` in the plan ends with opus, so "the strongest model" of `ORCHESTRATOR.md` and of the retries is Opus: Fable is
  never started by a retry. The plan writes the four review steps TADMS10, TADMS17, TADMS22 and TADMS31 as opus, high. **Start exactly
  these four builds on Fable at high**, whatever the action prints, while the week's Fable usage is under 70 %. Otherwise start them
  on Opus at high and write a line into `autobuild/FABLE_OWED.md` (`autobuild/CHAIN.md`, "When Fable is at its usage limit").
- **The reviews of the money steps are Fable's too** (chain session, 25 December 2026), at high, under the same limit: start the **review** of these
  steps on Fable, though the plan writes opus: TADMS07c (whose account a request is), 20e, 18d, 20d (these three first of all: they mend rules that were wrong about money), 18e, 25a, 25b, 18c, 19a,
  19b, 19c, 20c, 21 and 27. Their builds stay on Opus. The other reviews are Opus's as the plan says.
- **The plan and the briefs stand still while a step is issued.** `plan.json`, `steps/` and `specs/` are never committed while `ab.mjs`
  has a step issued (it judges a step by the plan it was issued with): first close the step, then commit them and run `ab.mjs replan`.
  A review made in a lane goes before the join, so that the one full run covers what it changed.
- **The full run of a review step is yours**, because a Fable agent must not spend its time waiting: when its agent has ended, run
  `node autobuild/steps/tadm-checks.mjs save <step id> --report` (it runs the full `pnpm verify`, records it and adds the line
  `Verify:` to the report), then the gate. Red in a test outside the track: the rule above, by you.
- **The pause.** After the gate of TADMS06c, the end of the second free half (section 6, point 29; until 25 December 2026: after TADMS00), run
  `node autobuild/ab.mjs pause "waits for <tracks>"`. Resume only when `origin/main` holds
  what the next step's `needs` asks and is merged in here (section 5 has what that merge has to add); do the same before every later step whose needs are not there yet.

## 2. Free steps and waiting steps

- The title and the line `Mark:` say it. **A free step** uses only what `main` had on 22 December 2026 (`7cdb2546`). It imports no
  `@erp/ads`, no `@erp/ads-wire-*` and nothing below `packages/server/src/advertising/` outside `managed/`; it names no feature key
  `advertising.*`, no table or function of another track; it never copies, stubs or guesses a piece of them. The gate runs `free`.
- **A step of the second free half** (title `[free since 25 December]`, milestone M1b) uses TADH, TADK or TADT, which are in `main` since
  25 December 2026, and nothing of TADS or TADY. The gate runs `needs` for the first three and `apart` for the last two: section 6, point 29.
- **A waiting step** names what it uses itself and must be in `origin/main` first (what its earlier steps needed is there already); `main` is then merged into this branch by the track session. The
  gate runs `needs`. Step TADMS01 checks every name and writes the differences to `docs/DECISIONS.md` ("TADM: names that differ from
  the specs"): **read those lines before you use a name of another track.** A missing name with a small substitute (an export, an
  optional member) is added in TADS's folder by the step that needs it and named under `Also changed:`. A missing behaviour of the
  claim, the guard or the transport: `STATUS: BLOCKED` with the exact need.
- **The proof of a Page (Q41.1234) is built in one step, TADMS16b.** Another requirement that points to it: build your part and leave
  the pointer to TADMS16b. The columns stand in 4120 from the start, the attack cases in TADMS02a.

## 3. Two steps at once

**Lanes (chain C, 23 December 2026; this wins over what follows and over "Beside:" in the briefs).** Steps whose needs are done and that
share no file are built side by side, also with a database: `autobuild/steps/lane.sh` gives each lane a git worktree
(`/var/tmp/tadm-lanes/<n>`) and a PostgreSQL of its own on the usual port, in a private namespace.

- **A builder in lane n** works in that folder and runs every command that starts Node, a test or the database as
  `/home/user/System_infra/autobuild/steps/lane.sh run <n> <command>...` (it stands in the lane's folder; for a pipe or several
  commands: `run <n> sh -c '...'`). Without it the command would reach the main database. A builder or reviewer in a lane never runs `save` or a full verify; its report has no line
  `Verify:`; it does not touch `docs/DECISIONS.md` or `autobuild/FINDINGS.md`: its lines stand in its report under
  `Lines for docs/DECISIONS.md:` and `Lines for autobuild/FINDINGS.md:`, ready to be copied. It leaves its work uncommitted.
- **In the main checkout** a reviewer or builder runs such commands as `autobuild/steps/lane.sh main <command>...`.
- `lane.sh` lets at most two short runs go at once and keeps all of them out while a full run (`lane.sh full`) goes. A command that
  waits is not stuck: a full run takes up to half an hour. Start it in the background, go on writing or reading, and look again in
  calls of under ten minutes. Never go around the lock.
- **Slow commands side by side.** Every test and check still runs, as often as before; only the waiting gets shorter. Commands that do
  not depend on each other go into one call, each with its own log and exit code, for example
  `lane.sh run <n> autobuild/steps/phases.sh` runs typecheck, lint and check at once; the gate uses it too.
  **These three run in one lane at a time**, or the memory runs out (exit 137 is no result): `flock /var/tmp/tadm-lanes/lock/phases
  /home/user/System_infra/autobuild/steps/lane.sh run <n> autobuild/steps/phases.sh`, also where a brief names the phases one by one.
  Scripts and copies of your own lie in a scratch folder of your lane, never in one that lanes share.
  Look at every exit code. Long test folders are split into two runs that share no file, never more than two at once in a lane. A script you write
  to check or measure ends in about a minute, unless a reliable answer needs longer. A run that fails under load on a time limit: run that file
  alone before you call it a failure or a pass.
- **The review of a step is made in its lane, before the join** (24 December 2026): by an agent that did not see the work, on the model
  section 1 names, at high effort, with its report beside the builder's. Then the one full run covers the reviewer's changes too. The gates stay as they are.
- **A review runs and tries to break** (rule of the chain session, 24 December 2026): the step's own tests, at least one planted fault in
  each rule or function that matters (a test must catch it; it is taken out again), and every changed procedure, function or table
  followed to all its callers and readers. The report ends with two lists, `Ran:` and `Read:`. One that ran nothing is done again.
- **Lock order of managed advertising** (TADMS04's review, TADMS05c): the tenant's row, then its slots by id, then its tasks. A function
  that writes a task for a tenant, or reads its row, while it holds a slot locks the tenant's row (`for key share`) first; several
  tenants in the order of their ids. Test a function that locks against the real `deleteTenant` in both orders.
- **Report labels:** each answer begins on the line of its label (`Provides: a.ts (x), ...`); run the plan's `report` command yourself.
- **Joining, by the orchestrator:** when `ab.mjs` has issued the step, points 5 to 7 below, with `git apply --3way`; both sides of a shared list stay. `autobuild/steps/join.sh <n> <step id>` does it and makes the full run, the gate, the review and the commit, one full run and one
  independent review for every step as planned.
- **The one full run may be made in the lane instead**, by the orchestrator, after the review, when the lane stands on the current commit:
  `autobuild/handoff/TADM/tools/lane-save.sh <n> <step id>`. The record `autobuild/reports/<step id>.verify.json` is copied at the join with the
  report, and no second run is made; the gate takes it only while the step's code is the same. So it is also where a brief says "when your
  work is joined".

A brief with `Beside: <id>` is one of a pair; the pairs stand as neighbours in the plan. The first of the two is built in the main
checkout as always. The second one (it touches no database table, migration or shared list) may be built at the same time. This is the
named exception to "Run two build agents at once" in `autobuild/ORCHESTRATOR.md`; every other step is built alone.

1. The orchestrator makes a git worktree outside the checkout at the current commit (`git worktree add --detach <path>`), runs
   `pnpm install --frozen-lockfile` in it, and starts the second step's builder there with the prompt `ab.mjs` uses for a build, the
   root replaced by the worktree's path, on the model the plan names.
2. That builder leaves its work **uncommitted**, runs its own test files there, and **never `save`, a KPI or a full verify**. It does
   not touch `docs/DECISIONS.md` or `autobuild/FINDINGS.md`, which the first step writes too: its lines stand in its report under
   `Lines for docs/DECISIONS.md:`. Its report is written without the line `Verify:`.
3. The first step closes as always: `save`, gate, review, commit.
4. The gate's answer, or `node autobuild/ab.mjs next`, issues the second step (it deletes an old report of it, so nothing is copied
   before). Start no agent for it, unless the second needs changes because of what the first one did.
5. Now its diff (`git -C <path> add -A -N .`, then `git -C <path> diff --binary HEAD -- . ':!autobuild/reports'`) is applied
   **uncommitted** to the main checkout with `git apply`, its report is copied, its lines are added at the end of `docs/DECISIONS.md`,
   and `pnpm install --frozen-lockfile` runs.
6. With no agent at work, `node autobuild/steps/tadm-checks.mjs save <step id> --report` runs in the main checkout; then the gate, the
   review and the commit as for every step. `git worktree remove --force <path>` at the end.
7. A conflict, or a red run caused by the join: the step is built on in the main checkout by a builder that gets the failure.

`scope` and `verified` fail in the build phase when the step has no uncommitted file besides its report: a step that was applied and
committed by hand, or never applied, does not pass.

## 4. Rules of the track

- **No call to an advertising platform or to Stripe, no real credential, nothing that spends money, no screen and no browser test, no new
  feature key, permission or alarm code of the advertising server (but the task `alarm_wire_amounts` of section 6, point 35), no deploy.** The screens are two tracks of their own, TADU1 and TADU2
  (section 6, point 33); the one new alert rule for staff is TADMS25a's. **No step of this track needs TADY** (point 38).
- **The vendors' documentation sites can be reached from this session** (`autobuild/CHAIN_E.md` difference 7); the line "Network" of
  `autobuild/RULES.md` is out of date for them. Try each page a brief names (WebFetch, else `curl`); when one fails, quote the error
  in the report. Reading only, never an API.
- **Folders.** `managed/` is `packages/server/src/advertising/managed/`, tests are below
  `packages/server/test/advertising/managed/`, `T` is `pnpm test packages/server/test/advertising/managed`. No file is made in
  `advertising/accounts/`, which this track shares with TADI; who is merged second keeps both sides of an edit there.
- **Size.** Aim at 770 changed lines of code and tests. A step that would pass it by much and has a clean cut: finish the first
  half whole, report `STATUS: BLOCKED` with the cut. Table-driven tests keep it small. Never cut a rule to fit.
- **Money** is whole minor units: `bigint` in the database, a safe integer in code, with a currency. What limits spending rounds
  against us. **An instant** is an ISO 8601 text in UTC, the form TADS's `adsNow()` answers; a day is `YYYY-MM-DD`, a month
  `YYYY-MM`, in the account's zone. **Every function that decides takes `now`.** No file of `managed/` calls `Date.now()` or
  `new Date()` without an argument, or uses SQL `now()` but in `updated_at = now()`: a test of TADS reads the folder for it.
- **Writes** of tenant rows only through `commitChange`, one audit row for each change of state. It wants at least one event: where
  the spec names none, use the topic your brief names, with ids and codes only. `commitChange`, a claim or a definer function is
  never called while a request is open, and no request goes out while a transaction is open.
- **Never in a task, event, audit detail, log line or job payload:** a name, an address, a phone number, an amount, a token, a
  platform's message, another tenant's id, **the text of a note of staff** (it stands in its own column and nowhere else: a tenant's
  audit log is exported and kept).
- **This repository is public** (order 685): how a fault that is in `main` and not repaired there can be used never stands in a pushed
  file: number, area, severity and who repairs it; the rest goes to the orchestrator by message.
- **No `URL.canParse`** in code you add or change (order 679: after some thousand calls it answers wrongly for good): `new URL` in a `try`.
- **Known reds of `main`** outside this track: orders 723 (6) and 764 (4) of the board (`node autobuild/coord.mjs orders`). Name the
  file in the report, weaken nothing, run that file once more alone.
- **The acceptance core is full** (order 764): no suite is added to `tools/accept/suites.json`. KAD17, KAD22, KAD23, KAD24 and KAD25
  have their own commands and are named "not in the acceptance run yet".
- **Ids** from `newId()`. An id from outside is looked up in this tenant's rows before use; another tenant's reads as "not found".
- **Use what exists** (builder rules 14 and 15). The report's line `Rule 14:` names what was used or looked for. This track needs no
  new package but `fast-check`, a development tool (section 6, point 9).
- Built-in text of this track: `managed/locales/en.json`, read by `managedText(key, vars)` of `managed/text.ts` (made in TADMS12a
  after `packages/server/src/inbox/text.ts`).
- Test tenants: `createTestTenant`, `purgeTenant`, `withConn`, `grantTenantFeature` of `@erp/db/testing`; a file cleans what it made
  and counts only its own rows (`docs/HOWTO.md`, "Write a test that runs beside the whole suite"). A file that changes
  `platform.ads_managed_settings`, counts all slots of a platform or runs simulated days works in a database of its own: made once
  per file in `beforeAll` with `createFromScratchTemplate`, dropped in `afterAll`; pattern
  `packages/server-admin/test/staff-roles/scratch.ts`, after the merge TADS's `test/advertising/sim/world.ts`.
- **Attack cases** (`managed/attacks/*.json`, step TADMS02a). The gate runs `attacks --step <step id>`: every case with your id must
  be called as `managedCase('<id>')`, that literal form, in a test. Find yours first:
  `grep -n '"step": "<step id>"' packages/server/test/advertising/managed/attacks/*.json`. A case your step really cannot run gets a
  later step whose checks run `attacks --step`, with a line in `docs/DECISIONS.md`.
- Expected results (`managed/expected/*.json`, `managed/attacks/*.json`) are never changed to fit code. One that is wrong by the
  spec: correct it, and the report says which, and why by the spec's words.
- `docs/DECISIONS.md`: a choice of yours is one line `- <step id>: …` at the end, under `## Final build, track TADM` (add the heading
  once). In `autobuild/` you write only your report and `FINDINGS.md`.
- A frozen file (`packages/*/test/contract/**`, `docs/contracts/**`) is not expected to change. If a list there must grow:
  `docs/HOWTO.md`, "How to change a frozen contract", `pnpm contract:record`, clause and reason in `docs/DECISIONS.md`, and the
  reviewer lists the full path.
- A file outside "Owns" that had to change: one line `Also changed:` in the report with its full path and the reason. Otherwise the
  check `scope` fails.

## 5. Migrations and the shared lists

- Ours: `tenant/4120_ads_managed.sql` (TADMS03), `platform/4121_ads_slots.sql` (TADMS04), `platform/4122_ads_tasks.sql` (TADMS05a),
  `platform/4123_ads_daily_look.sql` (TADMS05b), `platform/4126_ads_closed_accounts.sql` (TADMS05c). `4124` and `4125` are kept for what
  TADMS01 and TADMS10 may ask for. **Our numbers are 4120 to 4126 and no other** (chain session, 25 December 2026): what `autobuild/SPEC.md`
  says of 4127 to 4129 is out of date. What was missing goes into our own files, which
  are not in `main` yet, **in one step, TADMS05d, and in no other**: every database that has 4120 or 4123 refuses the changed file. **The spec puts the invoice lines and the functions of the daily look into 4122**; they have a file of their own so
  that no step is twice the size it should be. TADMS05b writes that line into `docs/DECISIONS.md`; TADMS32's `Deploy:` names five files. The
  migrator applies every file not yet applied, whatever
  its number: on a fresh database 4120 runs after TADS's 4110 to 4119, on ours before them. So **a file of ours names no table,
  column, function or type of another track.**
- `pnpm db:migrate` and `pnpm db:migrate --target test`. A migration applied once refuses a changed file. Until the track is merged,
  a mistake in one of our files is corrected **in the file itself**; then every local database is rebuilt. `autobuild/steps/rebuild.sh` does it in the main
  checkout (it drops each name under `databases` in `tools/db/lib.mjs`, the targets `multi` and `moved` among them, then `pnpm db:setup` and both
  `db:migrate`), and `join.sh` runs it before each full run. A lane gets its cluster anew from the seed with `lane.sh reset <n>`: do that for **every** lane
  after such a step is joined, before the next step is started in it.
- **`main` is merged up to `c504fa1d67`** (30 December 2026; `autobuild/reports/TADM-merge-main.md` and its review). `tenant.ads_advertisers` is of the
  kind `keep`, so it stands in none of the lists of the restore; `utcText` and `afterSql` are private to the record store and nothing of ours needs them.
  From here on: a tenant procedure needs its row in `packages/server/src/assistant/rules/advertising.ts` with its titles; each tenant table or column
  its line in `packages/server-admin/src/lifecycle/export-columns.ts`; a website is read through `readKnowledge`; `URL.canParse` is refused; money at a
  platform holds a deletion through `progress.waitingFor` `ads_money`; words of trades only in `trades.json`.
- Additive only; `docs/HOWTO.md`: "Add a tenant table", "Add a table that names a tenant outside schema tenant", "How to add a
  definer function".
- The shared lists: `packages/db/src/{tenant-tables,platform-api,contract}.ts`, `packages/db/src/schema/{tenant,platform}.ts`,
  `packages/db/test/{tenant-rows.ts,client-role.extras.json}`, `packages/server/test/isolation-inputs/platform-api.ts`,
  `packages/server/test/isolation/{world.ts,client-functions.test.ts,platform-api.test.ts}`,
  `packages/server-admin/src/{lifecycle/delete.ts,restore/outside.ts}` (`deleteTenant` moved there from `procedures/delete.ts` in main, T11F) and
  `packages/server-admin/test/export-delete/export-delete.test.ts`. Other tracks add lines there too: add yours, change nothing else.

## 6. Settled by the plan, where the spec is open or the running tracks differ from it

1. **The platform functions take the time.** The spec's signatures have none, and "no decision reads another clock than `adsNow()`".
   So every function of 4121 and 4122 that stamps or compares a time has a last argument `p_now`, required, null refused; `run_at` of
   the daily look is that argument there. They do not check it against the database's clock: a false time could only disturb growth
   limits and the age of a task, and TADS's check is in 4115, which our files may not name. TADMS10 judges this.
2. **`registerManagedAccount(db, actor, input)` commits by itself** in TADS's plan (TADSS11a), so the record of Q41.1223 step 5 cannot
   be one transaction. The order is: `ads_slot_used`; `registerManagedAccount` with our `accountId` (the same id with the same values
   answers the row that is there); then `made`. A kill between them leaves `sending`, which the read-back finishes.
3. **Routes** (TADSS05c, 11a) have a claim id: `withRoute(db, { platform, kind, externalId, accountId }, commit)` claims, runs the
   commit and releases on failure; `routeClaims` and `releaseRoutes` give them back at a closing. A managed account keeps its route
   `account` for good (`kept_closed`).
4. **TADS's daily `tidyRoutes` releases a route older than an hour that no account row uses.** This track claims a Page weeks before
   its account exists. So TADMS16a adds one port in `advertising/accounts/routes.ts`, through which `tidyRoutes` also counts the
   Pages of our open requests as in use. The spec sees this only for TADI's `matchRoutes`. It is a third place edited in `accounts/`.
5. **A stop at the level of one account** is TADS's `stopIn(tx, { level: 'account', accountId, cause: 'system_<code>', … })`, ended by
   `endSystemStop`, which ends no stop of staff, the tenant or the watchdog. `stopAdvertising` stops the whole tenant and is not it.
   The identity on an account row is set with `setManagedFacts(tx, …)`, its status with `setAccountStatus(tx, …)`.
6. **`advertising.account.changed` has two payloads**: TADS's life of an account sends `{ accountId, status, needs }`, this track
   `{ accountId, platform, state }`. The spec's topic stays (TADA listens to it). Who reads the topic checks which member is there.
7. **`ads_due`**: TADS's plan gives its table all nine kinds, `accounts` and `deposits` among them, so 4122 does not touch it. TADMS01
   checks it; `connects` checks at the end that the last list written still holds both.
8. **`FLEET_RULES`**: a test of TADH wants its rule `ads_wrong_account` last. Ours stand directly after `ISOLATION_DEFECT_RULE`.
9. **`fast-check` 5.0.1** is not in `main` (the spec says it is in the catalog). TADK and TADY add it on their branches; TADMS18a
   writes the same lines (`autobuild/CHAIN_E.md` difference 10).
10. **Columns the rules take as input and Q41.1201 does not name**, all in 4120, instants of the decision clock (never `updated_at`):

    | Table | Column | Who needs it |
    | --- | --- | --- |
    | requests | `reason_since` | how long it waits for its present reason (Q41.1217, 24 hours and 7 days; `waitingSince`) |
    | requests | `last_complete_at`, `looked_at`, `paused_seconds` | `judgeSearch`, `nextLookAt`: the last complete read; the last look, so that a look that was not allowed adds the time since it |
    | requests | `identity_asked_at` | asked in this round (Q41.1231), the reading times after it |
    | requests | `identity_wanted jsonb` | the Page named while its route was refused: id, name, proof, instant; tried again after 2 minutes (Q41.1230), and after a new round. **It stays when the Page is taken**, because no other column has the Page's name: one whose id is `identity_id` is not wanted any more (TADMS16a) |
    | requests | `identity_none_at` | the first of two reads that said `none` (Q41.1232), and the 30 days after it |
    | requests | `identity_signed_by`, `identity_lease_until` | which connection listed the Page last; two callers share one list (Q41.1234) |
    | requests | `look_asked_at`, `identity_looked_at` | when the customer last asked for a fresh look, and when our access was last read whole (TADMS16d, 16e) |
    | requests | `close_tried_since`, `close_sent_at` | closing: 10 days, and "step (4) was not sent" (Q41.1250 to Q41.1252) |
    | deposits | `ended_at` | set with `done` and `failed`; "read after the last deposit ended" (Q41.1241, `leftMinor`) |
    | deposits | `balance_since_minor` | `judgeDoubt`: the highest (money in) or lowest (money back) balance read since `sent_at` |
    | deposits | `last_complete_at`, `looked_at`, `paused_seconds` | `judgeDoubt`, `nextLookAt`, as for a request |
    | deposits | `is_transfer boolean not null default true` | false on an `outside` row whose entry had `transfer: false` (point 14) |
    | deposits | `note` | the staff's note, at most 500 characters |
    | deposits | `net_minor` | `netMinor` of the pair (`matchTransfers`): TikTok's amount without tax, null while the entry may be another deposit's (point 31) |
    | balances | `readings` | the dated readings from which a write-off follows (section 7, `deposit-gap`); beside them one entry marked `suspended: true`: since when the account is suspended |
    | balances | `min_in_minor` | the smallest amount in, beside `max_back_minor` |
    | balances | `transfers_long_read_at` | the start of the last complete read of 35 days: `readListFrom`, and the only `listReadAt` of a write-off or of a word of staff |
    | balances | `small_since`, `back_since` | 24 hours until `deposit_small`, 7 days until `deposit_stuck` |
    | balances | `back_asked_at`, `back_asked_minor` | staff asked money back (null amount: all) while another deposit may be open |
    | balances | `unreadable_since`, `closed_by_hand_at`, `closed_at` | when a closed account's balance counts as 0 and `seenMinor` is left out (Q41.1243); the 90 days |
    | advertisers | `no_answer_since` | since when the provider of wanted platforms answers null (Q41.1217) |

    What the rules take from elsewhere: spending, costs, limits, funds and the last pause from TADS (TADMS18c reads them); `hasRoute`
    from TADS's routes; the currency that was sent stands in `advertiser jsonb`; `balance_read_at` is the instant the balance was
    **asked for**; `waitsFor` follows from the reason; `now` from `adsNow()`.
11. **The staff side sends nothing.** A staff procedure writes rows and queues a job.
12. `pnpm accept:run --only verify` is stopped at 1,000 s; the builder's `save` run stands for it in TADMS32.
13. **`sendManager` has one more member** than the spec quotes (TADHS15): `target?: { id: string; owned(id: string): Promise<boolean> }`.
    A call that names something beside our manager (TikTok's balance, transfer, list of transfers and closing; LinkedIn's closing; the
    Page or organisation at Meta and LinkedIn) is `wrong_account` without it, and when `owned` does not say `true`.
14. **`TransferEntry` has a member `transfer`** that Q41.1206 lacks: false when TikTok's page does not say that this type of
    transaction is a transfer. Such an entry is never matched by amount; it becomes a row `outside`, `done`, `is_transfer` false, with the
    task `deposit_outside`. **It counts on the strict side until staff settle it:** in `putIn`, `outAtReading`, `lossRoom` and
    `leftMinor` a negative row with `transfer` false has **not** come back, a positive one has been put in. Else advertising that
    TikTok lists as -60 before any figure shows it would free 60 to be sent again (paid 100, sent 160). `deposits.settle` (TADMS27)
    settles it: `was: 'done'`, it was a transfer: `is_transfer` true; `was: 'failed'`, it was none: `failed`, `failed_how` `staff`, and
    it counts for nothing. Both end the task. An `outside` **transfer** that is really the entry of a row of ours is given to that row (`entryOf`, TADMS20d): the row
    then holds the entry and the `outside` row is `failed` by `staff` with the id `given:<id>`. `tasks.done` ends only the task; the row stays counted as before. Such a row has its
    `transaction_id`, so reading its entry again (rule 1) changes nothing in it, whatever its state. An entry of money back whose amount with
    tax is not below 0 is taken as such an unclear one too.
15. **`force` on a request in doubt** (`unknown`, Q41.1253): its slot becomes `used` with a null `external_id` and a null `tenant_id`.
    The table allows it, it counts under the limit for good, and the daily look never calls it gone.
16. **`ads_task_put` on an open task raises `count` and also replaces `params`**: the names of missing members and the numbers in a
    task change while it is open. Q41.1260 says "raises `count` only". **`p_params` null keeps the params that stand** (an empty object for
    a new task), so that whoever only puts a task does not wipe the number another job wrote. **`subject`** is also set for `smart_plus`: our
    `account_id`, although Q41.1202 says "empty for every other code", because a tenant can have several connected accounts (TADT2 puts the
    task for these); and for `deposit_stuck` (TADMS21), else a second account of the tenant takes over the one open task of the first. No table, function or check ties a code to a subject, to a managed account or to a request.
    **Whoever puts `deposit_unclear`, `deposit_loss`, `deposit_small`, `deposit_stuck` or `portfolio` gives `accountId` in `params`**: else
    staff see no account, because the present request may be of a later one (TADMS26a).
17. **A new round** (`beginAgain`): `round` + 1; new `marker` and `account_id`; `state` `waiting`. **Kept:** `platform`, `created_at`, `look_asked_at`,
    `wanted_by` and `barred_at` (only `wantAccount` changes these two). **Cleared:** everything else, namely `attempt` and
    `missing_reads` to 0, `paused_seconds` to 0, `hold` to false, and to null `sent_at`, `last_complete_at`, `looked_at`, `advertiser`,
    `error`, `external_id`, `parent_external_id`, `made_how`, `billing_ready_at`, `extra_ready_at`, `first_read_at`, `next_at`,
    `identity_looked_at`,
    `made_at`, `opened_at`, `leave_at`, `close_tried_since`, `close_sent_at`, `passed_over_at`. `reason` and `reason_since` are set
    anew. The identity: the route of the Page went back when the last round ended, so the old Page goes into `identity_wanted` (it is
    claimed and proved again, nobody is asked twice), `identity_id`, `identity_state` and `identity_proof` are cleared by point 18.
    **A claim** of a request sets `missing_reads` and `paused_seconds` to 0, `last_complete_at` and `looked_at` to null; a claim of a
    deposit sets `reads` and `paused_seconds` to 0, `balance_since_minor`, `last_complete_at` and `looked_at` to null.
18. **When a Page is set, replaced or cleared**, one function writes, in that transaction: `identity_proved_from`,
    `identity_signed_from`, `identity_signed_at`, `identity_staff_at`, `identity_missing_at`, `identity_none_at`, `identity_asked_at`,
    `identity_signed_by`, `identity_lease_until` and `identity_looked_at` to null, `identity_state` to `none`, `identity_proof` to the new Page's proof or, when
    it is cleared, to null, and `identity_changed_at` to now. The table's check demands for a row without `identity_id`: state `none`, no
    proof, and all of these null **but `identity_changed_at`**, which says when the Page went.
    `identity_none_at` is also cleared by every answer but `none`. A proof is written only `where identity_id =` the id that was
    asked for.
19. **TikTok's list of trades** (`listTrades`) is read once a week by the daily look and kept in `platform.ads_managed_settings` under
    the key `tiktokTradeList` (`value` is at most 256 KiB, a check of 4121; `ads_trades_put` alone writes this key, never
    staff). `managedSettings.get` shows it beside `tiktokTrades`, so that staff can match our trades to TikTok's numbers.
20. **`open_by_hand` for a platform's limit** is one task without a tenant: TADMS13c puts it with `p_params` null; TADMS24 sets its number
    from `ads_slots_waiting` and ends it at 0. That number is the waiting slots and the `held` ones taken more than 24 hours ago: a
    request refused for `quota` keeps its place. A slot does not know the reason, so a request long in doubt is counted too.
    `center_empty` is put the same way (TADMS21 with null, TADMS24 with the number).
21. **A TikTok account with a payment portfolio** (`readBalance` answers `billing` with `shared_portfolio` or `payment_portfolio`) can spend
    the portfolio's money without any deposit of ours. It is never opened (TADMS15b). One that is open is stopped with `stopIn` for the
    account, cause `system_portfolio`, and has the task `portfolio` (TADMS19b), also while `deposits.on` is false. A clear reading without
    a portfolio ends task and stop (`endSystemStop`); an unclear one ends nothing. Q41.1241 only withholds the deposit.
22. **TikTok accounts linked to our Business Center** (Q41.1233) are read with a fifth extra that Q41.1206 lacks, `listLinkedIdentities`
    (section 7, `extras.ts`), and through `sendManager` only. The wire's `listIdentities` cannot do it: it takes `ctx.accountId`, which is
    our Business Center in `askManager`, for the advertiser, and begins with a kind that does not name our manager. The list names the
    TikTok accounts of **every** tenant. So it is asked for only with the ONE id that staff
    entered for this tenant's request (`identities.enter`) and whose route `page` is free or already this tenant's; one function of TADMS16a
    compares the list with that id and answers `linked`, `not_linked` or `unclear`. No other
    id, name or count leaves that function: not to a row, task, event, audit row, log line or answer, staff included. TADMS07 builds the
    operation, TADMS07b its row at the door, TADMS09 the name. **At the tenant's door `/identity/get/` is refused for a managed
    account**, whatever `objects.owned` says, and so is our Business Center in the query of any request (TADMS07b). At TADH's `783d0a829` both
    still pass when `owned` says yes, and a list of the kind `TT_USER` passes without it. The body of an ad names our Business Center
    rightly, with `objects`.

23. **A managed account of a closed tenant cannot spend again** (rule of the chain session, 23 December 2026: it is our money). It goes before
    Q41.1251, Q41.1253 and design A24 where they say "paused and left". Three nets, in this order:
    - **Removed, not paused.** Step (4) of leaving begins, at every platform, with `set_status` `removed` for every campaign of the account that
      is not removed, after the pause is confirmed and the last days are booked, and **before** the row says `closed`. A removed campaign
      cannot be switched on again; that is all it proves: a new one could still be made. TADS's change path sends it.
    - **Closed or capped, where a platform can.** What really exists:

      | Platform | Close | Cap | So the last net is |
      | --- | --- | --- | --- |
      | TikTok | `closeAccount`, 3 days after the last delivery | none; the balance is the limit | closing |
      | LinkedIn | `closeAccount` (`PENDING_DELETION`), 35 days after our closing, so that the month's invoice is there | none | closing, until then the daily look |
      | Meta | none in the interface, by hand | `setAccountCap` with `moreMinor` 0 | the cap |
      | Google | none in the interface, by hand | **none**: `setAccountCap` always refuses; only with invoicing, by TADG2's `accountCapFor` | the daily look alone |
      | Microsoft | none in the wire, by hand | **none** | the daily look alone |

      Nobody writes "capped" or "cannot spend" of an account at Google or Microsoft. The kernel's `hardLimit: 'cap'` for Google
      (`CAPABILITIES`) is true only with invoicing (TADG2): no step of this track reads it as "capped".
    - **Looked at every day** until it is gone (point 24).
    `tenants.close` waits until leaving is over (new code `campaigns_left` of `managedIdle`); `force` waits for nothing, and point 24 removes
    afterwards. The figures of past days stay after a removal at Google, Meta (archived, never deleted) and TikTok by their wires' notes; for
    LinkedIn and Microsoft no page says so, therefore the last days are booked first. **A customer that wants its Google account** gets it
    before leaving starts (staff change who pays and end the link to our manager); after it the account holds figures and no campaign that
    can run. No history is promised anywhere.
24. **The look at closed accounts is a job of the platform** (`managed/watch.ts`, TADMS24b): it reads `platform.ads_slots` and nothing of a
    tenant, runs for no tenant, and takes the tenant id of the cron route as TADH's `ads-managers` does: ignored. **Watched** is a slot `used` or `freed` with
    an external id and `ended_at` null whose **account** is not open: its `closed_at` is set, **or** its tenant is closed (`platform.tenants.status` or
    `platform.tenant_billing.state` is `closed`: billing closes a trial without `tenants.close`, and its jobs stop). So an open tenant's closed account is
    watched too (one platform given up, forced, or left after 90 days); an account with no `closed_at` whose tenant is open never is. At once after closing,
    then once a day, one account at a time:
    1. `getAccount`; `listObjects` of the campaigns to the end; the figures of level `account` for each day from the day after closing (at most 35
       days back) with `readFigures`, at Microsoft `submitReport`, `pollReport`, `downloadReport` over several runs. **A reading counts only when all
       three came whole.** No row for a day is 0 only then. Anything else is "not read", never "no spending".
    2. A campaign that is not removed is removed. When only billing closed the tenant (`closed_at` null) it is paused
       instead, for a time of grace: nothing in the product brings such a tenant back, only staff by hand. 30 days after `platform.tenants.closed_at`
       `ads_watch_next` sets the slot's `closed_at` to that same instant, and from then on the account is treated like every closed one.
    3. Meta: a cap that is missing or above what is spent is set with `moreMinor` 0 and the `spentMinor` just read (none read: 0, which Meta may
       refuse; then it is tried the next day and the account counts as without a cap). It is read back.
    4. `closeAccount`: LinkedIn 35 days after `closed_at`, also when the account is not usable; TikTok 30 days after it when leaving did not do it
       (`force`, or ten days of refused closings, after which leaving goes on with the task `close_by_hand`), so that money back has had its time.
       Sent again when the look still goes on 4 days after an accepted one and the figures show spending. The door sends it only for a platform
       that registered `targetOf`: TikTok's by TADT2, LinkedIn's by TADMS09.
    5. **Spending on a day after closing** is new spending: staff task `close_by_hand` with the external id as subject and `params` `{ why: 'spending' }`,
       `count` + 1 each time the sum grows; an ended task is put again. **Not read for 48 hours**: the same task, `why: 'unread'`. No new code.
    6. The look ends when the account is missing from the manager's complete lists for 2 days **and** `getAccount` says `notFound`, or when our
       `closeAccount` was accepted 3 days ago or more and a whole reading shows it not usable, nothing running and no spending since. "Not usable"
       alone never ends it: the wires cannot tell closed from suspended.
25. **What TADO reads: `platform_api.ads_closed_accounts()`**, for `erp_admin` only (4126, TADMS05c), one row for each watched slot: `slot_id uuid`,
    `platform text`, `external_id text`, `tenant_id uuid` (null: deleted, forced or a second account), `currency text` (null: never known),
    `since timestamptz` (never null: the first that is set of the slot's `closed_at`, `tenants.closed_at`, `tenant_billing.state_since`, `watch_since`;
    the days that are read begin with the day after it, so that the days before the first look count), `read_at` (last try;
    null: none), `read_ok_at` (last whole reading; null: none), `failed_since` (null: the last try was whole, or there was none), `new_minor bigint`
    (spent after closing, minor units, never lower than before; 0: none **seen**, so it means something only with a fresh `read_ok_at`), `new_at`
    (when it last grew; null: never), `running int` (campaigns still to stop at the last whole list: not removed, or, where only billing
    closed the tenant, neither removed nor paused; null: never listed), `capped boolean` (true only where a platform took a cap). Critical:
    `new_minor > 0`. Stale: `coalesce(read_ok_at, since)` older than 36 hours. TADO writes the rule.
26. **How the platform's own jobs send** (TADMS07c). Neither a closed nor a deleted tenant has feature keys, and the last tenant of a platform may be
    the one that left, so no share is borrowed any more: Q41.1261's "sends as the tenant it was called for" is gone, for the daily look too.
    - `sendManager` takes `tenantId: null` for the rows marked for the platform: the lists of accounts, TikTok's list of trades, the two closings.
    - `sendForSlot(input)`, new in `transport/`: one account under our manager that no tenant's job looks after. The row it judges is made from the
      slot; then every check of a managed account at `sendWire` runs unchanged (`checkRequest`, `checkAccount`, `reach.ts`, our manager's
      credential), and before them a list of its own: reads, `onlyReduces` (TADHS16e), and Meta's cap with `spend_cap` as the only member.
    - **What counts instead of keys:** the platform is available, TADS's seal (`registerPlatformStop`), `EGRESS_BLOCKED_HOSTS`, the platform's pace
      (`ads_pace_take` with a null tenant skips the share, never the window). There is no switch of a feature key for the whole installation; a
      tenant's key is no switch for this. Sealed: nothing leaves, and the reading goes stale where TADO sees it.
    - Imported below `managed/` only. A `wrong_account` without a tenant has no row in `ads_alarms`: the caller puts the task `alarm_wrong_account`
      without a tenant.
    These are changes in TADH's files, made by us after TADH is merged and reviewed as a contract; nothing is asked of TADH but `onlyReduces`.
27. **The route `page` is claimed with the text of `namedAs`** (TADR, Q41.1519 point 10), at Meta, TikTok and LinkedIn alike, so that two spellings
    of one identity collide: one function `routeText(platform, identityId)` in `identity-rules.ts`. The binding's `namedAs` when it has one (TADR
    adds the member), else: TikTok the bare id between the first and second `:`, the others the id as it is. Every claim, release, look for the
    holder and `pageHolders` uses it; the request keeps the whole identity.

28. **A closing writes two databases, so it can stop half way.** The tenant's row commits first, then the slot, never the other way: a slot with
    `closed_at` whose account still runs for the tenant would let the platform's job remove live campaigns. (`deleteTenant` is no exception:
    its tenant is closed, so its slots are watched already.) The call that closes may be repeated and then writes what is missing, and
    `registerSweep` (TADMS24) calls `ads_slot_closed` for every managed row that became `closed` in the last 30 days.

29. **The second free half** (25 December 2026). TADH, TADK, TADT, the wires and `packages/ads-text` are in `main`; TADS and TADY are not.
    A step of it may import `@erp/ads` (since TADMS05d) and what `transport/` exports, and names nothing else of part 41 that is not ours.
    `apart` proves it: no import from `packages/server/src/advertising/` but `managed/` and `transport/`, no wire package, no table or
    function `ads_…` of TADS or TADY, no `adsNow`. **The clock:** a rule takes `now`; the one place that has to give it before TADS is
    there is a procedure's handler, with `new Date().toISOString()` once at its top; TADMS01 lists these places and TADMS12b puts
    `adsNow()` there.
    **The waves.** Steps of one wave share no file and are built side by side; a wave's step starts when what it depends on is joined.

    | Wave | Steps | Starts after |
    | --- | --- | --- |
    | 0 | 07c, 05d, 05e | 07b; then every lane is reset |
    | 1 | **20e**, 26a, 16c, 16d, 06b (with the parts 23c and 24a) | 05d |
    | 2 | **18d**; 14a; 26b, 11b | 20e; 05d; 26a |
    | 3 | **20d** | 18d |
    | 4 | 18e, 25a | 20d |
    | 5 | 25b | 25a, 26b |
    | 6 | 26c | 25b |
    | 7 | 06c, alone | all |

    The three in bold mend built rules about money: nothing new about money is built before 20d is joined. The types in section 7 are the
    agreement between the steps: who needs another name reports it, and does not choose one.
30. **A platform's country fee and tax are our cost** (default of the chain session until the owner answers, `docs/DECISIONS.md`, "fees
    and tax on top of an advertising budget"). They are never part of what we say was spent, never go to `bookSpend`, and never lower what
    the customer paid in. An invoice has three parts that nobody adds up for the customer: media, fee, tax. The alarm is ours and rises
    where the invoice comes in: the task `invoice_mismatch` and the alert `ads_invoice_mismatch` (TADMS25a), put by the comparison
    (TADMS25b), which TADM2 feeds. It rises for a difference of the invoice with what the platform's figures say (`counted_minor`), of our
    ledger with them (`ledger_minor`), of a fee nobody expected, and of a tax rate nobody accepted.
31. **TikTok takes tax**: inside or on top of a transfer, or out of the balance day by day; `readBalance` counts tax not yet taken as
    balance. (a) **Proven by an entry**: the entry has the amount with and without tax; `net_minor` is written with the match, `putIn`
    counts it, and the rest is our cost from that transaction on. While the entry may be another deposit's it proves nothing
    (`netMinor` null) and the deposit counts whole. Nothing is asked back from the customer for it. (b) **Out of the
    balance**: it stands in no figure; it shows as the gap of a dated reading a week later (section 7, `deposit-gap`) and the job writes
    it off as `loss`; until then it stays "put in", so a fallen balance never frees anything. A gap that is larger than tax can be waits
    for staff. What was written off while the balance could not be read is taken back whole at the first reading that succeeds. (c) `deposit_loss`
    is a notice, not a condition. (d) `leftMinor` is the balance that was read when a reading proves it,
    else "at most"; it is shown as `leftAtMostMinor`, and nobody pays out or sends by it. (e) Tax on top of a transfer that no list has
    shown yet cannot be known (TADM-F7).
32. **Change keys.** `changeKey` of `@erp/ads` hashes account, basis and action, and the basis `runner` holds only the day. So two changes
    of one day with the same content (a cap with the same `moreMinor`, the same campaign set `active` twice) have one key, and TADS does
    not write a key twice: an account that was released and stopped again would stay paused until the next day. The key is TADK's, who
    chooses the basis is TADS; we choose none. Our steps that let an account run again (TADMS16b, 19b, 15b) or remove a campaign (23a)
    have the test that the second time on one day works too, and are `STATUS: BLOCKED` with this sentence when TADS has not solved it.
33. **Screens** are TADU1 (the customer's; brief TADMS34) and TADU2 (the staff's; TADMS35, TADMS36) since 25 December 2026; this replaces
    the line of the chain session of 24 December and "Screens for later" of `autobuild/SPEC.md`. Here no row goes to
    `autobuild/UI_DEFERRED.md` and no screen is built. **Every procedure stays ours and is complete for a screen in one call**: names
    beside ids, texts beside codes, currency and its digits beside amounts, what may be done and why not. It names its feature key
    (`advertising.managed` for a tenant's, `admin.core` for staff's), has its rows in the permission matrix, and its schema is exported.
    The shapes of the staff side are fixed by TADMS26a, those of the tenant by TADMS11b. What a screen may not decide stays a rule of the
    server: an answer to a trade or Page check carries what staff saw (`about`) and is a `CONFLICT` when it changed meanwhile.
34. **The one identity of a managed TikTok account.** A managed account can have exactly one kind: `BC_AUTH_TT:<id>:<our Business Center>`
    (Q41.1233, TADT2's `identityRefusal`); `TT_USER` and `CUSTOMIZED_USER` are refused. So the row of TADMS07b, which takes `BC_AUTH_TT`
    with our center alone, serves every managed account, and nothing is missing at the door. TADMS07b makes the row **and** closes the
    path at the tenant's door for managed rows; TADT2S06 then writes only its attack tests. What the wire answers is "linked **and
    usable**": it leaves out a linked account that is private, has lost a scope or cannot push a video, so our "no" means "not linked, or
    not usable now", and the texts say so. The yes or no about the stored identity is `linkedIdentity(db, accountId)` of TADMS16a,
    exported for TADT2.
35. **No deposit goes live before TADT2S02 is in `main`.** `toAmount` and `fromAmount` of `packages/ads-wire-tiktok` trust
    `currencyDigits`: USD with 0 digits would send a hundred times the amount. TADT2S02 waits for this track, so our checks cannot wait
    for it. Two things hold instead: `ctx.currencyDigits` comes from `@erp/money` alone, and the job of TADMS19b lets the wire build a
    transfer with wrong digits before each run and claims no transfer unless it refuses.
36. **Two bounds of money, never mixed.** **The customer's:** at every claim, what stays put in (`putIn` of all its TikTok accounts,
    doubts counted as arrived) and what its other managed accounts can cost is not above the money received. Said over a history: what we
    asked to be put in, less what came back, is never above *received + losses written off by the gap + tax inside our deposits that an
    entry proved*. Tax on top never raises it. **Ours:** what left our Business Center, less what came back to it, is never above
    *received + our cost*, where our cost is exactly the sum of `moved_minor` less `net_minor` over matched transfers (their sizes; for
    money back `net_minor` is the amount nearer to 0) and of the losses that stand; plus the tax on top of deposits that no list has shown yet. Our cost is shown to staff as `ourCostMinor`. The job
    knowingly bears by itself at most 12 % of what the account has spent (`autoWriteOff`); more needs a person with `advertising.money`.
    **Open** (chain session; the strict side stands): what TikTok keeps of money back is no customer's cost by point 30, but stays put in,
    and no rule frees it (review of TADMS20e, (e) 1). Nobody knows whether TikTok ever does it.
37. **No managed money without a comparison of the bills** (chain session, 25 December 2026). `spending-gate.ts` (TADMS25b):
    `managedSpendingRefusal()` answers `no_invoice_comparison` until `registerInvoiceComparison('platform-invoices')` ran in this process.
    It fails closed: no setting, variable or row opens it, and nothing in this track registers one. It is asked under the locks by the
    claim of every deposit in (TADMS19b) and, by one line in TADS's list of checks that may only refuse, by the claim of every change that
    raises at a managed account, so also by its first launch (TADMS19c); such a change waits with that reason and goes on when the gate
    opens. Never asked by what lowers, pauses, removes, reads, brings money back or leaves. Tests and simulated runs (15c, 19b on, KAD22
    to KAD25) register a stand-in, which is possible only under `APP_ENV=test`. The last step of TADM2 registers the real one, and that
    alone opens it.
38. **TADM2** ("Managed accounts: the platforms' invoices compared", needs TADM and TADY; autobuild/specs/TADM2/SPEC.md) has what cannot
    be done without TADY: `invoices.put`, `.get` and `.accept`, TADY's ledger behind the comparison, `setFundsAlarm`, their review and
    acceptance, and the registration that opens the gate. TADMS25 moved there whole; TADMS31, 31r and 32 stay here without those parts.
39. **Our jobs and the billing stage** (chain session, 25 December 2026). A job says itself what it does in an account that does not pay:
    `defineJob({ account: 'waits' | 'drops' | 'records' })` (`packages/jobs/src/account.ts`, `registry.ts`; chain F, not in `main` yet; a job
    that names nothing waits). `advertising.accounts` and `advertising.deposits` name **`records`**: they run in every stage. **What closes or gives back runs in every stage; what opens or
    spends never runs in `restricted` or `shut`.** `past_due` counts as `ok`. The stage is not the feature key (Q41.1273) and not
    `closed`: a closed tenant runs no job at all, there the platform's jobs look (points 23 to 26).

    | Job | Kind | `ok`, `past_due` | `restricted`, `shut` | Built in |
    | --- | --- | --- | --- | --- |
    | `advertising.accounts`, opens: a request begun or made `ready`, an account created or adopted for use, `made` to `open`, access asked for, a stop ended | tenant | yes | **no** | 13c, 14, 15b, 15c, 16a, 16b |
    | `advertising.accounts`, closes: the read-back of a creation in doubt, access withdrawn, a Page lost, leaving to its end (pause, last days, removal, closing, the Page back) | tenant | yes | **yes** | 15b, 16a, 16b, 23a |
    | `advertising.accounts`, look again: a look that was asked for | tenant | yes | no: it waits, nothing is lost | 16e |
    | `advertising.deposits`, spends: a deposit in | tenant | yes | **no** | 19b |
    | `advertising.deposits`, gives back: money back, a transfer in doubt, TikTok's list, balances and dated readings, write-off and its reversal | tenant | yes | **yes** | 19b, 20c, 21 |
    | our provider in `advertising.sweep` (TADS's job): wakes the two above | tenant | yes | **yes** | 24 |
    | `ads-managed-check`, the daily look | platform, no tenant | yes | yes | 24 |
    | `ads-closed-accounts`, stops and caps what is closed | platform, no tenant | yes | yes | 24b |
    | comparing invoices: no job, a request of staff; its reminder is in the daily look | platform | yes | yes | 25b, 24, TADM2 |

    **Two jobs do both sides, so their value decides nothing.** Each opening or spending action asks
    `mayOpen(stage)` of `managed/stage.ts` (TADMS13c) with the stage read **at that moment**, `platformApi().billing_stage(tenantId)`,
    after the locks are taken and before `sending`, `ready` or `open` is written; never the stage the run began with, never a kept one. A
    stage that cannot be read holds what opens and never what closes. A request held by it waits with the reason `stopped`; a deposit in
    is not claimed. A call that left before the stage changed is read back like every one in doubt. The refund of unspent money to the
    customer is TADY's; ours is bringing it back from the platform and booking what was spent (TADS).
    **Tests** of either side go through the runner (`runJobsUntilIdle` of `@erp/jobs`, the job registered as `registerServerJobs` does it,
    the stage made by real dates and a policy), never by calling the function. **No step waits for chain F's form**: the decision by
    action holds with it and without it. When it is in `main`, TADMS13c and TADMS19b name the value at their `defineJob`; when it comes
    later, TADMS31r does; until then the hand-over names both jobs with `records` (TADMS33).

## 7. The rules without a database: names and shapes

Pure files in `managed/`, made by the free steps, used unchanged by the waiting ones (and one member of `extras.ts`). What they must answer is in the spec; only names
and shapes are fixed here. Members may be added, none renamed.

```ts
// rules.ts (TADMS06a)
export const PLATFORM_RULES: { readonly google: PlatformRule; /* meta, microsoft, tiktok, linkedin */ };
export type ManagedPlatform = keyof typeof PLATFORM_RULES;

// choose-rules.ts (TADMS13b); choice.json of TADMS02b has the same members
export interface ChoiceRequest {
  accountId: string;
  state: 'waiting' | 'ready' | 'sending' | 'unknown' | 'made' | 'open' | 'refused' | 'leaving' | 'left';
  reason: string | null;
  /** Since when it waits for this reason (reason_since). */
  waitingSince: string | null;
  /** Who can end the reason: a staff task, a task of the tenant, or nobody. */
  waitsFor: 'staff' | 'tenant' | null;
  passedOverAt: string | null;
  wantedBy: 'choice' | 'asked';
  barredAt: string | null;
}
export interface ChoiceInput {
  now: string;
  tenant: 'off' | 'starting' | 'on' | 'stopping';
  only: ManagedPlatform | null;
  /** The provider's list; null: none is registered, or it answers null since then. */
  wanted: readonly ManagedPlatform[] | null;
  /** Null while there is no provider: then the way without one applies at once. */
  noAnswerSince: string | null;
  platforms: Readonly<Record<ManagedPlatform, {
    canOpen: boolean; request: ChoiceRequest | null;
    /** The id of an open managed or an active connected account. */
    managedAccountId: string | null; connectedAccountId: string | null;
  }>>;
}
export interface PlatformState { id: string; platform: ManagedPlatform; state: 'ready' | 'preparing' | 'not_possible' }
export function platformStates(input: ChoiceInput): {
  states: PlatformState[];
  /** What passed_over_at must become; null: not passed over (any more). */
  passedOverAt: Partial<Record<ManagedPlatform, string | null>>;
};
export interface Choice {
  /** The answer of Q41.1217 point 4, in its order. */
  open: ManagedPlatform[];
  places: number; filled: number;
  /** Write a request, or begin a round again. */
  begin: ManagedPlatform[];
  /** End a request before its claim. */
  leave: ManagedPlatform[];
  /** The need platform_not_possible and the task nothing_to_open. */
  nothingToOpen: boolean;
}
export function accountsToOpen(input: ChoiceInput): Choice;
/** Asked again under the locks of the claim. */
export function mayStillSend(input: ChoiceInput, platform: ManagedPlatform): boolean;

// extras.ts (TADMS06b); the same members in TADMS07's own type
// ManagedName: eleven names, because `closeAccount` is one of WireManager's seven and of these five. mayUse(platform, name) speaks for the
// registration alone: `moveBalance` and `closeAccount` need `targetOf`; whether the wire has the operation is not said.
export interface ManagedExtras {
  /* the members of Q41.1206, and (section 6, point 22): */
  /** Only identities of the kind BC_AUTH_TT of our Business Center, asked for one advertising account. */
  listLinkedIdentities?: WireOperation<Page & { accountId: string }, Paged<WireIdentity>>;
}

// deposit-amount.ts (TADMS18a). Amounts are whole minor units of one currency.
export interface DepositFact {
  id: string;
  /** Never 0; below 0 is back. A loss is below 0, its reversal above. */
  deltaMinor: number;
  /** TikTok's own amount, tax included, with the sign of deltaMinor; null until found. */
  movedMinor: number | null;
  cause: 'top_up' | 'lower' | 'idle' | 'stopped' | 'leaving' | 'staff' | 'outside' | 'loss';
  state: 'ready' | 'sending' | 'unknown' | 'done' | 'failed';
  failedHow: 'answer' | 'silence' | 'staff' | null;
  sentAt: string | null;
  transactionId: string | null;
  /** is_transfer. False: below 0 it has not come back, above 0 it was put in (section 6, point 14). */
  transfer: boolean;
  /** TikTok's amount without tax, sign as deltaMinor; null until its entry is found, and while that entry may be another deposit's
   *  (`netMinor` of `matchTransfers`). Where known and above 0, money in counts with it alone; money back with the smallest of the three. */
  netMinor: number | null;
  /** When it became done or failed; null while open. For `outside`: when the list found it; its sentAt is the time of its entry. */
  endedAt: string | null;
}
/** One TikTok account. seenMinor null: never read, or left out (Q41.1243). */
export interface AccountMoney { rows: readonly DepositFact[]; spentMinor: number; seenMinor: number | null }
export function putIn(a: AccountMoney, how?: { losses: 'stand' | 'added_back' }): number;
/** What lies there by the third count and no row explains; 0 when nothing. */
export function unexplained(a: AccountMoney): number;
export function seenAtReading(input: { spentMinor: number; balanceMinor: number }): number;
export function outAtReading(a: AccountMoney, balanceMinor: number): number;
export interface MonthBase { month: string | null; baseMinor: number | null; outMinor: number | null }
/** The first reading of a month copies the old outMinor to baseMinor. */
export function nextBase(old: MonthBase, reading: { month: string; outMinor: number }): MonthBase;
export function freeMinor(input: {
  receivedMinor: number | null; costs: readonly (number | null)[]; putIns: readonly (number | null)[];
}): number;
export function monthMinor(input: {
  limitMinor: number;
  /** Set when the 7 days reach into the next month. */
  nextLimitMinor: number | null;
  figuresMonthMinor: number; putInMinor: number; balanceMinor: number;
  baseMinor: number | null; spentBeforeMonthMinor: number;
}): number;
/** small: something is wanted, but not the platform's smallest amount. */
export function amountIn(input: {
  needMinor: number | null; balanceMinor: number; monthMinor: number; freeMinor: number; minInMinor: number | null;
}): { deltaMinor: number; small: boolean };
/** For the guard's input. untilEndMinor null: figures unknown. */
export function heldMinor(input: { putInMinor: number; spentMinor: number; untilEndMinor: number | null }): number;

// deposit-loss.ts (TADMS18b)
/** 0 or below. */
export function amountBack(input: {
  ask: { how: 'all' } | { how: 'amount'; minor: number } | { how: 'lower'; monthMinor: number; freeMinor: number };
  balanceMinor: number; maxBackMinor: number | null;
}): number;
/** The limit for reversing: how much of the losses may still stand. Money in counts only when it is done. It never says what may be
 *  written off, and nothing but `lossToReverse` uses it. balanceMinor: with every deposit of the rows in it; 0 when it cannot be read. */
export function lossRoom(a: AccountMoney, balanceMinor: number): number;
/** What must be reversed now, 0 or above. `unreadSince`: this is the first reading that succeeds since the balance could not be read:
 *  every loss that ended at or after that instant is taken back whole. Null or left out: the limit alone. */
export function lossToReverse(a: AccountMoney, balanceMinor: number, unreadSince?: string | null): number;
/** Q41.1202: what may still lie there when nobody looks any more: the balance itself when it was read after the last deposit ended and after
 *  the last pause and no deposit in is in doubt; else "at most". */
export function leftMinor(a: AccountMoney, facts: {
  balance: { minor: number; readAt: string } | null; lastDepositEndedAt: string | null; lastPauseAt: string | null;
}): number;

// look-times.ts (TADMS20a)
/** 5, 15, 60 minutes, 6 and 24 hours after sentAt, then daily; pausedSeconds do not count. */
export function nextLookAt(input: { sentAt: string; now: string; pausedSeconds: number }): string;

// account-doubt.ts (TADMS20a)
export interface FoundAccount { accountId: string; name: string; currency: string; hasRoute: boolean }
export type SearchVerdict =
  | { kind: 'ours'; accountId: string; others: string[] }
  | { kind: 'other_currency'; accountId: string }
  | { kind: 'again' } | { kind: 'too_many_attempts' } | { kind: 'wait' } | { kind: 'ask_staff' };
export function judgeSearch(input: {
  hits: readonly FoundAccount[]; marker: string; currency: string; completeReads: number; lastCompleteAt: string | null;
  sentAt: string; now: string; pausedSeconds: number; attempt: number;
}): SearchVerdict;

// deposit-match.ts (TADMS20a)
/** One line of TikTok's list. deltaMinor without tax, outOfCenterMinor with it, both with the sign of the movement. */
export interface TransferEntry {
  id: string; accountId: string; deltaMinor: number; outOfCenterMinor: number; at: string;
  /** False: TikTok does not say that this type is a transfer. Never matched by amount. */
  transfer: boolean;
}
/** accountId: the platform's id that was asked for; an entry of another account throws. */
export function matchTransfers(accountId: string, rows: readonly DepositFact[], entries: readonly TransferEntry[]): {
  /** `netMinor` is what is stored as `net_minor`, never the entry's own amount: null while the entry may be another deposit's (less
   *  arrived than was asked for, and a deposit that asked for just that much has no entry that can only be its own). A pair whose row
   *  has the id already comes again, and may bring it later. */
  matched: { depositId: string; entry: TransferEntry; netMinor: number | null }[]; outside: TransferEntry[];
};
/* Money back: a done row without an entry goes before every open or failed one, so that two returns never count as three. */
export function judgeDoubt(input: {
  deltaMinor: number; sentAt: string; balanceBeforeMinor: number;
  /** Highest (money in) or lowest (money back) reading since sentAt; null: none. */
  balanceSinceMinor: number | null;
  completeReads: number; lastCompleteAt: string | null; now: string; pausedSeconds: number;
  /** ask_staff also when 24 allowed hours brought fewer than three complete reads. */
}): 'wait' | 'silence' | 'ask_staff';
/** From when the list is read: the daily look, the weekly long one, a closed account. */
export function readListFrom(input: { lastCompleteAt: string | null; lastLongAt: string | null; now: string }): string;

// ---------- the second free half (point 29) ----------

// deposit-gap.ts (TADMS20e). What may be written off, and nothing else says it. Amounts in minor units, days in the account's zone.
export interface DatedReading { day: string; askedAt: string; balanceMinor: number }
/** The newest reading R that may prove a gap; null: none yet. All of:
 *  1. R.askedAt <= now - 7 days
 *  2. listReadAt >= R.askedAt + 5 days: a complete read of TikTok's list **35 days back** began then (`transfers_long_read_at`, never
 *     `transfers_read_at`), so late entries are known
 *  3. every deposit in (no loss) with sentAt < R.askedAt ended before R.askedAt
 *  closedUnreadSince (`blindSince`): R is the day that began, balance 0; for 3 a deposit has only to have ended by now. For staff only. */
export function gapReading(input: {
  rows: readonly DepositFact[]; readings: readonly DatedReading[]; listReadAt: string | null;
  closedUnreadSince: { day: string; at: string } | null; now: string;
}): DatedReading | null;
/** max(0, In - Back - S - B - L), 0 when S is null:
 *  In    deposits in: done, transfer true, sentAt < R.askedAt: netMinor; deltaMinor without an entry; nothing with an entry and netMinor null
 *  Back  below 0, no loss, sentAt <= R.askedAt or null, not failed by `answer` or `staff`, whatever `transfer`: the highest of |delta|, |moved|
 *  S     spending through R.day; null unless the figures of every day up to and with R.day are settled. For the day an account became
 *        unreadable: through the last settled day, that one or later (it may have been lifted and have spent since)
 *  B     max(0, R.balanceMinor)
 *  L     the losses that stand today */
export function gapMinor(input: { rows: readonly DepositFact[]; reading: DatedReading; spentThroughMinor: number | null }): number;
/** What the job may write off by itself: the gap when gap <= floor(12 % of S) - max(0, L), else 0 (staff decide). */
export function autoWriteOff(input: { gapMinor: number; spentThroughMinor: number; standingMinor: number }): number;
/* The table every implementation must give (whole units; R is 8 days old, the list was read 6 days after it):
 *   case                                              In  Back    S       B   L    gap     job
 *   A 100 in, 90 spent, 9 tax out of the balance     100     0   90       1   0      9       9
 *   B 400 in, 40 a day, figures a day late, R day 3  400     0  120     280   0      0       0   (lossRoom: 40)
 *   C 100 in, 50 in silence, 90 spent                100     0   90      10   0      0       0   (lossRoom: 0)
 *   D as A, 9 written off before                     100     0   90       1   9      0       0
 *   E 100 in, 30 back in doubt, 60 spent             100    30   60      10   0      0       0
 *   F 100 in, unclear entry of -60, 40 spent         100    60   40       0   0      0       0
 *   G 100 asked, 119 taken, 100 arrived, 40 spent    100     0   40      60   0      0       0   (our cost 19, by the entry)
 *   H 100 asked, 90.91 arrived, 40 spent           90.91     0   40   50.91   0      0       0   (our cost 9.09, by the entry)
 *   I closed, unreadable for 7 days, 55 spent        100     0   55       0   0     45       0   (more than tax can be)
 *   J as A, R 6 days old, or a day before R.day not settled: no reading, or S null                  0       0 */

// deposit-store.ts (TADMS18d). Inside the caller's transaction. The only file that writes ads_deposits and ads_balances.
/** BalanceRow: the columns of ads_balances in camel case, money as numbers, instants as ISO text, `readings` as DatedReading[] without the
 *  marked entry, which is `suspendedSince: { day, at } | null`. */
export interface StoredAccount { accountId: string; currency: string | null; rows: DepositFact[]; balance: BalanceRow | null }
export function readAccount(tx: TenantReadTx | TenantWriteTx, accountId: string, lock?: 'for update'): Promise<StoredAccount>;
/** Since when the balance counts as 0 because nobody can read it: the earliest of the suspension and, for a closed account, of
 *  `unreadable_since` and a `closed_by_hand_at` with no reading after it. Null: it is read, or an open account only fails to answer. */
export function blindSince(balance: BalanceRow | null, timeZone: string): { day: string; at: string } | null;
/** What the rules get of a stored account. `seenMinor` null while it is suspended, and once `blindSince` of a closed one is 7 days old: else a
 *  write-off would free nothing (Q41.1243). */
export function moneyOf(account: StoredAccount, at: { spentMinor: number; timeZone: string; now: string }): AccountMoney;
/** The balance as it would be with the deposits in of ours that ended as `done` after it was asked for. The losses of a reading are judged with it,
 *  by `noteReading` and by `applyReading` alike. */
export function balanceWithRows(rows: readonly DepositFact[], asked: { askedAt: string; balanceMinor: number }): number;
/** A list of transfers was read to its end: `transfers_read_at`, and `transfers_long_read_at` when `long`, become `readAt` (when the read began),
 *  never an earlier instant than the one that stands. Every other column of the two tables that a later step has to write (20c, 19b, 21, 23b, 27)
 *  gets its function in this file by that step, named under `Also changed:`; no other file writes them. */
export function noteTransfersRead(tx: TenantWriteTx, input: { accountId: string; readAt: string; long: boolean; now: string }): Promise<void>;
/** False: older than the reading that stands, nothing written. `day`, `month`: of the account's zone at askedAt. Called by `applyReading`
 *  alone; throws while a loss is still to be reversed by this reading. `suspended`: only the mark is written, and the first one stays. */
export function noteReading(tx: TenantWriteTx, input: {
  accountId: string; balanceMinor: number; minInMinor: number | null; maxBackMinor: number | null;
  spentMinor: number; timeZone: string; day: string; month: string; askedAt: string; suspended: boolean; now: string;
}): Promise<boolean>;
export function noteUnreadable(tx: TenantWriteTx, input: { accountId: string; now: string }): Promise<void>;
/** Null: another one is open. Makes the ready row, or takes the one that is there, and sets it `sending`. */
export function claimRow(tx: TenantWriteTx, input: {
  accountId: string; deltaMinor: number; currency: string; cause: DepositFact['cause']; requestId: string; balanceMinor: number; now: string;
}): Promise<DepositFact | null>;
/** What an entry writes, so that none can break the table's checks and with them every read of the list. `rowDeltaMinor`: of the row it is
 *  given to; null: a new `outside` row. Null: the entry moved nothing. Done when of TADMS18d has the table. For money back whose two amounts
 *  differ, `net_minor` is the one nearer to 0, whatever `netMinor` says: that is what came back to us. */
export function entryColumns(entry: TransferEntry, netMinor: number | null, rowDeltaMinor: number | null):
  { deltaMinor: number; movedMinor: number | null; netMinor: number | null; transfer: boolean } | null;
/** Null: it was no longer as the caller read it (`from`, `sentAt`). `done` to `done` writes the entry's columns or `isTransfer` and leaves
 *  `ended_at`; every other end sets it to now, also of a failed row that is found. */
export function endRow(tx: TenantWriteTx, input: {
  depositId: string; from: DepositFact['state']; sentAt: string | null; to: 'ready' | 'unknown' | 'done' | 'failed'; failedHow: DepositFact['failedHow'];
  entry: TransferEntry | null; netMinor: number | null; isTransfer?: true; note: string | null; nextAt: string | null; now: string;
}): Promise<DepositFact | null>;
/** Gives the entry of an `outside` row to a row of ours that has none, which becomes or stays `done`; the `outside` row: contract section 6, point 14. */
export function giveEntry(tx: TenantWriteTx, input: { from: string; to: string; netMinor: number | null; note: string; now: string }): Promise<void>;
/** A finished row: `outside` from an entry, or `loss` (below 0) and its reversal (above 0). */
export function insertRow(tx: TenantWriteTx, input: {
  accountId: string; deltaMinor: number; currency: string; cause: 'outside' | 'loss'; entry: TransferEntry | null; note: string | null; now: string;
}): Promise<DepositFact>;
/** Lowers `out_minor` and `base_minor` by byMinor (below 0: raises), null stays null. `moved`: when the money moved, null for a loss or a
 *  proven tax, which lower both. Money that moved in the month of the base or later leaves the base; after the last reading, `out_minor` too. */
export function lowerBase(tx: TenantWriteTx, input: { accountId: string; byMinor: number; moved: { month: string; at: string } | null }): Promise<void>;

// deposit-need.ts (TADMS25a, part TADMS18e). The types are the kernel's.
type CostInput = Omit<GuardInput, 'changes' | 'approved'>;
export function needOf(input: CostInput, accountId: string): number | null;
export function costOf(input: CostInput, accountId: string, bookedMinor: number): number | null;

// deposit-settle.ts (TADMS20d). Inside the caller's transaction, rows locked; writes through deposit-store.ts.
// `spentMinor`: known spending, as in AccountMoney. `applyReading`, `applyTransfers` and `settleDeposit` correct the losses themselves, in the same transaction.
export class ForeignEntry extends Error {}
/** The one way a reading is stored: older than the one that stands: nothing; else `correctLosses` with `blindSince`, then `noteReading`. */
export function applyReading(tx: TenantWriteTx, input: Parameters<typeof noteReading>[1]): Promise<{ written: boolean; reversedMinor: number }>;
export function applyTransfers(tx: TenantWriteTx, input: {
  accountId: string; externalId: string; currency: string; timeZone: string; entries: readonly TransferEntry[]; spentMinor: number; askedAt: string;
  long: boolean; now: string;
}): Promise<{ done: string[]; outside: string[]; ourCostMinor: number; reversedMinor: number }>;
/** Pure: what a complete list writes. */
export function planTransfers(externalId: string, rows: readonly DepositFact[], list: { entries: readonly TransferEntry[]; askedAt: string; long: boolean }):
  { pairs: { row: DepositFact; entry: TransferEntry; netMinor: number | null }[]; outside: TransferEntry[] };
/** Pure. From when on a read of the list 35 days back has shown the entry of this deposit in, if there is one, also when entries went round
 *  between deposits: 10 days (5 to move, 5 to be listed) after the last deposit tied to it was sent. */
export function listedFrom(rows: readonly DepositFact[], depositId: string): string;
export type SettleRefusal = 'not_found' | 'not_open' | 'twin_open' | 'no_entry';
type Word = { depositId: string; was: 'done' | 'failed'; /** The `outside` row whose entry is this deposit's. */ entryOf: string | null };
type Settled<T> = T | { ok: false; why: SettleRefusal; /** When `twin_open` can end; else null. */ from: string | null };
/** Pure: the whole rule of `settleDeposit`, for the staff's list and the model too. Money in is `done` from 5 days after it was sent, and after
 *  each tied deposit was sent that an entry ended later than the answer of its call. */
export function maySettle(account: StoredAccount, word: Word & { now: string }): Settled<{ ok: true }>;
export function settleDeposit(tx: TenantWriteTx, input: {
  word: Word; spentMinor: number; timeZone: string; note: string; now: string;
}): Promise<Settled<{ ok: true; reversedMinor: number }>>;
/** Pure: `gapReading` with its inputs from the stored row; the job never gets the blind one. Who writes off or shows it asks this first. */
export function writeOffReading(account: StoredAccount, how: { by: 'staff' | 'job'; timeZone: string; now: string }): (DatedReading & { blind: boolean }) | null;
/** Pure: what may be written off by that reading: `gapMinor`, less what `lossToReverse` would take back at once with the last balance. */
export function writeOffRoom(account: StoredAccount, by: { reading: DatedReading & { blind: boolean }; spentThroughMinor: number | null; spentMinor: number }): number;
/** `spentThrough`: of the day of `writeOffReading` (`blind`: of the last settled day, that one or later); another one than it finds under the
 *  lock: 'too_early'. amountMinor null: all that is allowed. */
export function writeOff(tx: TenantWriteTx, input: {
  accountId: string; amountMinor: number | null; spentThrough: { day: string; minor: number } | null; spentMinor: number; by: 'staff' | 'job';
  timeZone: string; note: string | null; now: string;
}): Promise<{ ok: true; writtenMinor: number } | { ok: false; why: 'too_much' | 'too_early'; allowedMinor: number }>;
/** What was reversed, 0 or above. `balanceMinor` holds every row of the account. `unreadSince`: only by `applyReading`, else null. */
export function correctLosses(tx: TenantWriteTx, input: {
  accountId: string; spentMinor: number; balanceMinor: number; unreadSince: string | null; now: string;
}): Promise<number>;

// page-proof-rules.ts (TADMS16c)
export interface PageProof { from: string; signedFrom: string | null; until: string }
export type ProofColumns = Pick<RequestRow, 'identityId' | 'identityProvedFrom' | 'identitySignedFrom' | 'identitySignedAt'
  | 'identityStaffAt' | 'identityMissingAt' | 'identityChangedAt'>;
/** Each answers the columns to write, `{}` for nothing. `askedAt`: when the list was asked for, taken before its first request. Answers may come in
 *  any order: they then prove the same or less than in the right one, never more, provided each is applied to the locked row. A later list without the
 *  Page is kept in `identity_changed_at`, so that column alone never says when to ask: `nextProof` does. */
export function afterSignIn(columns: ProofColumns, askedAt: string): Partial<ProofColumns>;
export function afterStaff(columns: ProofColumns, answeredAt: string): Partial<ProofColumns>;
export function afterListWithout(columns: ProofColumns, askedAt: string): Partial<ProofColumns>;
export function afterChange(columns: ProofColumns, changedAt: string): Partial<ProofColumns>;
export function proofOf(columns: ProofColumns, now: string): PageProof | null;
export interface ProofFacts {
  /** A connection of the tenant can list Pages; false: only staff can vouch, and it is never lost for lack of a proof. */
  canSignIn: boolean;
  /** When a list was last asked for, also one that broke off; when the open `page_check` was opened. */
  lastTriedAt: string | null; pageCheckSince: string | null;
  /** The last **complete** list without the Page was asked for then. */
  lastCompleteWithoutAt: string | null;
  /** Staff answered `refuse` then, for the hold that stands; one of an earlier hold is null here. */
  refusedAt: string | null;
}
export type NextProof = { do: 'ask' | 'page_check' | 'page_choose' | 'lost' } | { do: 'wait'; until: string };
export function nextProof(columns: ProofColumns, facts: ProofFacts, now: string): NextProof;

// identity-store.ts (TADMS16d)
/** The same Page again changes nothing but `staff` to `signed_in`: when its route had gone meanwhile, `clearIdentity` comes first. */
export function setIdentity(tx: TenantWriteTx, input: { platform: ManagedPlatform; identityId: string; proof: 'signed_in' | 'staff'; now: string }): Promise<RequestRow>;
export function clearIdentity(tx: TenantWriteTx, input: { platform: ManagedPlatform; now: string }): Promise<RequestRow>;
/** False: the answer is not about the Page as it stands (another one, or older than its last change or look); nothing was written.
 *  `askedByUs` is noted whatever came back, also when the answer was lost. */
export function noteAccess(tx: TenantWriteTx, input: { platform: ManagedPlatform; identityId: string; access: Access; askedByUs: boolean; askedAt: string; now: string }): Promise<boolean>;
/** One answer of a look: reads the row, notes the answer, reads the proof after it and says what follows. Null: `noteAccess` said false, so the
 *  answer is dropped and nothing follows. The only caller of `accessStep`; `proved` is `proofOf(row, now) !== null`. */
export function takeAccess(tx: TenantWriteTx, input: {
  platform: ManagedPlatform; identityId: string; access: Access; askedAt: string; now: string; proved: (row: RequestRow) => boolean;
}): Promise<AccessStep | null>;
export function noteLookAsked(tx: TenantWriteTx, input: { platform: ManagedPlatform; now: string }): Promise<void>;

// identity-rules.ts (TADMS16d)
export type Access = 'none' | 'pending' | 'granted' | 'unreadable';
export function routeText(platform: ManagedPlatform, identityId: string, namedAs?: (text: string) => readonly string[]): string;
export function identityAllowed(platform: ManagedPlatform, text: string, ourCenterId: string | null): boolean;
export type AccessStep = 'ask_once' | 'wait' | 'page_check' | 'prove' | 'use' | 'withdrawn' | 'lost' | 'nothing';
/** `identity_state` `asked`: looked at and never ours, whether or not we asked (that is `identity_asked_at`); `none` with a look: withdrawn. */
export function wasGranted(row: Pick<RequestRow, 'identityState' | 'identityLookedAt'>): boolean;
/** `use` only with a proof, or with staff's `allow` for a Page that was never withdrawn; that an owner agreed to our request is `prove`. */
export function accessStep(facts: {
  access: Access; askedAt: string | null; wasGranted: boolean; noneAt: string | null; now: string;
  /** proofOf() has a proof that is later than identity_changed_at; staff answered `allow` for this very Page. */
  provedNow: boolean; staffAllowed: boolean;
}): AccessStep;
export function lookAgainAt(facts: { lookAskedAt: string | null; openSince: string }): string | null;

// answers.ts (TADMS14a)
export type ManagerAnswer<T> =
  | { kind: 'ok'; value: T } | { kind: 'error'; error: WireError }
  | { kind: 'not_sent'; reason: NotSentReason; retryAfterMs: number | null }
  | { kind: 'lost'; code: string }
  /** `field`: the member of the input the build refused, where the wire names it, else null (TADMS09, 14). */
  | { kind: 'refused'; why: string; field?: string | null };
type Failed = Exclude<ManagerAnswer<never>, { kind: 'ok' }>;
export function afterCreate(platform: ManagedPlatform, answer: Failed): {
  to: 'ready' | 'waiting' | 'unknown' | 'refused'; reason: RequestReason | null; task: ListedTaskCode | null; waitMs: number | null; readBack: boolean; freeSlot: boolean;
};
export function afterTransfer(answer: Failed): { to: 'ready' | 'failed' | 'unknown'; task: ListedTaskCode | null; waitMs: number | null };
export function afterClose(answer: Failed): { to: 'again' | 'read' | 'by_hand'; waitMs: number | null };

// leave-rules.ts (TADMS06b, part TADMS23c). Every fact may be null: not known, so it waits.
export type LeaveStep = 'pause' | 'await_figures' | 'money_back' | 'remove' | 'close' | 'last_leads' | 'end';
export function nextLeaveStep(facts: LeaveFacts, now: string): { do: LeaveStep; task: ListedTaskCode | null } | { waitFor: LeaveStep; until: string | null };
export function mayCancel(facts: LeaveFacts): boolean;
export type IdleCode = 'opening' | 'money_out' | 'keys_missing' | 'campaigns_left' | 'account_open';
export function idleCode(facts: IdleFacts): IdleCode | null;

// watch-rules.ts (TADMS06b, part TADMS24a). AdsWatch and AdsWatchSeen are those of @erp/db. Begin with `nothingSeen`; `nextStep`, send, `seenAfter`,
// until the step is `note`; then `judge`.
export function nothingSeen(now: string): WatchSeen;
export function seenAfter<S extends SentStep>(platform: ManagedPlatform, slot: AdsWatch, before: WatchSeen, step: S, reply: WatchReply<WatchAnswers[S['do']]>, now: string): WatchSeen;
export function nextStep(platform: ManagedPlatform, slot: AdsWatch, seen: WatchSeen, now: string): WatchStep;
export function judge(platform: ManagedPlatform, slot: AdsWatch, seen: WatchSeen, now: string): AdsWatchSeen;

// invoice-rules.ts (TADMS25a). Whole minor units of the line's currency.
export interface InvoiceInput {
  /** What the figures of the platform say was spent, without fee and tax. `complete`: every day of the month is settled. */
  counted: { minor: number; currency: string; complete: boolean } | null;
  /** `invoicedMinor`: before tax, with the fee. `surchargeMinor`: the fee the invoice names; null: it names none. */
  line: { invoicedMinor: number; surchargeMinor: number | null; taxMinor: number; currency: string };
  /** From spending by country and the dated rates; null: not known. Without places that have a fee: 0 and 0. */
  expected: { lowMinor: number; highMinor: number } | null;
  /** What the customer's ledger has booked for the month; null: not known. */
  ledger: { minor: number; currency: string } | null;
  /** Tax in basis points of the invoiced amount, of the account's last accepted line; null: none was accepted yet. */
  knownTaxBp: number | null;
}
export type InvoiceWhy = 'currency' | 'not_counted' | 'incomplete' | 'more' | 'less' | 'surcharge_unexpected' | 'surcharge_unknown' | 'surcharge_unsure'
  | 'ledger' | 'not_booked' | 'tax_unusual';
export interface InvoiceVerdict {
  ok: boolean; why: InvoiceWhy[];
  /** The line without the fee; null while the fee is not known for certain. */
  mediaMinor: number | null; unexplainedMinor: number | null;
  /** Fee and tax. */
  ourCostMinor: number;
}
export function judgeInvoice(input: InvoiceInput): InvoiceVerdict;

// invoices.ts (TADMS25b), in packages/server-admin/src/advertising/
export interface InvoiceSource {
  /** Our id of the account at a place, an earlier round too; null: not found, and nothing else is asked. */
  accountOf(at: { tenantId: string; platform: ManagedPlatform; externalId: string }): Promise<string | null>;
  countedOf(at: { tenantId: string; accountId: string; platform: ManagedPlatform; month: string }): Promise<InvoiceInput['counted']>;
  ledgerOf(at: { tenantId: string; accountId: string; platform: ManagedPlatform; month: string }): Promise<InvoiceInput['ledger']>;
  expectedOf(at: { tenantId: string; accountId: string; platform: ManagedPlatform; month: string }): Promise<InvoiceInput['expected']>;
}
export interface InvoiceLine { externalId: string; invoicedMinor: number; surchargeMinor: number | null; taxMinor: number; currency: string; version: number | null }
export function compareInvoices(source: InvoiceSource, input: { platform: ManagedPlatform; month: string; lines: readonly InvoiceLine[]; setBy: string; now: string }):
  Promise<{ externalId: string; answer: 'stored' | 'unknown' | 'conflict' | 'refused'; verdict: InvoiceVerdict | null }[]>;
export function acceptTax(input: { platform: ManagedPlatform; month: string; externalId: string; version: number; by: string; note: string; now: string }): Promise<boolean>;

// spending-gate.ts (TADMS25b)
export type SpendingRefusal = 'no_invoice_comparison';
export function registerInvoiceComparison(name: 'platform-invoices' | 'stand-in'): void;
export function managedSpendingRefusal(): SpendingRefusal | null;

// views.ts (TADMS26a; TADMS25b, part TADMS26c), in packages/server-admin/src/advertising/: one function `<shape>Of(facts)` for each schema of api-contract-admin/src/advertising/managed.ts
export type PauseCause = 'stopped' | 'limit' | 'total' | 'funds' | 'blind' | 'changed_outside' | 'staff' | 'tenant' | 'platform' | 'portfolio' | 'page_access'
  /** The customer has not paid us; its plan has no advertising any more; the plan's last day is over. */
  | 'unpaid' | 'module_off' | 'plan_over' | 'unknown';
export interface Pause { cause: PauseCause; since: string; endsWhen: 'money_received' | 'next_month' | 'staff' | 'tenant' | 'by_itself' | 'unknown' }
```

## 8. The report

Line 1 `STATUS: DONE` or `STATUS: BLOCKED`; then each "Done when" item with command and result; `Verify: exit 0 in …` (section 1; not by the second of a pair and not by a review step); `Rule 14:`;
`Deviations:`; `Also changed:`; `Provides:` (exported names with their signatures, for the next builders); `Skipped:`. Write "none"
where a line has nothing.
