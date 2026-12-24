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
- **The full run of a review step is yours**, because a Fable agent must not spend its time waiting: when its agent has ended, run
  `node autobuild/steps/tadm-checks.mjs save <step id> --report` (it runs the full `pnpm verify`, records it and adds the line
  `Verify:` to the report), then the gate. Red in a test outside the track: the rule above, by you.
- **The pause.** After the gate of TADMS00 run `node autobuild/ab.mjs pause "waits for <tracks>"`. Resume only when `origin/main` holds
  what the next step's `needs` asks and is merged in here; do the same before every later step whose needs are not there yet.

## 2. Free steps and waiting steps

- The title and the line `Mark:` say it. **A free step** uses only what `main` had on 22 December 2026 (`7cdb2546`). It imports no
  `@erp/ads`, no `@erp/ads-wire-*` and nothing below `packages/server/src/advertising/` outside `managed/`; it names no feature key
  `advertising.*`, no table or function of another track; it never copies, stubs or guesses a piece of them. The gate runs `free`.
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
  commands: `run <n> sh -c '...'`). Without it the command would reach the main database. A lane never runs `save` or a full verify; its report has no line
  `Verify:`; it does not touch `docs/DECISIONS.md` or `autobuild/FINDINGS.md`: its lines stand in its report under
  `Lines for docs/DECISIONS.md:` and `Lines for autobuild/FINDINGS.md:`, ready to be copied. It leaves its work uncommitted.
- **In the main checkout** a reviewer or builder runs such commands as `autobuild/steps/lane.sh main <command>...`.
- `lane.sh` lets at most two short runs go at once and keeps all of them out while a full run (`lane.sh full`) goes. A command that
  waits is not stuck: a full run takes up to half an hour. Start it in the background, go on writing or reading, and look again in
  calls of under ten minutes. Never go around the lock.
- **Slow commands side by side.** Every test and check still runs, as often as before; only the waiting gets shorter. Commands that do
  not depend on each other go into one call, each with its own log and exit code, for example
  `lane.sh run <n> autobuild/steps/phases.sh` runs typecheck, lint and check at once; the gate uses it too.
  Look at every exit code. Long test folders are split into two runs that share no file, never more than two at once in a lane. A script you write
  to check or measure ends in about a minute, unless a reliable answer needs longer. A run that fails under load on a time limit: run that file
  alone before you call it a failure or a pass.
- **The review of a step may be made in its lane, before the join** (24 December 2026): by an agent that did not see the work, on Opus at
  high effort, with its report beside the builder's. Then the one full run covers the reviewer's changes too. The gates stay as they are.
- **A review runs and tries to break** (rule of the chain session, 24 December 2026): the step's own tests, at least one planted fault in
  each rule or function that matters (a test must catch it; it is taken out again), and every changed procedure, function or table
  followed to all its callers and readers. The report ends with two lists, `Ran:` and `Read:`. One that ran nothing is done again.
