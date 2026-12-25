SOUND WITH REPAIRS

# Independent review: TS6B with main 1a94b9df1, and the joins before it

Read at 235ba26a5 by a reviewer who did not see the work. Scope: 9a00ea71c, 2fdcad9f7, 2c8cc7866, 66198f45d, 67e6e680d and the eight commits after it. **By reading only**: no test, typecheck, database or server was run (the worktree has no `node_modules`).

- No path found by which one tenant's rows, a credential or a role's power reaches where it must not because of these commits.
- No rule of either side was lost in a conflict. One rule of TS6BS14 no longer covers what main's TS6C added (M1).
- Six findings, all **low**. None holds back the merge. M4 and M5 belong to what must be done before North America opens.

## Findings

### M1 (low, certain): a new `dispatch` credential does not end the passed gate

`packages/db/src/registry-write.ts:626`; the readers are `packages/db/src/registry.ts:347` and `packages/db/src/queue.ts:844-880`.

`setCredential` ends the row of `platform.database_checks` only for `migrator`, `client` and `admin`. When TS6BS14 was built (bbb79621e) no process read a stored `dispatch` credential: its `registry.ts` does not know `dispatch_endpoint`. Main's TS6C brought that reader (3023). The join put both together and left the list of roles as it was.

Failing sequence:
1. Database X is `active` and passed the gate. Staff set it to `disabled`.
2. The operator runs `pnpm db:databases set-credential --id X --role dispatch` with the URL of database Y by mistake. `replaceCredential` looks at a credential only while the database is in use (`inUse`), so it is stored without a login. The row of `database_checks` stays.
3. Staff set X to `active` in the staff app. 3012 and 3014 find the row and allow it. Only the owner's command would have run `requireSafeRoles`.
4. The worker opens X's queue on Y. X's own jobs never run, and `worker_down` does not say so, because the heartbeats asked for under X are read from Y.

A job still opens its tenant's data as the client role through `getTenantDb`, so no tenant rows cross. The URL must also name `erp_dispatch`, so no stronger role is reached.

Repair: end the row for `dispatch` too (`backup` can stay out, no server process reads it), and correct the comments at `setCredential` and in the DECISIONS line "TS6BS14: the mark that a database passed the gate". The comment in 3011 stays, since a migration that has run is not changed.

Test: in `packages/db/test/hosts/registry-write.slow.test.ts`, a checked database is set to `disabled` and gets another `dispatch` credential. The row is gone, and `active` as `erp_admin` answers `DATABASE_NOT_CHECKED`.

### M2 (low, certain; main's design, kept by the join): the remembered list of a drain pass has no age

`packages/jobs/src/drain.ts:236-270`.

When the list cannot be read, `databasesToServe` answers with the last list of this process, however old. The long-running worker is stricter: after a failed look it opens only `main` and what it had just woken (`mayOpen`, `packages/jobs/src/worker.ts`, "may have been retired since the last list that answered").

Failing sequence:
1. A warm process reads a list that holds X, which has a `DISPATCH_TENANT_DATABASE_URL_X`.
2. X is emptied and retired.
3. Hours later `databases_list` fails for that process.
4. The pass opens X's queue and claims what is left there.

The harm is small: a database with a tenant row cannot be retired (3012), and an opened registry credential lives five minutes, so this needs an environment URL. The key per region and role (c6816b8d0) is right. A restored copy never enters a list (`queueMayRunOn`).

Repair: keep the time of the list, and after a limit (for example 15 minutes) serve `main` alone where `servesMainUnlisted` allows it.

Test: in `packages/jobs/test/registry-databases.test.ts`, read a list with two databases, move the clock past the limit, refuse the list. Only `main` is served.

### M3 (low, certain): one changed test asserts less than main's

`packages/db/test/registry/touch.test.ts:332-356`, "touch-failed: a list that cannot be read counts as a failed touch".

