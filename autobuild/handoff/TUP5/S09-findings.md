# TUP5S09: rescue copy of the review (builder, Fable)

Written 25 December 2026, 21:26 UTC. Twentieth copy. No planted fault is in the tree (`git diff --stat HEAD -- packages/db/src/personal.ts`
is empty after the last plant). `autobuild/handoff/TUP5/S09-wip.patch` holds:
(a) the repair of findings 3 and 4 (the check, two fixtures, its test), green: `pnpm exec vitest run
tools/checks/test/personal-tables.test.ts` (30 cases), `node tools/checks/personal-tables.mjs` (7334 files);
(b) the repair of finding 1 (packages/server-admin/src/lifecycle/export.ts `ROWS_KEPT_OUT`, `hiddenFromTenant` exported by
packages/db/src/index.ts and named in packages/db/test/write-path/exports.test.ts) with the new case
packages/server-admin/test/export-delete/personal-layer.test.ts: green with the repair, red without it (see finding 1);
(c) packages/server/test/personal/attacks.test.ts, new, nine cases since 21:09 (two `attack unpaid: restricted|shut, …`, see
finding 9; 9 passed; lint of the file ok, typecheck not run again after them); seven cases since 21:08 (the seventh, `attack no access: config,
permissionsVersion, configVersion and accessDigest are the same with and without rows of the part`, is green: 7 passed; typecheck not
run again after it), green alone: `node autobuild/steps/tup5-checks.mjs cases
packages/server/test/personal/attacks.test.ts 'attack 14=1' 'attack 16=2' 'attack two companies=1' 'attack leaver=2'` passes
("6 cases … passed"). The leaver and the two companies use real membership rows (`auth.member`), not the seam `memberOf`;
(d) two lines `- TUP5S09:` at the end of docs/DECISIONS.md. autobuild/FINDINGS.md has four new lines TUP5-F3 to TUP5-F6 (not in
the patch, which leaves autobuild/ out).
Green on the patch (21:04): `node autobuild/steps/tup5-checks.mjs surface` ("221 path(s) … none it must not touch"); the step's
own command `pnpm test packages/server/test/personal packages/db/test/personal.test.ts packages/db/test/logs
packages/server-admin/test/logs tools/checks/test/personal-tables.test.ts` (25 files, 297 tests);
`pnpm test packages/db/test/write-path/exports.test.ts` (8), biome on the changed files, and
`node tools/verify.mjs --only typecheck` (ok in 33 s at 21:06, on the patch as it is; an earlier run at 20:51, before the two new test files were
written, was green too), `node tools/verify.mjs --only lint` (ok in 17 s, 21:04) and `node tools/verify.mjs --only check` (ok in
90 s, 21:06), both on the patch as it is. **Not run: the full verify** (`node autobuild/steps/tup5-checks.mjs verify TUP5S09`;
TUP5S10a's took 4,954 s). Not written: autobuild/reports/TUP5S09.md, the rows of docs/THREAT_MODEL.md, `Callers:`, `Exports:`.

Planted and seen red so far (each restored): the user condition dropped from `ownRows` (packages/db/src/personal.ts: the text
`tenant_id = $1 and $2 is not null`): both cases `attack 16` red ("expected [ {…}, {…} ] to deeply equal [ {…} ]"), `attack 14` green,
as it must be; the two plants of finding 1; in packages/server/src/personal/sweep.ts the line `if (row.goneSince !== null) await
noteGone(run, who, null)` taken out: `attack leaver: back before the run of day 31…` red; the line `if (now - goneSince < LOST_MS)
return 'finished'` taken out: the same case red ("expected undefined to deeply equal {…}"); in packages/server/src/auth/members.ts
`tenantMember` without its condition on the organization: `attack two companies` red ("expected { goneSince: null, … } to be
undefined"). After each the file was copied back; `git status` shows the repairs alone.

## The lines `Existing case:` (planted 20:57 to 21:01 by a script, one fault at a time, each file copied back; the tree equals the patch after it)

Each fault stood alone in the tree while the named files ran (`pnpm exec vitest run <files> --reporter=json`, `ERP_CONTRACT=1`).

Existing case: 11 packages/server/test/personal/matrix.test.ts "matrix support session: changes nothing", planted: packages/server/src/personal/caller.ts, the line `if (kind !== 'read' && isSupport(member)) throw refusal('FORBIDDEN')` taken out, red: yes (1 of 21)
Existing case: 11 packages/server/test/personal/matrix.test.ts "matrix preview: %s, is refused to read and to change", planted: caller.ts `callingMember`, `|| isPreview(member)` taken out, red: yes (read-only, live, as roles)
Existing case: 11 packages/server/test/personal/caller.test.ts "caller: every preview is refused, a live one and one as roles too", planted: the same fault, red: yes (also "caller: a preview is refused first, then a change in a support session, then a part that is off")
Existing case: 17 packages/server/test/personal/audit-quiet.test.ts "quiet list: a row as the assistant writes it, by the procedure it names", planted: packages/db/src/logs.ts `hiddenFromTenant`, its second half made false (`or (false and coalesce(…`), red: yes (9 of 15)
Existing case: 17 packages/server/test/personal/audit-quiet.test.ts "quiet export: both formats, over several pages, hold the rows of the list and no other", planted: `hiddenFromTenant`, its first half made false (`(false and a.action = 'personal.changed'`), red: yes (also with the second half)
Existing case: 17 packages/server/test/personal/audit-quiet.test.ts "quiet list: a restore's row does not count the members' own things, its total neither", planted: packages/server/src/procedures/audit.ts, the line `if (versions) cut.versions = versions.rest` taken out, red: yes (3 cases, as TUP5M4 found)
Existing case: 17 packages/server/test/personal/audit-quiet.test.ts "quiet export: a restore's row is cut as in the list", planted: the same fault, red: yes
Existing case: 17 packages/server/test/personal/audit-quiet.test.ts "quiet list: a restore's row of another shape is answered without an error", planted: audit.ts, `reopened` shown again (`key !== 'reopened'` made `key !== 'never'`), red: yes (this case alone: the two shapes of the sixth merge hold it)
Existing case: 17 packages/server/test/personal/sweep-quiet.test.ts "quiet sweep: audit.list shows the admin nothing, nor staff who act as one", planted: `hiddenFromTenant`, first half false, red: yes
Existing case: 17 packages/server/test/personal/sweep-quiet.test.ts "quiet sweep: the export of the log holds nothing of it, in both formats", planted: the same fault, red: yes
Existing case: race packages/server/test/personal/sweep.test.ts "sweep: a user who is back between the mark and the deletion keeps everything", planted: packages/server/src/personal/sweep.ts, the second question taken out (`return forgetGone(run, who)` without `if (!(await isMember()))`), red: yes
Existing case: race packages/server/test/personal/forget.test.ts "forget: a write exactly between the last empty reading and the last transaction", planted: packages/server/src/personal/forget.ts `forgetLast`, the line `if ((await forgetBatch(tx, who, parts)) > 0) return false` taken out, red: yes (6 of 14)
Existing case: outage packages/server/test/personal/switch.test.ts "personal switch keeps the last answer for less than 60 s of failed reads, then all is off", planted: packages/server/src/personal/switch.ts, `return known?.value ?? ALL_OFF` instead of `knownWithin(now + waited, LAST_KNOWN_MS) ?? ALL_OFF`, red: yes (3 of 10)
Existing case: outage packages/server/test/personal/me.test.ts "me personal: a stop that cannot be read takes the four keys out, and me.get still answers", planted: packages/server/src/procedures/me.ts `toldFeatures`, every key told (`|| true`), red: yes (6 of 7)
Existing case: outage packages/server/test/personal/load.test.ts "load: the app opens when the row or the settings cannot be read", planted: packages/server/src/personal/load.ts, the error thrown on in the `catch` of `loadPersonal`, red: yes (5 of 23)
Existing case: outage packages/server/test/personal/sweep.test.ts "sweep: a membership that cannot be read ends the run by a throw and nothing is written", planted: sweep.ts, a failed membership read taken for "no member" (`.catch(() => null)`), red: yes

The reviewer's own four, seen here too: the user condition dropped from `ownRows`: both `attack 16` red; `change` allowed in a support
session: "matrix support session: changes nothing" red; the count of `forget` skipped (`if (false && read !== deleted)`):
"forget: a count that differs throws, names nobody and rolls the batch back" and "sweep: a part that cannot forget one leaver stops
neither the others nor the stamp" red; `hiddenFromTenant` answering false: see 17 above.

The faults of the merges and of the two screens, planted 21:01 to 21:03 the same way (the tree equals the patch after it):

- the condition on `ownerOf` dropped (apps/client/src/api.ts `readMe`, `if (ownerOf(queryClient) || true)`): 10 cases of
  apps/client/test/shell-personal.test.tsx red, among them "shell personal: a configuration held for nobody known, or for another
  workspace, is dropped" and "shell personal: without the feed nothing is read in 10 minutes without a cause"; none of
  api-personal.test.ts and another-user.test.ts.
- `followOwner` not called (api.ts): 12 red, among them another-user.test.ts "loses what was read for the one before in the same
  tick; the branding stays", "keeps no save of the one before, whose variables are theirs", and shell-personal.test.tsx "shell
  personal: when me names another user nothing of the first one's layer is drawn or kept".
- the page calling `api` instead of `work.api` (apps/client/src/views/settings/personal.tsx `useSave`): 5 cases
  "personal settings page: left open by A, …" of apps/client/test/personal-settings.test.tsx red.
- `ownWork()` taken at the click (`ownWork().api.settings.module.set` in the `mutationFn`): 4 of those cases red.
- `endOwnWork` not called at `unauthenticated` (api.ts): "personal settings page: left open by A, after a refused session: a press
  then sends nothing in the name of B" and another-user.test.ts "by a refused session: the same" red.
- `shellOf` judging by `ctx.features` (packages/server/src/shell/answer.ts): 7 red of 125 in packages/server/test/shell and
  me.test.ts, among them "personal entry: layout stopped by staff takes it from a company with no other part".

So every fault the brief names has a case that goes red. Not attacked yet (the brief's "then try what they do not hold"): the two
readings after a save, "Try again" of a failed list, `leaveAllTo`, two tabs, the second-factor page, the staff's page
(`sameSession`, `isMine`).

**To whoever goes on:** the tree is good only as far as it equals `HEAD` plus this patch. From 20:57 on the brief's faults are
planted one at a time by a script that copies each file back; if the run was cut in the middle, a planted fault may stand in one
source file. Check first: `git diff --binary HEAD -- . ':!autobuild' | cmp - autobuild/handoff/TUP5/S09-wip.patch`; when they
differ, the patch is right: `git checkout HEAD -- apps packages tools docs && git apply autobuild/handoff/TUP5/S09-wip.patch`.

## Done so far

- Read whole, line by line: packages/db/src/personal.ts, the change of packages/db/src/logs.ts, both migrations 47xx,
  packages/server/src/personal/{makers,caller,load,sweep,forget,switch,batch,parts,settings}.ts, parts/layout.ts,
  packages/server/src/jobs/personal-sweep.ts, tools/checks/personal-tables.mjs, the track's diff of packages/server/src/procedures
  (audit, config, me, settings), settings-module/store.ts, shell/answer.ts, shell/registry.ts, packages/server-admin/src (audit.ts,
  lifecycle/export.ts, procedures/personal-switch.ts, restore/engine.ts `reportTotals`), both contracts' changes, apps/client/src/api.ts,
  packages/runtime/src/data/cache.ts lines 600 to 834, `git show --remerge-diff 035d69ad3 -- apps packages tools` whole (17 files).
- Ran, green: `pnpm test packages/server/test/export packages/server/test/jobs/accounts.test.ts packages/server/test/personal`
  (15 files, 194 tests, exit 0); `pnpm test packages/server-admin/test/export-delete packages/server-admin/test/logs
  packages/server-admin/test/restore` (33 files, 288 tests, exit 0); `pnpm test packages/db/test` (193 files, 4644 tests, exit 0); `pnpm test packages/config/test
  packages/api-contract/test packages/records/test/owner` (2305 tests, exit 0). `pnpm test packages/server/test/billing
  packages/server/test/isolation/client-functions.test.ts` (30 files, 675 tests, exit 0). So every test of the brief's "Run first"
  is green on the tree as merged (before the repairs). Before that list:
  config, api-contract, records owner, billing, client-functions (script in the scratchpad, log first.log; not kept).
- `node autobuild/steps/tup5-checks.mjs reviewed --control TUP5S01 ... TUP5S10a`: passes, no review was dropped, so no line
  `Reviewed here:` is owed.
- `node autobuild/steps/tup5-checks.mjs merges TUP5S09 b60069848`: 4 merges, 17 files settled by hand, all read (see above).

## Findings so far (state: only read, unless said)

1. **The archive of a workspace holds the rows the admin's log hides.** packages/server-admin/src/lifecycle/export.ts,
   `ROWS_KEPT_OUT` (line 234): the audit rows `personal.changed`, the rows another part writes about a `personal.*` procedure and the
   events `personal.*` are written to `tenant/audit_log*/…` and `tenant/outbox*/…`. The file goes to the customer since the sixth merge.
   This is choice 2 of the brief. Decision I was about to take: leave them out by the same map, the audit tables by
   `hiddenFromTenant('t')` (then it must be exported by packages/db/src/index.ts), the outbox by `topic like 'personal.%'`, with a
   case (an archive of a tenant with a row of `personal_users`, a row `personal.changed` and an event `personal.swept` holds none of
   the three, nor the word `has_layout`). `EXPORT_RULE` can stay 1: no archive of `main` ever held such a row.
   State: **proven and repaired.** `pnpm test packages/server-admin/test/export-delete/personal-layer.test.ts`: 1 passed. Planted
   (the two `or ${ABOUT_PERSONAL…}` taken out of `ROWS_KEPT_OUT`): red, "expected 'tenant/audit_log/00001.jsonl…' not to contain
   <id of the row personal.changed>". Restored: green.
   **Choice 1 of the brief, planted:** `...UNEXPORTED_PERSONAL_TABLES` taken out of `tablesLeftOut`: personal-layer.test.ts,
   export-delete.test.ts and packages/server/test/export/export-secrets.test.ts stay green (3 files, 39 tests): the table stays out
   because `TENANT_COLUMNS` does not name it. Planted together with a line `personal_users: '…'` in `TENANT_COLUMNS`: the new case
   is red ("expected [ 'tenant/personal_users/00001.jsonl' ] to deeply equal []"). So two walls hold the table out and the new case
   is the one that holds the outcome; no case can show the first wall alone. Both files restored (`git status` checked). The events another part writes about a `personal.*`
   procedure are not covered: only the topic `personal.%` is left out of the outbox tables; whether TAS1's events name the procedure
   in their payload was not looked at.
2. **A restore's row, cut when read, is whole in two other places.** packages/server-admin/src/restore/swap.ts, lines 712 to 735:
   the detail (`tables`, `versions`, `outbox.byTopic`, `reopened`) is also the payload of the event `tenant.restore.applied`
   (`feed: feed.all`), and the raw row and the raw event both go into the archive (finding 1's file; export-columns.ts names
   `audit_log.detail` and `outbox.payload`). `withoutPersonalCounts` (packages/server/src/procedures/audit.ts) cuts only what
   `audit.list` and the log's export answer. Looked at: packages/server/src/feed/filter.ts reads no payload, and
   packages/server/src/webhooks/events.ts defines four events, none of a restore; so the archive is the one way out found. The row cannot be written without the versions: an undo reads them (`loggedVersions`). A repair would
   be the same cut as SQL in `REPLACED_VALUES` of export-columns.ts (detail and payload of that kind), with a case that compares it to
   `auditDetails`. State: only read.
3. **The check does not hold the files that may name a table to `ownRows`.** tools/checks/personal-tables.mjs, lines 525 to 533:
   `statements` is true only inside the two personal folders. A statement on a personal table in packages/db/src/personal.ts,
   tenant-tables.ts, schema/tenant.ts or copy/policies.ts passes, and the list "What it cannot see" (lines 17 to 30) does not say so.
   State: **proven and repaired.** Probe: a `select` on `personal_users` by tenant alone, added to a copy of personal.ts and to
   tenant-tables.ts, passed the check (exit 0). Repair: in a naming file a text that is more than a table's bare name is a statement
   and is held to `ownRows`/`ownColumns`; fixture `naming-statement`, case "a file that may name the tables holds no statement that
   goes by nobody". The case "the files that may name a table, by their full path" had a statement in three naming files and asserted
   a pass: its three files now hold the bare names (the stricter rule, not a looser test; to be said under `Deviations:`).
4. **The check takes the condition of another table.** Same file, `takesOwn` (line 394): `ownRows('personal_users', who)` in a
   statement that names `personal_page_shares` passes; there the column `user_id` would be the person a page is shown to.
   State: **proven and repaired.** Probe: exit 0 before. Repair: `takesOwn` answers `yes` only when the table asked for is one the
   template names (a table that is no plain text cannot be judged and passes: added to "What it cannot see"); fixture `other-table`,
   case "the condition and the columns are those of the table the statement names". The list "What it cannot see" also gained: the
   statements on every table of a list (export, restore, move, deletion), a Drizzle statement in the file that defines the tables.
5. **An old `gone_since` outlives a return.** packages/server/src/personal/sweep.ts, `sweepOne` (lines 144 to 163 of the file):
   the date is cleared only by a run that meets the user as a member, and `markPersonal` never clears it. Removed, marked, back and
   removed again before a run noted the return: the next run counts 30 days from the first date. To be judged with the new cases
   `attack leaver` (not written yet). State: only read.
6. **Between the second membership question and the last transaction of the forgetting** (sweep.ts `sweepOne`, forget.ts
   `forgetLast`) a person can be invited again: membership stands in the platform database, so no lock of the tenant covers it. What
   they write after the lock stays (forget.test.ts has the case); what they had is gone. A remainder, to be named in THREAT_MODEL.md.
7. **`ACCESS_CODE`** (personal-tables.mjs line 89) lacks `import-schedules/`, `datasources/`, `comments/`, `offline/`, `device/`,
   `portal/`, `knowledge/`, `shell/`, `voice/`. None imports personal code today. Not yet decided folder by folder.
8. `memberContext` (packages/server/src/personal/caller.ts line 92) tells a portal visitor by `'portalUser' in ctx` and an API key
   by `ctx.apiKey`. Not yet checked: whether `main` brought another kind of caller with `user` and `session` set (device, voice).

9. **Choice 4 of the brief (the job's account `records`), judged:** `sweepRun` (packages/server/src/personal/sweep.ts) reads the
   runtime, the membership and the access, and writes only through `ctx.commit`: the note `gone_since`, the batches of a forgetting,
   the stamp, and each part's `sweep`; its one event is `personal.swept`, which nobody listens to (sweep.test.ts asserts
   `subscribersOf('personal.swept')` empty). Nothing in it starts, sends or spends, so `records` fits the rule of
   packages/jobs/src/account.ts ("deletes personal data when its time has come"); the parts of TUP1 to TUP4 must keep to it.
   `tenantMember` reads the sign-in library's store and no stage, so a member of a `restricted` or `shut` account is never read as
   gone. No case showed it: written, `attack unpaid: %s, the real job goes on: a member is never read as gone, and what a leaver left
   goes when its time has come` (restricted, shut; the real job through `runJob`, sent as its schedule sends it). Planted
   (`account: 'records'` taken out of packages/server/src/jobs/personal-sweep.ts): both red; restored. Not covered by it: the
   schedule's own pass (`runSchedules`), because `jobs.schedules` is one row for every test file running at once. State: proven.

10. **Finding 2 is repaired since 21:13** (it was OPEN in the copies before): the archive cuts a restore's row and its event as the
   log does. packages/server-admin/src/lifecycle/export-columns.ts: `restoreCut(value, restore)` (SQL), used by `AUDIT_VALUES`
   (`detail`, around the replacement of the staff id) and by new `EVENT_VALUES` (`payload`) for `outbox` and `outbox_v2` in
   `REPLACED_VALUES`. Case: packages/server-admin/test/export-delete/personal-layer.test.ts "holds a restore's row and its event
   cut as the log shows the row, and any other row whole" (the nine pairs of audit-quiet.test.ts, a row staff wrote, another
   row whole, the manifest's `replaced`); 2 passed. Planted (`RESTORE_ROW` made `false`): the case red ("audit_log 0: expected …");
   restored. First try failed in the database ("operator is not unique: unknown - unknown": `->` binds looser than `-`); the
   members are in brackets now. **Not run after it:** packages/server/test/export (export-secrets.test.ts walks
   `REPLACED_VALUES`), packages/server-admin/test/export-delete whole, typecheck, lint. A new line of autobuild/FINDINGS.md
   (TUP5-F4, repaired) and of docs/DECISIONS.md say it.

11. **Finding 7 (`ACCESS_CODE`) is decided since 21:15:** all nine folders are in the list (`comments`, `datasources`, `device`,
   `import-schedules`, `knowledge`, `offline`, `portal`, `shell`, `voice` of packages/server/src): none imports personal code as
   it stands ("personal-tables ok: 7336 files"), each decides what a caller gets or copies record data, and none has a reason to
   read a member's own layer; a later import turns the check red and is decided then. Fixture that fails:
   tools/checks/fixtures/personal-tables/access-folder (portal/session.ts; a fixture holds one file, the test compares the file of
   every line). The two cases of tools/checks/test/personal-tables.test.ts that walk the list ("every listed place of access code
   fails on an import of personal code", "in the workspace a listed place that is gone fails") name the nine too: 30 passed.

12. **The staff's page and the second-factor page, attacked by planted faults (21:16 to 21:18; the tree equals the patch after):**
   apps/admin/src/routes/personal-switch/page.tsx, `if (!isMine()) throw` taken out before `set`: "personal switch page: another
   staff member of this browser neither sees nor sends the question of the first" red; the first `if (!isMine()) return` of
   `onSuccess` taken out: "… the answer to a save of the first does not stop what the second is reading" red;
   apps/admin/src/staff-session.ts `sessions += 1` taken out at a change: two cases red; apps/client/src/views/login-second-factor.tsx
   `forgetSession()` of `goOn` taken out: "the right code forgets the session before and goes on; nothing is kept" red (1 of 1232
   of apps/client/test). **One line no case holds:** the second `if (!isMine()) return` of `onSuccess` (after `await
   queryClient.cancelQueries`): taken out, all 25 cases stay green. What it guards: a change of the staff member in the microtasks
   of that one `await`; what would show then is the state of the stop (the same for every staff member with `jobs.manage`) and the
   notice of the first one's change. State: only read, low, not repaired (a case would have to order two microtasks of the query
   library); for the chain session. Known and not of this track: a tab that has not read `me` since another staff member signed
   in in another tab sends with the cookie of the second; the server's audit row names who the session is.

13. **Judged by reading alone (21:18 to 21:20), nothing to repair found:** (a) `memberContext` (packages/server/src/personal/caller.ts):
   the request context has three kinds of caller, a user with a session, an API key and a portal visitor; the last two are refused,
   a device and a voice caller are the member's own session, and `delegation.ts` is about handing out roles, nobody acts as
   another member but staff in a support session. (b) `kpiEnv()` of tools/kpi/personal/shared.mjs sets `NODE_ENV: 'test'`: two
   places of the server read it, `localRun()` (packages/server/src/domain.ts: a request without an address is not counted, for a
   `.test` domain) and `inSoftwareTest()` (experiments/kinds.ts); no limit of the layer reads it, and `TENANT_TX_LIMIT_MS` and
   `LIMITS_ENFORCE` are taken out of the environment so the defaults hold. (c) `voice_recordings` is `main`'s table of one
   person's recordings with its own 30 days and its own sweep; the sweep, `forgetPersonal` and the quiet list of this track are
   not expected to know it (it is not in `OWNER_COLUMN`), and the archive keeps its rows out by `main`'s `ABOUT_RECORDING`.
   (d) 141 tenant tables in packages/db/src/tenant-tables.ts: 61 `restore`, 70 `keep`, 5 `transient`, 3 `guard`, 2 `counter`;
   `personal_users` is `restore`. (e) `TENANT_BUSY`: packages/server/src/middleware/busy.ts answers it for every procedure whose
   write waited on the swap's locks (`isWriteHeldUp`), so a personal procedure gives it as any other; in the sweep such a
   write fails that one user (`noteFailure`), the others go on, and a run that stamped nobody throws and comes again. (f) the
   restore's points: (a) nowhere TUP2 reads says that the values a member kept of a record a restore deletes again wait for the
   sweep (no brief of TUP2 is on this branch; docs/design is not a step's to edit): for the chain session; (b) nobody listens to
   `personal.swept` (sweep.test.ts asserts `subscribersOf` empty; webhooks/events.ts and feed/ do not name it); (c) T12I's hook:
   for the chain session. docs/THREAT_MODEL.md has its section since 21:20 (rows PL-1 to PL-5 and "What remains").

14. **On the tree as this patch has it (21:21 to 21:23):** `node tools/verify.mjs --only typecheck` ok in 34 s, `--only lint` ok in
   17 s, `--only check` ok in 95 s. Still to run: the "Done when" commands once more, then the full verify alone, then the report.

15. **All "Done when" commands pass on the tree of this patch (21:23 to 21:25):** `cases …` ("9 cases … passed; attack 14=1, attack
   16=2, attack two companies=1, attack leaver=2"); the step's test command (25 files, 300 tests); `reviewed --control …` ("12
   step(s) reviewed"); `surface` ("224 path(s) … none it must not touch"); the screens' command (13 files, 207 tests). **The full
   verify is started at 21:26 and takes about 83 minutes** (`.tmp/TUP5S09-verify.log`); the report autobuild/reports/TUP5S09.md is
   written after it. If this run is cut before: nothing of the source needs to change, start the verify again and write the report
   from this file.

## Drafts of report lines (found by `grep -rlE` over apps, packages, tools without tests; 21:07)

Callers: `auditListQuery`: packages/db/src/logs.ts `readAuditPage` alone (packages/server-admin/src/procedures/audit.ts only exports it on); `readAuditPage`: packages/server/src/procedures/audit.ts `auditItems` with `reader: 'tenant'`, packages/server-admin/src/procedures/audit.ts `auditList` with `reader: 'staff'`, no third; `auditItems`: `audit.list` and packages/server/src/routes/audit-export.ts; `buildMe`: `me.get` (procedures/me.ts) and `device.open` (procedures/device.ts); `shellOf`: `buildMe` alone; `registerShellEntries`: thirteen handler files of packages/server/src/procedures (settings, voice, builder, domains, schedule, members, connections, org, import-schedules, design, money, device, email), none with `needs` but the entry `personal`; `setTenantValue`: procedures/settings.ts and tools/kpi/personal/api-child.ts; `resetTenantValue`: procedures/settings.ts and packages/server-admin/src/restore/versions.ts (a restore that sets a setting of the module `personal` back writes the feed subject too: wanted); the handler of `config.resolved`: `loadPersonal`, called by it alone; `registerServerJobs`: apps/worker/src/main.ts, packages/server/src/cron.ts, routes/cron.ts, and the tools tools/kpi/{k1.mjs, experiments-child.ts, limits-child.ts, payments-worker.ts, billing-worker.ts, job-names.ts}, tools/rehearse/worker.ts; `reportTotals`: restore/engine.ts (the tenant's row with `forTenant`, the staff row without) and tools/tenant-restore/cli.ts (staff); `hiddenFromTenant`: logs.ts `auditListQuery`, tools/kpi/personal/quiet.mjs, and since this step packages/server-admin/src/lifecycle/export.ts; `forgetPersonal`, `forgetPersonalIn`: exported by packages/server/src/index.ts, no caller yet (T12I's hook is not built)
Exports: all there under their names (read in the code, shapes not yet compared line by line with the briefs): `PersonalUser`, `personalUser`, `ownRows`, `ownColumns`, `markPersonal`, `PersonalPart`, `PersonalTable`, `OwnParams` (packages/db/src/index.ts); `tenant.personal_users` (4700); the four keys `personal.*` (packages/config/src/features.ts); `PERSONAL_LIMITS`, `PersonalOwn`, `appIds` (packages/config/src/index.ts); the module `personal` and its keys (packages/server/src/personal/settings.ts); `personalSwitch` (switch.ts), `usePersonalSwitch` (packages/server/src/testing.ts); `personalCaller` (makers.ts), packages/server/test/personal/rows/; `PERSONAL_PARTS`, `loadOwn`, `loadPersonal`, `personalSchema` and `PersonalAnswer` (packages/api-contract/src/index.ts); `hiddenFromTenant` and `reader` (`AuditReader`); `forgetPersonal`, `forgetPersonalIn` (packages/server/src/index.ts); tools/kpi/personal.mjs. `hiddenFromTenant` is exported by the package's index since this step, because the archive needs it (finding 1); T12H and TAS1 can take it from there.

## Not looked at yet

- Read since: apps/client/src/own-api.ts, views/settings/personal-access.ts, personal.tsx lines 1 to 330 (the page offers all
  members alike and reads nothing of a colleague's layer; its save goes through `work.api`, its two readings after a save through
  `work.cache`; "Try again" and the loader read through the plain `api`, whose late answer is emptied when `me` names another: not
  attacked yet). Not read: personal.tsx from line 330, the change of views/shell.tsx (`useConfigFollows`),
  apps/admin/src/routes/personal-switch/, apps/admin/src/staff-session.ts.
- Every planted fault of the brief (none planted yet): the lines `Existing case:` for 11, 17, the race, the outage; `ownerOf`,
  `followOwner`, the `versions` cut, `reopened`, `tablesLeftOut`, the three faults of the company's page, `shellOf` by `ctx.features`.
- "No access by the layer": the case is written (see the head); the search: packages/permissions/src, packages/records/src/store and
  packages/server/src/context.ts do not hold the word `personal`; packages/config/src/resolve.ts holds it for another thing (a
  role's rule with a role variable, `personalActions`), not for the layer. `Callers:` and `Exports:`: drafts above.
- The restore: `forgetPersonalIn(tx, who)` in a hook's `run`, `TENANT_BUSY` for personal writes and the sweep, the job's account
  `records` against `sweepRun`, `kpiEnv()` with `NODE_ENV: 'test'`.
- Two people in one browser: the second-factor page (`goOn` calls `forgetSession`, read only), `leaveAllTo`, two tabs, the staff page.
- docs/THREAT_MODEL.md rows, autobuild/FINDINGS.md lines, docs/DECISIONS.md lines, the grep of the reports for what was left open.
- The full `pnpm verify` (TUP5S10a's took 4,954 s): not started.