- **Lock order of managed advertising** (TADMS04's review, TADMS05c): the tenant's row, then its slots by id, then its tasks. A function
  that writes a task for a tenant, or reads its row, while it holds a slot locks the tenant's row (`for key share`) first; several
  tenants in the order of their ids. Test a function that locks against the real `deleteTenant` in both orders.
- **Report labels:** each answer begins on the line of its label (`Provides: a.ts (x), ...`); run the plan's `report` command yourself.
- **Joining, by the orchestrator:** when `ab.mjs` has issued the step, points 5 to 7 below, with `git apply --3way`; both sides of a shared list stay. `autobuild/steps/join.sh <n> <step id>` does it and makes the full run, the gate, the review and the commit, one full run and one
  independent review for every step as planned.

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

- **No call to an advertising platform or to Stripe, no real credential, nothing that spends money, no screen and no browser test
  but in TADMS34 to TADMS36 (owner, 23 December 2026: screens are built with their feature; docs/REQUIREMENTS.md section 23), no new
  feature key, permission or alarm code, no deploy.**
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
  platform's message, another tenant's id.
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
  TADMS01 and TADMS10 may ask for, `4127` to `4129` stay free. **The spec puts the invoice lines and the functions of the daily look into 4122**; they have a file of their own so
  that no step is twice the size it should be. TADMS05b writes that line into `docs/DECISIONS.md`; TADMS32's `Deploy:` names five files. The
  migrator applies every file not yet applied, whatever
  its number: on a fresh database 4120 runs after TADS's 4110 to 4119, on ours before them. So **a file of ours names no table,
  column, function or type of another track.**
- `pnpm db:migrate` and `pnpm db:migrate --target test`. A migration applied once refuses a changed file. Until the track is merged,
  a mistake in one of our files is corrected **in the file itself**; then the local databases are rebuilt: drop every database listed
  in `tools/db/lib.mjs` under `databases`, `pnpm db:setup`, both `db:migrate` commands, then
  `pnpm test tools/seed/platform.test.ts` once.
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
    | requests | `identity_wanted jsonb` | the Page named while its route was refused: id, name, proof, instant; tried again after 2 minutes (Q41.1230), and after a new round |
    | requests | `identity_none_at` | the first of two reads that said `none` (Q41.1232), and the 30 days after it |
    | requests | `identity_signed_by`, `identity_lease_until` | which connection listed the Page last; two callers share one list (Q41.1234) |
    | requests | `close_tried_since`, `close_sent_at` | closing: 10 days, and "step (4) was not sent" (Q41.1250 to Q41.1252) |
    | deposits | `ended_at` | set with `done` and `failed`; "read after the last deposit ended" (Q41.1241, `leftMinor`) |
    | deposits | `balance_since_minor` | `judgeDoubt`: the highest (money in) or lowest (money back) balance read since `sent_at` |
    | deposits | `last_complete_at`, `looked_at`, `paused_seconds` | `judgeDoubt`, `nextLookAt`, as for a request |
    | deposits | `is_transfer boolean not null default true` | false on an `outside` row whose entry had `transfer: false` (point 14) |
    | deposits | `note` | the staff's note, at most 500 characters |
    | balances | `min_in_minor` | the smallest amount in, beside `max_back_minor` |
    | balances | `transfers_long_read_at` | `readListFrom`: the start of the last complete read of 35 days |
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
    it counts for nothing. Both end the task. `tasks.done` ends only the task; the row stays counted as before. Such a row has its
    `transaction_id`, so reading its entry again (rule 1) changes nothing in it, whatever its state.
15. **`force` on a request in doubt** (`unknown`, Q41.1253): its slot becomes `used` with a null `external_id` and a null `tenant_id`.
    The table allows it, it counts under the limit for good, and the daily look never calls it gone.
16. **`ads_task_put` on an open task raises `count` and also replaces `params`**: the names of missing members and the numbers in a
    task change while it is open. Q41.1260 says "raises `count` only". **`p_params` null keeps the params that stand** (an empty object for
    a new task), so that whoever only puts a task does not wipe the number another job wrote. **`subject`** is also set for `smart_plus`: our
    `account_id`, although Q41.1202 says "empty for every other code", because a tenant can have several connected accounts (TADT2 puts the
    task for these). No table, function or check ties a code to a subject, to a managed account or to a request.
17. **A new round** (`beginAgain`): `round` + 1; new `marker` and `account_id`; `state` `waiting`. **Kept:** `platform`, `created_at`,
    `wanted_by` and `barred_at` (only `wantAccount` changes these two). **Cleared:** everything else, namely `attempt` and
    `missing_reads` to 0, `paused_seconds` to 0, `hold` to false, and to null `sent_at`, `last_complete_at`, `looked_at`, `advertiser`,
    `error`, `external_id`, `parent_external_id`, `made_how`, `billing_ready_at`, `extra_ready_at`, `first_read_at`, `next_at`,
    `made_at`, `opened_at`, `leave_at`, `close_tried_since`, `close_sent_at`, `passed_over_at`. `reason` and `reason_since` are set
    anew. The identity: the route of the Page went back when the last round ended, so the old Page goes into `identity_wanted` (it is
    claimed and proved again, nobody is asked twice), `identity_id`, `identity_state` and `identity_proof` are cleared by point 18.
    **A claim** of a request sets `missing_reads` and `paused_seconds` to 0, `last_complete_at` and `looked_at` to null; a claim of a
    deposit sets `reads` and `paused_seconds` to 0, `balance_since_minor`, `last_complete_at` and `looked_at` to null.
18. **When a Page is set, replaced or cleared**, one function writes, in that transaction: `identity_proved_from`,
    `identity_signed_from`, `identity_signed_at`, `identity_staff_at`, `identity_missing_at`, `identity_none_at`, `identity_asked_at`,
    `identity_signed_by` and `identity_lease_until` to null, `identity_state` to `none`, `identity_proof` to the new Page's proof or, when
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

      Nobody writes "capped" or "cannot spend" of an account at Google or Microsoft.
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
    4. `closeAccount`: LinkedIn 35 days after `closed_at`; TikTok 30 days after it when leaving did not do it (`force`), so that money back has had
       its time.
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
    of one identity collide: one function `routeText(platform, identityId)` in `identity-store.ts`. The binding's `namedAs` when it has one (TADR
    adds the member), else: TikTok the bare id between the first and second `:`, the others the id as it is. Every claim, release, look for the
    holder and `pageHolders` uses it; the request keeps the whole identity.

28. **A closing writes two databases, so it can stop half way.** The tenant's row commits first, then the slot, never the other way: a slot with
    `closed_at` whose account still runs for the tenant would let the platform's job remove live campaigns. (`deleteTenant` is no exception:
    its tenant is closed, so its slots are watched already.) The call that closes may be repeated and then writes what is missing, and
    `registerSweep` (TADMS24) calls `ads_slot_closed` for every managed row that became `closed` in the last 30 days.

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
/** The most that may be written off in all; balanceMinor 0 when it cannot be read (Q41.1243). */
export function lossRoom(a: AccountMoney, balanceMinor: number): number;
/** What must be reversed now, 0 or above. */
export function lossToReverse(a: AccountMoney, balanceMinor: number): number;
/** Q41.1202: what may still lie there when nobody looks any more; 0 when a later reading of 0 proves that nothing does. */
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
  matched: { depositId: string; entry: TransferEntry }[]; outside: TransferEntry[];
};
export function judgeDoubt(input: {
  deltaMinor: number; sentAt: string; balanceBeforeMinor: number;
  /** Highest (money in) or lowest (money back) reading since sentAt; null: none. */
  balanceSinceMinor: number | null;
  completeReads: number; lastCompleteAt: string | null; now: string; pausedSeconds: number;
  /** ask_staff also when 24 allowed hours brought fewer than three complete reads. */
}): 'wait' | 'silence' | 'ask_staff';
/** From when the list is read: the daily look, the weekly long one, a closed account. */
export function readListFrom(input: { lastCompleteAt: string | null; lastLongAt: string | null; now: string }): string;
```

## 8. The report

Line 1 `STATUS: DONE` or `STATUS: BLOCKED`; then each "Done when" item with command and result; `Verify: exit 0 in …` (section 1; not by the second of a pair and not by a review step); `Rule 14:`;
`Deviations:`; `Also changed:`; `Provides:` (exported names with their signatures, for the next builders); `Skipped:`. Write "none"
where a line has nothing.