Main's case ran as `client`, the role of every request. It now runs as `admin`, because after `resetRegistryCaches` the client's region guard refuses first. So nothing shows any more that a client process that knows D1's region but whose 60-second list has expired still writes, with one `db.touch_failed`. The code does this today: the region is remembered without an expiry (`registry.ts:80-84`, `:283-285`). A later change could turn an unreadable list into failed saves unseen.

Repair and test: keep the `admin` case and add a `client` case that moves the registry clock past `REGISTRY_LIST_TTL_MS` (`setRegistryClock`) instead of dropping the caches. The write answers `written`, with one line of code 42501.

The other two cases moved to `admin` in that file keep their client half. In `packages/db/test/registry/dispatch.test.ts` one check became slightly weaker (sessions are counted by role, no longer by `application_name`). The reason holds: a credential URL may not carry that name.

### M4 (low, certain; only with a workspace outside the EU): a workspace that is never removed is not named anywhere

`packages/server-admin/src/lifecycle/auto.ts:103` and `packages/server-admin/src/lifecycle/alert-rules.ts:291`.

Failing sequence:
1. A workspace of `na` is closed, with the key `lifecycle.auto_delete` on for it.
2. Its day passes. `due` leaves it out, so there is no operation and no `other_region` in the staff app.
3. `deletion_untold` leaves it out too, and `skippedAloud` speaks only about a missing store or mail provider.

The data stays past its retention time and no alert, line or page says so. That it is not deleted is known and right (TS6B-F6, TS7B-F4, both in `OPENING_WAITS_FOR`). The silence is not written in either.

Repair: one log line per hour with the number of such workspaces while there are any. Or add the silence to TS6B-F6, so the repair of that finding ends it.

Test: `packages/server-admin/test/lifecycle/auto.test.ts`, a due workspace in `na` gives the line and no operation.

### M5 (low; the missing check is certain, its effect is by reading; not from these commits): the tenant restore has no region rule

`packages/server-admin/src/restore/engine.ts:801-802`, `packages/server-admin/src/restore/count.ts:534-585`, `packages/server-admin/src/procedures/tenant-restore.ts:104-140`.

Delete, export and automatic deletion refuse a tenant another region serves. Nothing under `restore/` and nothing in its procedures asks for the region. The count step asks the staff server's object store, the EU's, for each file.

Failing sequence: with North America open, staff preview a restore of a workspace in `na`. Its files are in the other region's bucket, so every file is reported as missing in the figures staff decide on. TS7B-F4 and TS6B-F6 name deletion, export and the archive, not the restore, so their repair could pass this by.

Repair: refuse `other_region` in `requestRun`, as in `procedures/export.ts:42`. Or name the restore in TS7B-F4. It must be done before a region opens.

Test: `packages/server-admin/test/restore`, a preview of a tenant in `na` is refused and writes no run.

### M6 (low, certain; text): the runbook denies a warning that exists

`docs/RUNBOOK.md:3470`, "Closing again": "`pnpm db:databases set` does not warn yet". It does since TS6BS13b (`tools/db/databases.mjs:433-438`, `openRegionsWithoutDatabase`).

Repair: say that the command warns on standard error after the change, and that the region is still closed first. No test.

## Suspected or only worth knowing

- **Suspected, not reachable today.** `sendDeletionNotices` (`packages/server-admin/src/lifecycle/notice.ts:98-120`) has no region condition. If a tenant's region changed after its automatic deletion was queued, its owner would be told a day, and the deletion would then end `other_region`. I found no product code that changes a tenant's region. Whoever builds that must add `servedHereSql` here.
- **Same as main.** `worker_down` answers only `worker` for a database without a usable `dispatch` credential (`packages/server-admin/src/fleet/alert-rules.ts:266`), so an open `staff` alert of it ends. The critical `worker` alert names the same database.
- **By design, recorded.** A client process that starts while the list cannot be read runs no job of `main` until a list was read, and those jobs use up attempts meanwhile. The guard is the stricter side.
- **Same as main.** The count of sign-ins without an address is one for all regions, so one region's wrong proxy setting shows in the other's readiness answer.

