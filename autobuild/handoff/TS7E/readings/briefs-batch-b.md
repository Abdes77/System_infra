# Batch B briefs (TS7ES02a, 02b, 02c, 03a) against 3120 as built and the code

Read only: no test, database, pnpm or server was run. "Read" = seen in the file named; "inferred" = follows from PostgreSQL's rules, not run.
Brief lines are of autobuild/handoff/TS7E/planfix/steps/. `P/` = packages/db/migrations/platform/.
Count: 3 MUST, 12 SHOULD. None needs a change of 3120.

## MUST

**1. 02b:23 · `hosts` does not say "active only".** (read)
- `resolve_host` answers only `d.status = 'active'` (P/0090:93); tenancy §3 (docs/contracts/tenancy.md:71): a pending hostname gives no row. The body names `hosts` alone, `region.hosts` has no status (design 3.5), so `region.resolve_host` cannot repair it: a custom domain that was asked for and never proven would open the workspace in the region. No test in 02b:44 has a pending domain.
- Change 02b:23: "`hosts` (the hostnames of `tenant_domains` with `status = 'active'`, as `resolve_host`)". Test 02b:44: "a pending domain is in no body, and leaves it when it goes back to pending".

**2. 03a:38 (rule 7), 03a:37 (rule 6) · `removed` for a tenant the region has no row of is not specified, so a deleted tenant can come up afterwards.** (rules read, sequence inferred)
- Sequence: tenant made, its `tenant` body V1 hangs; the tenant is deleted; `removed` V2 arrives first. Rule 7 "keeps the row", but there is none. Then V1 arrives (inside the 5 minutes of the envelope): host, name and runtime stand in the region. Nobody corrects it: the round walks `platform.tenants` only, where the tenant is gone.
- Design 3.5 makes `database_id, region, status, name, runtime` `not null` (docs/design/part-31.md:933-938) and 03a:21 keeps that, so a marker row cannot be written as it stands. A builder who answers `unknown_tenant` instead makes TS7ES05 say `409` and the mark is retried for ever.
- Change 03a:38, add: "for a tenant without a row it leaves one all the same (`removed_at`, its version, a row in `directory` so that cleaning finds it) and answers `applied`, never `unknown_tenant`; the columns it cannot fill are nullable". Test 03a:58: "`removed` before the first `tenant` body, then the older body: no host, no tenant".

**3. 02b:23 · `presetName` breaks every new database when it is read in a `language sql` body.** (read; the failure is what TS7ES01 met)
- `tenant_overrides.setting_preset` and `platform_api.module_setting_preset_name` come with P/3791, which a new database runs after 3123. SQL bodies are checked at creation. Same trap: autobuild/reports/TS7ES01.md, Deviations, third point ("naming it broke every new database"); P/3120 comment above `region_mark_tenant_overrides_update`. It passes on an already migrated `erp_dev`, so `pnpm db:migrate` twice does not show it.
- Change 02b:23: "`presetName` (`tenant_overrides.setting_preset`, from 3791, later than this file in a new database: read it in a plpgsql body only)".

## SHOULD

