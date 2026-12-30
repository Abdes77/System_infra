STATUS: DONE

# Merge of main 4117a9995 into track TADS (from fc31529f2, base fccd63fb6)

The merge is open and staged. `autobuild/state.json` was not touched and is not staged. The full `pnpm verify` was not run (the
session runs it on the commit).

## Look here first

1. `packages/jobs/src/schedules.ts`: the one place joined by hand in the logic. Main reads the tenants before it claims a schedule and passes an
   account that is not open by; ours asks `due` who has work. Now: the walk runs before the claim, and only when a schedule without `due` is due;
   `due` is asked after the claim, because it may take a mark away. Both read the tenant through `scheduledTenant`, so main's account rule
   holds for both. Cases for it: `packages/jobs/test/schedules-due.test.ts`.
2. `packages/server-admin/src/lifecycle/export-columns.ts`: what a workspace gets of its advertising tables (decisions below).
3. `packages/server-admin/src/lifecycle/delete.ts`: our four deletes stand under main's `lockTenant`, before the shelf and the tenant's row.

## Conflicts (31 files)

"Both" means: both sides whole, main's first. A script compared every joined file with both parents: beside the lines named here nothing is
missing and nothing is new. The same comparison of the 23 files git joined by itself found no loss.

| File | Joined |
| --- | --- |
| `.dependency-cruiser.cjs` | both: the rows of `ads` and `ads-wire-linkedin` |
| `.env.example` | both |
| `autobuild/FABLE_OWED.md`, `autobuild/FINDINGS.md` | both |
| `autobuild/kpi.json` | main's; K1 measured anew |
| `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/RUNBOOK.md`, `docs/THREAT_MODEL.md` | both |
| `docs/HOWTO.md` | both; our point about `due` in "Add a schedule" is number 6 now, main took 5 |
| `package.json`, `packages/server/package.json` | both |
| `pnpm-lock.yaml` | main's, then `pnpm install`: only our `@erp/ads` of `packages/server` is new |
| `packages/db/src/contract.ts`, `packages/db/src/platform-api.ts` | both: functions, types, error codes |
| `packages/db/src/schema/platform.ts`, `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts` | both |
| `packages/db/test/client-role.extras.json` | both: our 26 grants after main's |
| `packages/db/test/tenant-tables.test.ts` | both; counts added up: 86 keep in all, 65 restore, 81 keep, 2 counters, 9 transient, 7 guard |
| `packages/jobs/src/registry.ts` | both: `mayWait` of main, `due` and `dueLimit` of ours |
| `packages/jobs/src/schedules.ts` | by hand, see above |
| `packages/server-admin/src/lifecycle/delete.ts` | both, see above |
| `packages/server-admin/src/restore/outside.ts` | both |
| `packages/server-admin/test/export-delete/export-delete.test.ts` | both: all cases, imports united |
| `packages/server/src/connectors/uses.ts` | both |
| `packages/server/test/isolation-inputs/platform-api.ts` | both |
| `packages/server/test/isolation/client-functions.test.ts`, `platform-api.test.ts`, `world.ts` | both |
| `vitest.config.ts` | both: our two entries of `ALONE_FILES` |

## Changed beyond the conflicts, and why

- **Export classes** (`export-columns.ts`; every tenant table needs its line). Twelve tables are exported.
  - Left out: `ads_changes.error_message` (the platform's words, for staff), `ads_changes.noted`, `ads_changes.steps` (raw answers; may hold
    upload addresses that work by themselves), `ads_reads.cursor`, `ads_reads.report_id` (marks of a running read).
  - Replaced: `ads_accounts.parent_external_id` is empty for a managed account (our manager account); `ads_changes.approved_by` and
    `.decided_by_staff`, `ads_plan_versions.by` (source staff) and `ads_settings.stopped_by` (stopped by staff) say `staff` and not who;
    `ads_settings.stop_reason` is empty when staff stopped.
  - Not exported: the platform tables `ads_due`, `ads_exposure`, `ads_failures`, `ads_routes`.
  - Proof: new `packages/server-admin/test/lifecycle/export-ads.test.ts` (2 cases on a real archive). The names that look like a secret are
    decided in `packages/server/test/export/export-secrets.test.ts`, in the lists that test has for it: three harmless (`ads_objects.content_hash`,
    `ads_plan_versions.hash`, `ads_settings.stopped_by_staff`), five left out.
- **Restore versions: no entry.** `restore/versions.ts` is for tables of kind `restore`; all twelve of ours are `keep`, also `ads_settings`
  with its `version`. Main's check of the list passes.
- **Undo blocks** in 23 test files of ours that change process-wide things (`packages/jobs/test/schedules-due.test.ts`, 21 under
  `packages/server/test/advertising`, `tools/test/ads-platform-switch.test.ts`). None of our test files needs a process of its own any more for such a reason.
- `packages/jobs/test/schedules-due.test.ts`: its stand-in answers main's new page functions and the billing stage; two new cases (account not open;
  workspace deleted between the two reads).
- `packages/db/src/index.ts`: the order of two exports, for the linter.
- `tools/test/count-baseline.json`: main's, with the entries of the 639 test files run here put in their place: 3,360 files, 146,938 tests, 86 skipped
  (main: 3,318, 145,460, 86). 42 files are new, nothing is skipped more. Four test names of main are gone only because their text holds a count or list that
  grew (`tenant-tables.test.ts`, 2), or because ours had replaced them already (`base-tables.test.ts`, `wire-types.test.ts`).
