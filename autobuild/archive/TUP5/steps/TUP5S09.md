# TUP5S09 · The independent review of the whole track, and hardening

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S09`, which holds your full run to the source tree as it is, and `... reviewed TUP5S09`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S09 >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S09-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S09-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S09`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

Someone who built none of it has read the wall between two users of one tenant as a whole, attacked it, and repaired what was wrong, each repair with a case that was red before.

The spec's one step TUP5S09 is three here: TUP5S09a takes the readings when the source stands still, TUP5S09b writes the documents. `main` is merged by the track session, normally before this step (last section); this step never merges.

This step runs on Fable at high: it **is** the independent review that `autobuild/COORDINATION.md` section 13, point 1, requires before the merge, so nothing is owed for it and `autobuild/FABLE_OWED.md` gets no row.

## Read

- autobuild/SPEC.md: "Independent review", Q47.1 to Q47.16, "Frozen clauses changed"; docs/design/part-47.md sections 3, 7 and 9
- `git diff --stat 640ee88df9e6f59d4ac883bc0384b78a09e3f355...HEAD -- . ':!autobuild'`, then **line by line**: packages/server/src/personal/makers.ts, caller.ts, load.ts, sweep.ts, forget.ts, switch.ts, packages/db/src/personal.ts, the change of packages/db/src/logs.ts, tools/checks/personal-tables.mjs, both migrations 47xx, the entry of the page in Settings (TUP5S10a: packages/server/src/shell/registry.ts and answer.ts, `buildMe` in packages/server/src/procedures/me.ts) and the screens (apps/client/src/views/settings/personal.tsx and personal-access.ts, apps/client/src/screens/settings.personal.tsx, apps/admin/src/routes/personal-switch/)
- **Only then**, when `Findings:` stands in your report: `grep -n "For the chain session:\|not repaired\|left open" autobuild/reports/TUP5S*.md`. Do not let the reports tell you where to look

## Owns