## Checked and found right

**Deletion and regions**
- `servedHereSql` is the exact inverse of `servedElsewhere`, built from the code's region table with no input in it. It stands in `due` (candidates, untold count, insert, `skippedAloud`) and in `deletion_untold`.
- `mayDelete` asks the region before closing, conditions and restore. It is asked in the check phase before Stripe is touched, in every retention slice, and under the tenant's lock where removal begins (`beginRemoval`).
- **No half-removed tenant of another region.** A refusal comes before the mark, and nothing was removed by then. After the mark the removal runs to its end. Never removed silently: yes, see M4.
- Export refuses in the procedure and in its runner.

**Drain, queue and sweeps**
- `queueDatabases` filters by serving region before a sealed credential is asked for. The restored copy is out at three places: `queueMayRunOn`, 3023, and the fixed kind.
- `archive-drop.ts` has both rules: the registry's databases, and main's paused deletion.
- Main's new code in 1a94b9df1 brings no new loop over tenants or databases into client or staff code.
- `node tools/checks/region-sweeps.mjs`: ok, 866 files.

**Migrations 3010 to 3014 with 3020 to 3023** (also 3000, 3002, 3113 to 3115)
- Every function has a fixed `search_path` with `pg_temp` last and schema-qualified types.
- The triggers on `platform.databases` run by name: id, region, service guard, state guard. No order of them opens a way into service.
- The column grants of 3013 cover what `databases.update`, the size tick and the touch write, and leave out kind, host and `provider_ref`. `erp_admin` cannot write `database_checks`.
- 3014 closes `retired`, `disabled`, `active` as `erp_admin`.
- Main 1a94b9df1 brings no migration.

**The joins**
- `git show --remerge-diff` was read for the three merges, and every line either parent added or removed in a file both changed was looked up in the result. Only deliberate replacements are missing.
- 66198f45d differs from git's own merge in `docs/DECISIONS.md` only and keeps both sides.
- 2fdcad9f7 keeps TS6C's way of asking. `jobs_failing` ends no alert while a served database could not be asked, and a database that does not answer keeps its open `staff` alert.
- 9a00ea71c repairs F1 and F2 of the earlier review.

**Tests and contracts**
- Apart from M3, no changed test was found to assert less than its parents'. The two parts moved between files (`openQueue` without a variable, the cold start) kept their assertions or gained some.
- `node tools/checks/frozen.mjs`, also with `--reviewed`: ok, 54 files. I computed the 54 hashes again and they match.
- Against main only `docs/contracts/tenancy.md` differs, and its hash has its line in DECISIONS (13280). No file under `test/contract` changed.

**Opening a region**
- `OPENING_WAITS_FOR` is `TS7B-F2`, `TS7B-F4`, `TS6B-F6`, `TS6B-F7`. A hosted opening is still refused.
- Taking `TS6C` out is right only with its two conditions, the copy job with `BACKUP_DATABASES=registry` and `DISPATCH_TENANT_DATABASE_URL_<ID>`. The runbook states both before the steps, and also that the command checks neither.

## Where F29 stands

**Open as stated, not widened by these commits.** `packages/db/src/create.ts` still stores a `dispatch` credential for every server, because the role stands in `DATABASE_ROLES`. `set-credential --role dispatch` is not refused for a hosted server. 3023 lets `erp_client` read the sealed value for every database but a restored copy, whatever its region, and every client process holds `DATABASE_SECRET_KEYS`. So a client process could open the credential that sees the job pointers of every tenant in that database.

Only the operator's rule stands in between: nobody runs `pnpm db:create` or stores a `dispatch` credential for a hosted database before TS6BS14b and TS6BS14d. No code enforces it. TS6BS14b is to refuse it, and TS6BS14d gives the queue its own key ring. M1 is separate and stays after both unless it is repaired.