**4. 02b:21 · the snapshot function must be volatile.** (inferred from PostgreSQL's documented rule for `stable`)
- "`version` … taken before the rows are read" holds only for a volatile function: a `stable` one reads with the snapshot of the calling statement, which is older than its `clock_timestamp()`. Two readers can then give the older rows the higher version, the newer body is `stale`, its mark is settled, and e.g. a removed member stands until the hourly round. The neighbours invite `stable` (`databases_list`, `database_endpoint` in P/3000; `billing_state` since P/0645:27).
- Change 02b:21: "plpgsql and `volatile`, never `stable`: each statement must see what was committed after the version was taken". Test: `provolatile = 'v'` in the catalog.

**5. 02b:28, 02a:26 · revocations are not bound to `p_region`.** (read)
- `platform.region_revocations` has a `region` but its key is `(tenant_id, session_id)`; 02a:31 keeps rows of the old region after a move. 02b:28 says only `{version, ids}`, 02a:26 "deletes exactly the rows of `p_ids`". Sent to the new region and settled, the old region's rows are gone; when the tenant comes back before the old delivery, the session lives on there: what 02a:31 wants to prevent.
- Change 02b:28: "`{version, ids}` of the rows with `region = p_region`"; 02a:26: "exactly the rows of `p_ids` with this tenant and `p_region`". Test 02a:52: "a `done` for the new region leaves the old region's row, also when its id is in `p_ids`".

**6. 02b:29 · "all of the region's databases" must mean served, not named.** (read)
- `ca` is served by `na` (P/3110:25-28) and has its own database `ca1` in the tests (packages/db/test/regions/two-regions.ts:37); 3120 marks `databases` for `serving_region(d.region)`. With `d.region = p_region` the entry of `ca1` never arrives and tenants of `ca` cannot be opened. No test names `ca`.
- Change: "of all databases whose serving region is `p_region`"; test 02b:44 with `ca1`.

**7. 02a:23, 25 · one crossing between the sweep and `claim_tenant` is left.** (inferred)
- Tenant T has a row `members` in back-off. The sweep folds marks of `(T, members)` and `(T, tenant)` and has written the first; a new mark `(T, tenant)` commits; `claim_tenant` folds that one (the others are skipped), holds `(T, tenant)` and then takes the waiting row `(T, members)`: it waits for the sweep, the sweep for it. `40P01`. The test 02a:49 (marks of three tenants there before both begin) passes all the same.
- Change 02a:23: "`region_pending_claim_tenant` first locks the rows its tenant has in `region_pending`, in the order of the fold, then folds". Test: the case above, the sweep held between two rows by a third connection's lock.

**8. 02c:20 · "One crossing is left" is not so.** (statements read, deadlock inferred)
- Sessions of one tenant or person are also changed many at a time without the tenant's lock and in no order: `signin_sessions_apply_policy` (P/0501:747-773), `signin_sessions_end_others`, `_end_weak`, `_end_in_tenant` (P/0501:637-682). A report comes every minute with up to 1,000 touches. PostgreSQL may end the person's call ("sign out everywhere", a policy), not the report.
- Change: name these, and "after the tenants' rows are locked the report runs with a `lock_timeout` of 500 ms (under PostgreSQL's 1 s before it looks for a deadlock) and puts the old value back: so the report gives way, answers an error, and is sent again". Test: `end_others` against a report with the same two sessions, locked crosswise: the sign-out succeeds.

**9. 02c:20 · `erp.region_quiet` stays on after the function.** (read)
- 3120 reads the setting for the whole transaction. Set with `set_config(…, true)` and not put back, everything after `region_report` in the same transaction marks nothing, an ended session included. A `set erp.region_quiet` in the function's head is no way out: client-functions.test.ts:501-508 (CF-1) wants the `search_path` as the only setting.
- Change: "sets `erp.region_quiet` and puts the old value back at every exit". Test: in one transaction a report, then `delete from auth.session`: one row in `region_revocations`.

**10. 02c:20, 21 · `p_region` of the control plane is not refused.** (read)
- `serving_region('eu')` is `eu` (P/3110:26), so "tenants served by `p_region`" are all EU tenants when it says `eu`: a mistake in `REGION_PUBLIC_KEYS` or in the route would let a report extend, end and bill there. 02b:21 refuses this for the snapshot, 02c does not, and no case in 02c:41-42 asks as `eu`.
- Change: "a null `p_region`, or the control plane's, raises `REGION_CLOSED` before anything is written"; one case.

**11. 02c:22 · a negative `value` passes "the same checks as `usage_add`".** (read)
- `usage_add` allows any whole number up to ±9007199254740991 (P/0090:393). A region's report of -5 lowers the day below what the platform counted, or makes it negative. The test (02c:39) only has a smaller positive total.
- Change: "and `value` is not below 0 (`INVALID_BATCH`)"; one case for `set` true and false.

**12. 02c:40 · "stopped after each statement of either" cannot be done as written.** (read)
- `region_report` is one SQL call, and `deleteTenant` opens its own transaction with only `beforeCommit`, at its end, as a seam (packages/server-admin/src/lifecycle/delete.ts:225-236, 295). A builder will test a hand-written copy of the statements, which stays green when the function loses its lock.
- Change: "the real function and the real `deleteTenant`; each is stopped by row locks a third connection holds, or by a trigger with an advisory lock that the test adds in its own database".

**13. 03a:41 with 03a:22 · nothing says that a finished setup stays finished.** (read)
- The body carries `setup` until the platform has `done_at` (02b:23). When the region's answer is lost, the next `tenant` body, with a higher version, brings `setup` again; if `apply` overwrites it as not done, `resolve_host` (03a:40) stops giving out a workspace in use. 06b:26 relies on "unless the copy says it is done".
- Change, in rule 1 or as rule 9: "`setup_done_at`, once set, is cleared by no body; a body without `setup` counts as done". Test: `setup_done`, then a newer body with `setup`: `resolve_host` still answers.

**14. 02b:13, 44 · the test that finds a missing trigger does not know the new function.** (read)
- 3120's head promises that triggers.test.ts follows "the functions a region's copy is made from"; its list has four (`READ_FOR_A_REGION`, triggers.test.ts:12-17). From 02b on `region_snapshot` is that function. A column it reads later, from a table outside the four and the five of 02a:53, leaves no mark and no red test.
- Change: Owns of 02b gets `packages/db/test/regions/triggers.test.ts`; Done when: "`platform_api.region_snapshot` stands in `READ_FOR_A_REGION`; `usage_daily`, `region_setups`, `region_usage_seen` and `region_revocations` in `NO_TRIGGER` with their reasons".

**15. 02a:22, 55 and 02c:20, 43 · the contract says that staff may execute every function.** (read)
- tenancy §1.7 (tenancy.md:42) "`EXECUTE` on every `platform_api` function" and §3 (line 65) "executable by `erp_client` and `erp_admin` only". Both briefs take functions from `erp_admin`, and allow only new rows in §3. 4101 did the same without a word there, so no test fails, but the frozen text becomes wrong.
- Change 02a:55, 02c:43: "the row of a function that `erp_admin` does not get says 'executable by `erp_client` only', an exception to §1.7; the `- CONTRACT` line names both".

Pointer only: 02c:8 names `funnel_track` (0090). Its present body is P/0643:201; 0090's is replaced.

## Settled findings: checked in the corrected text

| Earlier finding | Where it stands now |
| --- | --- |
| briefs-migrations 2, 3 | 02a:36, 49; 02b:29, 44 |
| briefs-migrations 6, 7 | 03a:43, 02c:23; 02b:21, 44 and 03a:38 |
| briefs-migrations 8, 9, 10 | 02a:23, 29, 49 (all but point 7 above); 03a:14; 02a:23, 26, 54 |
| briefs-sessions 1 | 02c:21, 41 |
| briefs-sessions 2, 4, 5 (the part of 03a) | 03a:42; 03a:36, 43, 59; 03a:33, 36, 58 |
| s01-reading SHOULD 1, 2, 3 | 02a:26, 31, 32, 52; 02a:53; 02a:33, 52 |
| s01-reading, fold and locks | 02a:23, 50; 02c:20, 40 |

briefs-migrations 1 concerns 3120 and is built there (`when` on every update trigger). Points 4 and 5 there concern 03b and 07c, not these four.

## Compared and sound (by reading)

- Names: the six tables, their columns, types and keys as 02a to 02c use them; `region_mark`, `region_of_tenant` and the trigger functions in `platform_api`; 02a:31 names `platform_api.region_mark_tenants()` rightly; 02a:34 fits CF-1 and the count of ten in marks.test.ts.
- `region_usage_seen` with a new last column and a new key: the positional inserts of marks.test.ts go on working, and tools/checks/migrations.mjs bans neither statement.
- All columns of the sessions body exist (P/0004, 0100, 0500). `usage_now`, `billing_state`, `signin_session_touch`, `database_endpoint` are as cited. The envelope carries `tenantId`, so `apply` needs none in the body.
- Sealed credentials: `session_user` in 02b:29 is the rule `database_endpoint` uses, `set role` does not get round it, and staff keep `NOT_ALLOWED`.
- Marks and sign-in: a mark is an insert, the claim skips locked marks, and a quiet report writes no mark. No lock was found that a sign-in could wait for in the claim.
- The paths of Owns and the gates that I looked up (all of the test folders) exist, or are made by a step of this batch; the gates in plan.json agree with the briefs; `--target regions` exists. The installed autobuild/steps is still the old plan without TS7ESVB: HANDOVER.md, "First, in the new session", step 4 installs this one.
- TS7ESVB: nothing found against it.