- Generated anew, no difference: `tools/contract-frozen.json`, `openapi/v1.json`, the security line of the build report, the test language.
- Assistant rules: no advertising procedure is registered yet (forms only), so no row is due.
- `neutral-words` is not in main 4117a9995: no such check stands in `tools/checks/index.json`, only specs name it. Nothing to do now.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| the ten databases dropped, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`, the seed test | 0 | main lists 13 databases now (three for regions); setup made those too |
| `node autobuild/steps/phases.mjs`, last run after the last code change | 0 | typecheck 0, lint 0, check 0 (46 checks, 255 fixtures) |
| `packages/db`, `packages/jobs` | 0 | 245 files, 5,678 passed, 3 skipped (main's) |
| `packages/server/test/{advertising,connectors,export}`, `packages/ads`, `packages/api-contract`, `packages/api-contract-admin` | 0 | 133 files, 9,813 passed |
| `packages/server/test/isolation` | 0 | 88 files, 4,753 passed |
| `packages/server-admin/test/{export-delete,restore,lifecycle,fleet,advertising,upgrades}` | 0 | 74 files, 961 passed |
| `tools/test`, `tools/kpi`, `tools/db`, `tools/checks/test`, `packages/server/test/jobs` | 0 | 99 files, 2,458 passed |
| `tools/test/count.test.ts` with the new baseline | 0 | 18 passed |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks, 4,753 cases; 169 of 169 tables, 354 of 354 procedures, 79 of 79 jobs |
| `node tools/checks/frozen.mjs` | 0 | 54 files match; `--reviewed` is left to the session |
| `pnpm contract:record` | 0 | nothing to record |

At most two test runs at once. No test failed under that load, so none had to be run again alone. After the runs the parameter list of
`defineSchedule` was put on one line (no change of meaning); then `schedules-due` and the phases ran again, both exit 0.

## Red

Nothing is red, neither of ours nor of main. No entry in `autobuild/FINDINGS.md` was needed. On the way three things were red and are repaired: the
order of exports and two formats (lint), and `export-secrets.test.ts` until the decisions above stood in it.

## Briefs that no longer match main (not edited)

| Brief | What is different |
| --- | --- |
| contract section 8, and 14, 16, 19c, 19d, 20b, 22b, 23, 24a, 24b, 27, 31 | `account` **is in main** (`packages/jobs/src/account.ts`), so "as soon as the form is in this checkout" is now: write it at `defineJob`. Check `job-account` refuses a job without it, and `jobs-account.test.ts` (24b) has to be strict from the start. There is a fourth value, `settles` |
| contract section 8, 24b | "a closed tenant runs no job": a job that `settles` runs there until the deletion begins. The list of those is closed (`packages/server/test/jobs/accounts.test.ts`) and holds only the payment jobs. Whether an advertising job should be one (last days of a trial that ends unpaid) is a question for the correction; a schedule with `due` never names a closed workspace |
| 24b | `tenants.close` and `deleteTenant` are rebuilt: the closing is one transaction (`closeTenantUnless` in `lifecycle/delete.ts`) that asks for posted documents and open refunds. `advertising_running` and `advertisingSettled` belong at that place, "one call each" no longer says where |
| 23, and every step that defines a schedule | main lets a dedicated database sleep. A schedule with `due` and without `mayWait` wakes it like any other, as soon as its job would run for one tenant there (`wakingSchedules`); with the feature `core` that is every tenant, so a schedule every minute never lets it sleep. This costs money: decide it before 23 |
| 04b, and every step with a new table or column | each needs its line in `export-columns.ts` (04b: `ads_platform_fee_days`, `ads_assets.country`, the three new columns of `ads_accounts` and others it adds), and names that look like a secret their decision in `export-secrets.test.ts`. The files are not under "Owns" |
| 25c, and any step that registers a tenant procedure | one rule row per procedure in `packages/server/src/assistant/rules` (check `assistant-actions`); a reader of record events registers itself too |
| all with new test files | a file that changes process-wide things needs the undo block, and the count baseline its new entries (`docs/HOWTO.md`) |
| 10d, 11c and what sends to LinkedIn | main's door reads more strictly: an id of fewer than five digits is refused whoever vouched for it, lists only as the wire writes them, one `PUT` (a campaign tied to a conversion rule) and a bare `DELETE` of a draft. Ids have no kind at the door: that the first is a campaign and the second a rule is for `owned` to say |
| contract section 5 | "the ten databases" are 13 |
| contract section 10 (TADH-F8) | still open in main: `refreshConnection` still answers `connector_off` without the features. The section stays right |
| 11b | right: `connectionUses` exists and counts `ads_accounts`; closed accounts are still counted, as the brief says |

Every other path the 54 open briefs name exists; those that do not are files a step makes itself (12b, 29a).

## What in main touches the 23 closed steps

- 05a, 05b (due rows and their schedule): the schedules now know accounts that are not open, regions and sleeping databases; joined as above.
- 03a, 03b, 04 (tables): only the export lines and the counts of the table lists.
- 02c, 02d (`packages/ads`: guard, capabilities, plan rules): main already has the same text, landed ahead. No difference.
- 25a, 25b (forms, feature keys): the forms are in main, landed ahead. No difference.
- 07b (re-export of the wire types): main did not change `transport/wire-types.ts`; the test of the re-export passes.
- 11a (accounts and routes): main reads LinkedIn addresses more strictly and searches for every spelling of our client secret. `accounts/{managed,routes,life,rows}.test.ts` pass unchanged but for the undo block.
- 10a, 12a, 15a, 19b, 22a and the others: main changed none of their files but the shared lists.

## Rule 14

Not applied: nothing generic was written. No dependency was added beyond what both sides had.