## Not looked at

- No test was run. The figures in the report (`pnpm verify` exit 0, K1 0 leaks in 4035 cases) are its claims.
- Browser suites, and main's changes to the builder, the runtime, the blocks and the script sandbox, beyond the check for lost lines.
- The meaning of the locale files, most of `docs/`, and `tools/checks/ci-workflow/*`: line check only.
- What a hosted provider does. No hosted database was asked.

## Answers

Written by the author of the merges on 25 December 2026, on the local branch `ts6b-merge-repairs` from 235ba26a5. **No test ran**: Postgres belonged to TS6BS14a. Typecheck of the changed packages, biome and the static checks ran (but `deploy-build` and `selftest`).

- **M1: repaired** | `packages/db/src/registry-write.ts` (`setCredential`: every role but `backup` ends the mark), `docs/HOWTO.md` | `packages/db/test/hosts/registry-write.slow.test.ts`, "a dispatch credential stored after the gate" (2 cases). `set-credential --role dispatch` on an `active` database goes on working: `replaceCredential` logs in with it as before, the state stays, and only staff's right to open it again waits for `pnpm db:databases set`, as after a `client` credential. `create.ts` stores its credentials before the gate, and its last step writes the mark. The HOWTO stores `dispatch` after step 5, so it now says to run step 5 once more. The DECISIONS line (13282) is not corrected here, because TS6BS14a owns that file; the new line for the join is below.
- **M2: repaired** | `packages/jobs/src/drain.ts` (`LAST_LIST_MAX_AGE_MS`, 15 minutes) | `packages/jobs/test/registry-databases.test.ts`, "registry-drain: is served for 15 minutes while no new one can be read, then main alone".
- **M3: the case is added, but it expects something else than the review says** | no code changed | `packages/db/test/registry/touch.test.ts`, "touch-failed: a client that knows its database writes and touches while the expired list cannot be read". The review expects one `db.touch_failed` with 42501. By reading there is none: not only the region but also the kind of a database is kept past the 60 seconds (`kinds`, `packages/db/src/registry.ts:75`), and `send` asks for the list only when the kind is unknown (`packages/db/src/touch.ts`, `knownDatabaseKind(...) === undefined`). So the write succeeds, the touch is sent, no list is asked and nothing is logged. The case first shows that the list has expired and is refused.
- **M4: repaired** | `packages/server-admin/src/lifecycle/auto.ts` (`leftInOtherRegions`): `lifecycle: auto_deletion.other_region <n>` once per hourly run while there are any, a number and no id, also without a store or a mail provider. It counts workspaces with the key whose day has passed; not one staff hold, nor one with a deletion that is open, done or failed within 24 hours (`blocked`) | `packages/server-admin/test/lifecycle/auto.test.ts`, "says each hour how many workspaces of another region stay past their day, without an id (TS7B-F4)". TS6B-F6 says it.
- **M5: repaired** | `packages/server-admin/src/restore/engine.ts` (`requestedTenant` in `requestRun`, so the preview, the start and `pnpm tenant:restore`): `CONFLICT` `other_region` before anything is written. A run that already exists is not asked again | `packages/server-admin/test/restore/procedures.test.ts`, "refuses preview and start for a tenant another region serves, and writes no run (TS7B-F4)". TS7B-F4, RUNBOOK and ARCHITECTURE name the restore.
- **M6: repaired** | `docs/RUNBOOK.md`, "Closing again" | no test: text.

For the end of docs/DECISIONS.md, at the join: "TS6B merge of main 1a94b9df1 (review, M1): the mark that a database passed the gate (`platform.database_checks`, line "TS6BS14: the mark that a database passed the gate …") also ends with another `dispatch` credential, since track TS6C's workers log in with it. Only one of `backup` leaves it, because no server process reads that one. The comment in migration 3011 is older."