- every file this track made or changed, for repairs; a test beside each repair, in packages/server/test/personal/attacks.test.ts (new) when it belongs to no other file
- docs/contracts/configuration.md and docs/contracts/permissions.md only when a clause does not say what the code does (then a new record line that names this step's review); docs/THREAT_MODEL.md (rows of the part, below), autobuild/FINDINGS.md (its form, new lines) for what is found, docs/DECISIONS.md (`- TUP5S09:` lines)

## Do not change

The `protect` list, no frozen test, no limit, no test weaker than it was. If the work needs a change of a frozen contract test: `STATUS: BLOCKED` with the file and the reason.

## Interfaces

- **Reads**, as the spec orders: "`makers.ts` line by line, `ownRows`, `ownColumns`, `personalCaller`, the check and what it cannot see, `hiddenFromTenant`, the sweep's deletions and counts." Of the two screens: whether an admin learns from the page that a colleague has a personal layer, and whether staff can stop or allow a part unasked. For each write in the report under `Findings:` what you looked for and what you found, also when it is nothing.
- **Attacks** by the numbers of the table in design section 9 that this track carries. Four that no earlier step has are new cases of attacks.test.ts, titles starting `attack <n>` or `attack <name>`: `attack 14` (a statement that forgets the user), `attack 16` (the second user of the same role: `config.resolved` of both in turn, in one warm
  process, with rows of `personal_users` for each), `attack two companies` (a member of two tenants with a layer in one: the other shows nothing and its sweep leaves it), `attack leaver` (removed, 31 days, invited again on the day of the
  deletion). The others have cases already (titles that exist: section "After the fourth merge"): 11 (a support session changes; a builder's preview reads, live, read-only and as roles), 17 (the admin reads the log, the export and a restore's row after a change written as TAS1 writes it, and after the sweep), the race (a write between the sweep's reading and its deletion, and at the final transaction of `forgetPersonal`) and
  the outage (switch, settings and membership unreadable in turn: the app opens, nothing is allowed that was off, nothing is deleted). For each write one line `Existing case: <attack> <file> "<title>", planted: <fault>, red: yes` after you planted the fault and saw it red. Where no case goes red, write one.
- **The reviews of all steps** are controlled here: `reviewed --control` names a step whose review was dropped after three tries (autobuild/state.json) or says nothing. Review that step yourself by the section "For the reviewer" of its brief and write one line `Reviewed here: <id> Ran: … Planted: … Callers: … Read: …` into your report.
- **Callers**: follow every function this track changed (`auditListQuery`, `readAuditPage`, `auditItems`, `buildMe`, `shellOf`, `registerShellEntries`, `setTenantValue`, `resetTenantValue`, the handler of `config.resolved`, `registerServerJobs`) to all its callers, tools and staff side included, and list them under `Callers:`.
- **No access by the layer**: prove by search and a case that `config`, `permissionsVersion`, `configVersion` and `accessDigest` are the same with and without rows of the part.
- **What another track relies on**: read the exports named "final" in the briefs (`grep -n "final" autobuild/steps/TUP5S0*.md`) and check that each exists under that name and shape; list them under `Exports:`. `hiddenFromTenant` is exported by packages/db/src/logs.ts only, not by the package's index.ts: say whether another track needs it there.
- **THREAT_MODEL.md**: rows for "a colleague at the next desk" (the wall is code: one maker, one builder, the check, the matrix, what remains) and "the admin and the audit log", in the form of the neighbours.
- A finding you do not repair needs its reason and a line under `For the chain session:`.

## Done when

- `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/attacks.test.ts 'attack 14=1' 'attack 16=2' 'attack two companies=1' 'attack leaver=2'` passes
- `pnpm test packages/server/test/personal packages/db/test/personal.test.ts packages/db/test/logs packages/server-admin/test/logs tools/checks/test/personal-tables.test.ts` passes
- `node autobuild/steps/tup5-checks.mjs reviewed --control TUP5S01 TUP5S02 TUP5S03 TUP5S04 TUP5S05 TUP5S05a TUP5S06 TUP5S07 TUP5S08 TUP5S08a TUP5S10 TUP5S10a` passes (never write into another step's review)
- `node autobuild/steps/tup5-checks.mjs surface` passes
- the report has the lines `Findings:`, `Existing case:`, `Callers:`, `Exports:`, `For the chain session:` and `Verify:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S09` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
You review the repairs, the attacks and every line `Reviewed here:`, and you have seen none of them. Faults to plant: the user condition dropped from `ownRows`; `change` allowed in a support session; the count of `forget` skipped; `hiddenFromTenant` answering false. Each must turn a case of attacks.test.ts or of the matrix red. Then attack once in a way the report does not name.

## Out of scope

- The readings (TUP5S09a), the documents (TUP5S09b), the merge of `main`, new behaviour.

## After the merge of main (24 December 2026, commit aaffa6cca; this wins over the text above)

Read the track with `git diff origin/main...HEAD` (three dots), never from 640ee88df: that would show all of `main`.

Two users of one browser: read the shell and S10's pages with this question too (A's personal value kept in the client after B of the same role signed in); the runtime's own cache is chain C's repair, name it only.

## After the second merge of main (25 December 2026, commit cb441ab8a; this wins over the text above)

Two merges of `main` were made (aaffa6cca, cb441ab8a). Review as part of the track what was resolved by hand: `git show --remerge-diff cb441ab8a -- apps packages`, above all apps/client/src/api.ts (`readMe` drops a configuration held while nobody was known, `followOwner` of main empties the app's client when `me` names another user) and the export `ownerOf` in packages/runtime/src/data/index.ts. They are part of the wall between two users: plant a fault in each (the condition on `ownerOf` dropped; `followOwner` not called) and see a test go red. The runtime's gap that the text above calls chain C's repair is repaired in `main`: judge the two together. packages/db/src/platform-api.ts and packages/server/src/testing.ts also hold code of other tracks.

## After the third merge of main (25 December 2026, commit 117915a5c; this wins over the text above)

Read also `git show --remerge-diff 117915a5c -- apps packages`. Its hand-made part touches the wall; TUP5M4 planted one fault in it (without the cut of `versions` three cases of audit-quiet.test.ts went red), and no review has read the whole: `main`'s restore now writes `versions` per table into its row of the tenant's log, and `withoutPersonalCounts` (packages/server/src/procedures/audit.ts) cuts those of the `personal_*` tables as it cuts their counts, else an admin would read how often members saved things of their own. Plant the fault: drop the `versions` cut and see packages/server/test/personal/audit-quiet.test.ts go red. Look for any other member of that row, or of any row a restore writes, that says something of a member's own.

The restore changed: the swap holds the tenant's records lock exclusively, replay hooks have an optional `before`, `run` writes only through its `tx` (`forgetPersonalIn(tx, who)` fits: check it); events set aside are judged by the snapshot (restore/point.ts); a save held up by those locks answers `TENANT_BUSY` (`isWriteHeldUp`): do the personal writes give it too, and does the sweep bear it?

## After the fourth merge of main (25 December 2026, commit 2b04f9a59, `main` 1d977f9e2b; this wins over the text above)

Read also `git show --remerge-diff 2b04f9a59 -- apps packages`: packages/server/src/procedures/me.ts (`customerFeatures(await toldFeatures(features))`, both cuts), packages/db/src/platform-api.ts (one `readWithin` for `pingDb`, `personal_switch` and `database_touch`), apps/client/src/api.ts (`QUOTA_SHOWN_BY_CALLER` beside the event `personal-refused`), packages/config/src/features.ts, packages/server/src/testing.ts and packages/server/test/billing/support.ts; and `git show f400fd9e1`, which repaired four test files. `autobuild/reports/TUP5M4.review.md` reviewed this merge and planted 15 faults: open it only when `Findings:` stands in your report, as the reports of the steps.

Left open there, to be decided here: `ACCESS_CODE` in tools/checks/personal-tables.mjs (rule 5, access code imports no personal code) does not list `import-schedules/`, `datasources/`, `comments/`, `offline/`, `device/`, `portal/` and `knowledge/` of packages/server/src. Add those that decide on or copy record data, with a fixture that fails, or write the reason under `Findings:`.

Titles that exist, for the lines `Existing case:` (files in packages/server/test/personal/):

- 11: matrix.test.ts "matrix support session: changes nothing", "matrix preview: %s, is refused to read and to change"; caller.test.ts "caller: every preview is refused, a live one and one as roles too"
- 17: audit-quiet.test.ts "quiet list: a row as the assistant writes it, by the procedure it names", "quiet export: both formats, over several pages, hold the rows of the list and no other", "quiet list: a restore's row does not count the members' own things, its total neither", "quiet export: a restore's row is cut as in the list"; sweep-quiet.test.ts "quiet sweep: audit.list shows the admin nothing, nor staff who act as one", "quiet sweep: the export of the log holds nothing of it, in both formats"
- the race: sweep.test.ts "sweep: a user who is back between the mark and the deletion keeps everything"; forget.test.ts "forget: a write exactly between the last empty reading and the last transaction"
- the outage: switch.test.ts "personal switch keeps the last answer for less than 60 s of failed reads, then all is off"; me.test.ts "me personal: a stop that cannot be read takes the four keys out, and me.get still answers"; load.test.ts "load: the app opens when the row or the settings cannot be read"; sweep.test.ts "sweep: a membership that cannot be read ends the run by a throw and nothing is written"

A title is no proof: each still needs its planted fault, seen red.

## After the fifth merge of main (wins over the text above)

The track session merged `main` d6a2ca746 as commit 44252030f, and TUP5S10, built on the old shell, into that as 2c76b4e6c, before TUP5S10a. TUP5S10a repaired what the two merges broke and made the first full verify on them; its review read both. So this step starts on a proven tree, and its own full verify proves its repairs. A test that is red on `origin/main` too is not this track's: name it, with its run, under `For the chain session:`.

**Read** `git show --remerge-diff 44252030f -- apps packages tools` and the same for 2c76b4e6c yourself, before the review of TUP5S10a (`Merge read:` there names the files). `git diff origin/main...HEAD` stays the way to read the track. Settled by hand, or worth reading beside it:

- packages/server/src/procedures/me.ts: `features` keeps both cuts, `customerFeatures(await toldFeatures(...))`, and `main`'s new `shell` (`shellOf`) gets the same told list from TUP5S10a on. Look for any other member of `me.get` or of `device.open` that is worked out from `ctx.features` and tells of a stopped part: `ask`, the numbers, the locks, `navigation`.
- packages/server/src/shell/answer.ts, registry.ts: `needs`, the told features. Can an entry, a lock or `/module/<key>` say that staff stopped the layer, or that the company has it, to a member without `customize`?
- apps/client/src/views/shell.tsx: this track's `useConfigFollows` beside `main`'s menu from `me.shell`; apps/client/src/api.ts: `readMe`, `followOwner`, `endOwnWork`, `personal-refused`. Is there an order of sign-out, sign-in, poll and late answer in which B is given A's `config.personal`, or B's own configuration is dropped and not read again?
- packages/server/src/settings-module/modules.ts (four modules), packages/config/src/features.ts, packages/db/src/schema/tenant.ts and tenant-tables.ts: `personal_users` is among the 61 tables a restore puts back, 67 are kept. packages/server/test/billing/support.ts: no `personal.*` key in the helper plan.
- packages/server-admin/src/restore/engine.ts and packages/server/src/procedures/audit.ts: the cuts of the members' own counts beside the new hooks `knowledge.audience` and `voice.keep_recordings.off`.
- docs/contracts/configuration.md: the last record line in docs/DECISIONS.md is one of `merge of:` two reviewed hashes; it needs no review by the rule of tools/checks/frozen.mjs. Read all the same that `main`'s §7.15 and this track's §5.14 do not speak against each other.

**Tables of one user beside the family.** `main` brought `voice_recordings`, one person's recordings outside `personal_*`. It is `main`'s and has a case of its own in the isolation suite: judge only whether something of this track (the sweep, `forgetPersonal`, the quiet list) is expected to know it, and write the answer under `Findings:`. With `personal_users` the isolation suite must see one table more than `main` alone (141, section "After the sixth merge").

**The folder list of the check** (`ACCESS_CODE`, left open above) has two candidates more: `shell/` and `voice/` of packages/server/src, new with this merge. Neither imports personal code as merged. `shell/` decides what a member is shown and gets the told features as a parameter, so it has no reason ever to import the personal folder; decide on both with the others, by a fixture that fails or a written reason.

**Two people in one browser, second part.** `main`'s rule (docs/DECISIONS.md, `K10R1`, `K11R1`): what a screen goes on doing after an `await` is given up when the person who began it is no longer the one signed in. TUP5S10a made the company's page take `ownWork()` once, as it opens, and has the cases `personal settings page: left open by A`. **Here it is attacked, not built:**

- plant three faults and see those cases red: the page calling `api` instead of `work.api`; `ownWork()` taken at the click; `endOwnWork` not called at `unauthenticated`. One that stays green is a finding, with the missing case;
- then try what they do not hold: the two readings after a save, "Try again" of a failed list, `leaveAllTo` (inside `followOwner`: the clients of closed pages), two tabs;
- give the staff's page the same question and a case (apps/admin/src/routes/personal-switch/, `sameSession` and `isMine` of apps/admin/src/staff-session.ts): a stop asked about by one staff member is never sent or confirmed in the name of the next.

"Done when" has one more command: `pnpm test packages/server/test/shell apps/client/test/personal-settings.test.tsx apps/client/test/api-personal.test.ts apps/client/test/shell-personal.test.tsx apps/client/test/another-user.test.ts apps/admin/test/personal-switch.test.tsx`. The reviewer runs it too, and plants two more faults: `shellOf` judging by `ctx.features`; the page calling `api` instead of `work.api`.

`surface` now compares the tree with the `main` merged last as well: a line of `main`'s tests that asserts something, a shared line or a file of `main` that is gone is refused. When a repair here needs such a change, say so under `For the chain session:` and do not work around it.

## After the sixth merge of main (wins over the text above)

The track session merged `main` 44bf6a0d12 (chain F's bundle 2 and repairs 23) as commit 51eb6b3d66, after TUP5S10a (dca920f55). It was prepared in a clone by reading alone, in three merges: 035d69ad3 (`main` 67c333883b, all that was settled in code), a4df73221 (TUP5S10a into it) and 1dc40b626 (`main` 44bf6a0d12; only docs/DECISIONS.md was settled). TUP5S10a's own full verify ran before them, and **no test has run on the three together: your full `pnpm verify` is the first** (TUP5S10a's took 4,954 s). So start with the tests named below, before the attacks, and repair by the cause, never by changing an expectation of `main`. A test that is red on `origin/main` too is not this track's: name it, with its run, under `For the chain session:`.

**Read** `git show --remerge-diff 035d69ad3 -- apps packages tools` whole. `node autobuild/steps/tup5-checks.mjs merges TUP5S09 b60069848` prints the files settled by hand (17, all of 035d69ad3); your reviewer names each on a line `Merge read:`, or the gate is red.

Run first: `pnpm test packages/server/test/export packages/server/test/jobs/accounts.test.ts packages/server/test/personal packages/server-admin/test/export-delete packages/server-admin/test/logs packages/server-admin/test/restore packages/db/test packages/config/test packages/api-contract/test packages/records/test/owner packages/server/test/billing packages/server/test/isolation/client-functions.test.ts` (split it as the database allows; one command at a time).

**Four choices of the merge about the wall. Judge each, and write the answer under `Findings:`.**

1. **The export of a workspace.** The file goes to the customer now, by named columns (packages/server-admin/src/lifecycle/export-columns.ts). `personal_users` is in no archive: `UNEXPORTED_PERSONAL_TABLES` (packages/db/src/tenant-tables.ts; not in export.ts, because `personal-tables` lets only a few files name such a table), used in `tablesLeftOut` as `RECORDINGS_TABLE` is. The manifest names the table in `leftOut`, the same for every workspace. Two tests of `main` list it as left out (export-secrets.test.ts, export-delete.test.ts); no assertion changed. `EXPORT_RULE` stays 1: no archive of `main` ever held the table. Plant: take it out of `tablesLeftOut`; without a line in `TENANT_COLUMNS` it stays out at run time all the same, so say which case, if any, goes red. Is one missing: an archive of a tenant with a row of `personal_users` that holds neither the table nor a word of `has_layout`? Write it.
2. **What still goes into that archive**: the audit rows `personal.changed` and the events `personal.*` (the sweep and an erasure write both, without a user or a number; from TUP1 on a member's own change writes the row with its actor). Design D11 says "the full export has them", and it was written when only staff held the file. `main` keeps the rows about a kept voice recording out by `ROWS_KEPT_OUT` (export.ts). The merge left this open and changed nothing. Decide: leave out what `hiddenFromTenant` names, by the same map and with a case, or write the reason. docs/REQUIREMENTS.md section 21 and C47-4 (a member's own **fields** are in the full export by default) are the owner's: they are not decided here, only named for TUP2.
3. **An undone restore.** `main`'s swap writes `outbox.reopened` into its row of the tenant's log: how many events are sent after all, without topics, so events `personal.*` are counted in it. `withoutPersonalCounts` leaves the number out whole. Two shapes were added to audit-quiet.test.ts "quiet list: a restore's row of another shape is answered without an error", never run. Plant: show `reopened` again.
4. **The job `personal.sweep`** names `account: 'records'` (packages/jobs/src/account.ts): it goes on for an account that does not pay, because it only deletes what is due, notes and stamps. Judge it against `sweepRun`: does anything in it start, send or spend? Is a member of a `shut` or `restricted` account ever read as gone (`tenantMember`), and does a write in that stage pass? Write the case when none shows it.

**The restore engine** (packages/server-admin/src/restore/): `reportTotals` keeps this track's `forTenant` beside `main`'s `deletedBack`, `commentsBack`, `filesBack`, which count records, comments and files, nothing of a member's own. The order in the swap is now: rows, records that stay deleted (deleted.ts), versions, configuration, outbox, events that wait again, notifications, then the replay hooks, so `forgetPersonalIn(tx, who)` in a hook's `run` still comes after the rows. To check: (a) `main` deletes records again that the restore would bring back; their own values (TUP2) are then found by the sweep only, after 30 days: is that said where TUP2 reads it? (b) an undo can send `personal.swept` again: nobody listens to it, look that this holds. (c) A restore brings back a row of `personal_users` of a person erased since; the hook is T12I's: name it under `For the chain session:`.

**Settled elsewhere:** packages/db/src/platform-api.ts keeps `main`'s one bounded read (`withinLimit`, `rows(…, limitMs)`, `PlatformTimeout`); this track's `readWithin` is gone, and `personal_switch` gives up after its own 4 s (packages/db/test/ping.test.ts). `main`'s rule "a stored limit of 0 means none" (`isLimitValue`) touches nothing here: `PERSONAL_LIMITS` are constants. Three record lines of docs/contracts/configuration.md in docs/DECISIONS.md became `clause:` lines, because `main` names the same parents and a hash can be a parent once; the text of §5.14 and of permissions.md §5.8 is unchanged.

**TUP5S10a** (autobuild/reports/TUP5S10a.md) hands `shellOf` the told features as a fourth parameter `told`, by which the entries and the Ask button are judged; the locks read `ctx.features`. Its one repair of the fifth merge: `kpiEnv()` in tools/kpi/personal/shared.mjs sets `NODE_ENV: 'test'`, because `main` counts sign-ins without a client address together outside a software test. Judge that this loosens no limit the measures are taken under.

**Two people in one browser, third part.** `main` has a page for the second factor (`/login/second-factor`, apps/client/src/views/login-second-factor.tsx, `goOn`; `forgetSession` in login.tsx) and a sign-in that may answer `challenge`. A new way for B to follow A in the same tab: is A's `config.personal` gone on it, and is A's `ownWork()` ended? Add the case where none holds it.

**Counts:** 141 tenant tables (`main` alone 140); a restore puts 61 back and keeps 70.

**Screens and blocks.** The rule "Blocks first" (autobuild/COORDINATION.md section 10.9, docs/REQUIREMENTS.md 4.2) asks a report line `NOT FROM BLOCKS: <screen>: <reason>` for a page written by hand. Two screens of this track are: `/settings/personal` and the staff's `/personal-switch`. When the reports of TUP5S10 and TUP5S10a have no such line, write it into yours, with the reason, after judging it: a hand-built form for values the settings registry holds needs one that stands.

**Who reviews.** This step runs on Fable at high, as said above: nothing is owed and `autobuild/FABLE_OWED.md` gets no row. Already seen on this merge before you began (track session, 25 December 2026): typecheck, lint, check, and 1,619 tests in 82 files (export, job accounts, personal, shell, export-delete, logs, billing, api-contract, record owner, the client's personal files) are green; the full verify is yours.

## Added after the build: the merge of main 5067f0a71 (29 December 2026)

After this step was built, `main` was merged on top of it (commits ea1307453f, 3ccc2463dd, 571a919d2d; report `autobuild/reports/TUP5M5.md`). The reviewer of this step reads that merge too: the hand-settled files, the places the report names as uncertain, and whether main's new code (assistant, intake, finance) opens a way to another user's personal rows. The commands of "Done when" are run on the merged tree; a figure in them that moved only because main grew is corrected, not failed. One full `pnpm verify` on the merged tree is enough for builder, reviewer and gate together; its exit line goes into the review.
