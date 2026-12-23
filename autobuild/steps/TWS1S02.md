# TWS1S02 · Tenant tables and the triggers of the yes

## Outcome

The tenant database holds websites, versions, approvals, previews, outcomes, pictures and flags, and **refuses by itself** to put a version online that has no yes for exactly its content. A mistake in the server, or somebody who holds the app's database role, cannot get round it; what was agreed cannot be changed or deleted afterwards.

## Read

- autobuild/SPEC.md, Q45.102, Q45.103 and "Rules that hold for every step"
- docs/HOWTO.md: "Add a migration", "Add a tenant table"; docs/contracts/tenancy.md 1.5, 1.6, 2.1 to 2.5
- packages/db/migrations/tenant/0255_records_guard_qualified_types.sql (**the** pattern of a guard: `security invoker`, path, qualified types; 0250 is its older form and breaks today's rules), packages/db/test/security/definer-rules.ts lines 1 to 12, 0090_functions_search_path_pg_temp.sql (`purge_tenant`), 3700_*.sql (the look of a table)
- packages/db/src/tenant-tables.ts, packages/db/test/tenant-tables.test.ts, packages/db/test/tenant-rows.ts, packages/db/test/knowledge-tables.test.ts (test style)
- packages/db/test/contract/sql-isolation.test.ts lines 95 to 135 and packages/server/test/isolation/tables.test.ts lines 95 to 125: what they ask of every table

## Owns

- packages/db/migrations/tenant/4502_sites.sql, 4503_site_versions.sql, 4504_site_approvals.sql, 4505_site_previews.sql, 4506_site_outcomes.sql, 4507_site_images.sql, 4508_site_flags.sql (4509 stays free for a repair)
- packages/db/src/schema/tenant.ts, packages/db/src/tenant-tables.ts, packages/db/test/tenant-tables.test.ts (the counts), packages/db/test/tenant-rows.ts, packages/db/test/client-role.extras.json
- packages/db/test/sites-tables.test.ts, packages/db/test/sites-yes.test.ts (new); docs/DECISIONS.md (end)

## Do not change

apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

Every table: `tenant_id uuid not null` first in the primary key, `select tenant_fn.protect('tenant.<name>')`, an entry in `TENANT_TABLES`, a Drizzle definition, a row factory, a line in client-role.extras.json (`"SELECT, INSERT, UPDATE, DELETE on tenant.<name>"`). Lengths and value lists by check constraints. **Foreign keys**, none cascading: versions, approvals, flags, outcomes and images `(tenant_id, site_id)` to `sites`; approvals and flags `(tenant_id, version_id)` to `site_versions`. None for `based_on` and for `site_previews` (a deleted version may leave them), none from `sites` to `site_approvals` (a circle; the trigger checks that pointer).

| Table | Columns besides `tenant_id` | Restore |
| --- | --- | --- |
| 4502 `sites` | `id`, `name` (1 to 120), `status` (`new`, `live`, `paused`, `stopped`; default `new`), `live_approval_id`, `previous_approval_id`, `stopped_code`, `rev` int default 1, `created_at`, `updated_at`, `created_by`, `updated_by`. `live` needs a `live_approval_id`; `stopped_code` is set exactly while `stopped` | keep |
| 4503 `site_versions` | `id`, `site_id`, `number` (unique for the site), `origin` (`automation`, `person`, `test`), `doc` jsonb, `sha256` (64 hex), `based_on`, `created_at`, `created_by` | keep |
| 4504 `site_approvals` | `id`, `site_id`, `version_id`, `sha256`, `decision` (`yes`, `feedback`, `withdrawn`, `staff_cleared`), `purpose` (`go_live`, `test`), `feedback` (at most 4,000), `user_id`, `at`. A `yes` has purpose, sha256 and user; a `feedback` has its text; no other row has either | keep |
| 4505 `site_previews` | `token_hash` (64 hex, in the key), `version_id`, `expires_at`, `created_at`, `created_by` | transient |
| 4506 `site_outcomes` | `id`, `site_id`, `version_id`, `page_key`, `section_id`, `via` (`form`, `booking`, `shop`, `chat`), `source_id` (unique with `via`), `kind` (`lead`, `booking`, `sale`), `at`, `visitor_id`, `type_id`, `record_id`, `lead_type_id`, `lead_record_id`, `amount_minor` bigint, `currency`, `landing` (at most 2,000), `consent` (`granted`, `denied`, `unknown`), `state` (`counted`, `taken_back`; default `counted`), `customer_at`, `customer_minor`, `customer_currency`. An amount has its currency and the other way round; indexes for (site, at), record, lead record and visitor | keep |
| 4507 `site_images` | `id`, `site_id`, `sha256` (unique for the site), `width`, `height`, `sizes` jsonb (a list of `{ width, fileId, bytes }`), `source` (a short code, `^[a-z][a-z_]{0,39}$`), `source_url`, `created_at` | keep |
| 4508 `site_flags` | `id`, `site_id`, `version_id`, `codes` text[] (at least one), `source` (`saved`, `nightly`), `at` | keep |

## The triggers

Functions in `tenant_fn`, `plpgsql`, **`security invoker`** (else `current_user` would be the owner), `set search_path = pg_catalog, pg_temp`, every type written with its schema (`pg_catalog.uuid`, `pg_catalog.text`), no backslash; packages/db/test/security is red otherwise. Each lets `current_user = 'erp_migrator'` through before anything else, because `purge_tenant` runs as it and a closed account is deleted whole. **Every** refusal is raised `using errcode = '42501'` with one stable word as its message (`SITE_NO_YES`, `SITE_STOPPED`, `SITE_FLAGGED`, `SITE_ROW_FIXED`, `SITE_STAFF_ONLY`, `SITE_VERSION_LIVE`): a trigger before a row runs before row security is asked, and the two tests named under "Read" insert a row of tenant B and move a row to tenant B and accept 42501 alone. The frozen one is not changed. The server tells the refusals apart by the message, never by the code. A row or parent that is not visible is a refusal of the same kind (`SITE_NO_YES`), never a null that passes.

1. **`sites`, before insert and update.** A `live_approval_id` or `previous_approval_id` that is new (inserted or changed, not null), and the live one also whenever `status` becomes `live`, must name a row that is a `yes` with the same tenant and site, whose version belongs to this site, whose `sha256` equals the version's; no `withdrawn` row of that version is as late or later; the site is not `stopped`; and every row of `site_flags` of that version has a later `staff_cleared` of that version. A new `live_approval_id` has the purpose `go_live` or `test` (a challenger that won becomes the site). A `stopped` site changes its status or `stopped_code` only as `erp_admin`. `id` never changes. Deleting is refused.
2. **`site_versions`**: every update is refused; deletion is refused while an approval of the version exists.
3. **`site_approvals`**: update and deletion are refused. Before insert: lock the site's row `for update` first, so that a yes, a withdrawal and a change of the pointer stand in one order; the version belongs to the site; a `yes` carries the version's own `sha256` and is refused when `current_user` is `erp_admin` (staff never say yes); `staff_cleared` only as `erp_admin`; a `withdrawn` for the version that `live_approval_id` points to is refused with `SITE_VERSION_LIVE`, whatever the status. `at` is set under that lock, whatever was sent, to the greater of `clock_timestamp()` and the latest `at` of the site's approvals and flags plus one microsecond: neither a forged time nor a clock set back can turn the order round.
4. **`site_flags`**: update and deletion are refused; on insert the same lock, the same check of the version, the same `at`.
5. A row that is as late as another counts as later than it (`>=`): a tie refuses, never allows.
6. What follows when two come at once: *flag first*: the pointer is refused. *Pointer first*: the flag is taken and the site stays online (what then happens is TWS12's). *Withdrawal of a yes against the pointer to that same yes*: exactly one succeeds. A **new** yes after a withdrawal is a new decision and is allowed.
7. The row factories insert as the migrator, whom the triggers let through; make them all the same rows the app could write: a `new` site without pointers, an approval that is a `feedback`, each with its parents.

## Done when

- `pnpm test packages/db/test/sites-yes.test.ts` passes: as `erp_client` through `getTenantDb`'s role, by insert **and** by update of `sites`, each of these is refused: no approval; one of another site, of another tenant, of another version; a `feedback`; another `sha256`; one withdrawn; a flagged version, and one flagged again after it was cleared; a stopped site; a `staff_cleared` row; leaving `stopped`; a forged `at`, also after the migrator planted a row an hour ahead; the withdrawal of the live version; a changed or deleted version, approval, flag, site. Each refusal has code 42501 and its word. As `erp_admin` clearing and leaving `stopped` work and a `yes` is refused. Two at once, 50 rounds each, with the outcomes of item 6: the pointer against a withdrawal, a flag, a stop; the deletion of a version against a yes for it.
- `pnpm test packages/db/test/sites-tables.test.ts` passes: constraints, isolation of two tenants, and `tenant_fn.purge_tenant` on a tenant with a live site, approvals, flags and outcomes leaves no row of it and every row of its neighbour.
- `pnpm test packages/db/test/security packages/db/test/tenant-tables.test.ts packages/db/test/contract packages/db/test/tenant packages/db/test/restore packages/db/test/snapshot.test.ts` passes: the cases "with …, only rows of that tenant are reached" of sql-isolation.test.ts unchanged; in tenant-tables.test.ts only the counts changed (six more `keep`, one more `transient`).
- `pnpm test packages/server/test/isolation/tables.test.ts packages/server/test/isolation/client-role.test.ts packages/server/test/isolation/tenant-restore.test.ts packages/server-admin/test/restore packages/server-admin/test/export-delete` passes: the cases "tenant table <name>: with A's tenant set …" and "tenant table <name>: with no tenant set …" for all seven; these fill and empty every tenant table from the row factories.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass (`check:migrations` among them).
- docs/DECISIONS.md has the lines below; the report has `Verify: exit 0`.

## Lines for docs/DECISIONS.md

- `site_images` has `site_id`, which the design's table leaves out: a picture is looked up inside the host's site only (Q45.110).
- the trigger also asks for a valid yes when a paused site becomes `live` again, so that a version flagged during the pause does not come back.
- the live version cannot be withdrawn, in the database too: pause the site or go back first. Every refusal of these triggers is 42501 with a word, because row security is asked after them.
- `site_previews` is `transient` as the design says: after a restore old private links are gone.

## For the reviewer

You did not see the work and try to break it. Hold the app's role (`erp_client`) and try to show a version nobody agreed to: by insert, by update, by changing the row the pointer names, by `on conflict do update`, by two transactions, by a savepoint, by a time in the future. Ask of each trigger function what `current_user` is when it runs, and whether any definer function that `erp_client` may call would write these tables as `erp_migrator`. When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts 12 to 30 minutes, so in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S02.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S02.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S02.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite'. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S02: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Any server code: the store (S07) turns the error words into answers; the job that deletes old versions is in S07 too.
