# TADMS00 · The free half together: review

**Migration 4123 was changed too** (the builder changed 4121 and 4122). A database that holds the earlier file must have it undone and applied again. I did that only in lane 1's `erp_dev` and `erp_test`: the six functions, the table and the row in `meta.schema_migrations` dropped, then both `db:migrate` commands twice (1 file, then 0). No signature, table, right or lock changed.

| File | sha256 now | before |
| --- | --- | --- |
| `4123_ads_daily_look.sql` | `7999540dfa2ccae53f703599896db6cb8535e5b1a0e0317b0e405fdcd20812aa` | `bfa778c6ccba…` |
| `4121`, `4122`, `4126` | `b770d2119d9c…`, `2eb5415675ca…`, `2e725331edc6…` | not touched by this review |

| Function of 4123 | Exact change |
| --- | --- |
| `ads_need_sum` | a tenant with the stored billing state `closed` is left out only while `platform_api.billing_state` still computes `closed`, the rule of the view in 4126 |
| `ads_trades_put` | refuses a list over 262144 bytes itself (23514, "the list is longer than 256 KiB") before the table's check does |

Changed in the lane before the full run: `packages/db/migrations/platform/4123_ads_daily_look.sql`, `packages/server/src/advertising/managed/look-times.ts`, `packages/server/src/advertising/managed/deposit-loss.ts`, `packages/server/src/advertising/managed/details.ts`, `packages/db/test/ads-daily-look.test.ts`, `packages/server/test/advertising/managed/look-times.test.ts`, `packages/server/test/advertising/managed/deposit-loss.test.ts`, `packages/server/test/advertising/managed/details.test.ts`

Also edited: `docs/ARCHITECTURE.md` (the new section) and three places of `autobuild/reports/TADMS00.md` that my change of 4123 made false or incomplete. K1 wrote `autobuild/kpi.json`. No frozen contract file changed.

## Found and mended

1. **Medium: the documented order of locks left out several calls in one transaction.** `docs/ARCHITECTURE.md` said that every function keeps the order, and nothing about calling two of them together. `ads_slot_used`, `ads_slot_free`, `ads_slot_closed` and `ads_need_put` lock the slot alone, so a task written after one of them can deadlock with `deleteTenant`. Shown with the real deletion: `ads_need_put` and then `ads_task_put` in one transaction gave 40P01, in the deletion twice and in the caller once. The section now gives the rule: take first and at one platform only, then slots, then tasks in a fixed order; without a take, the tenant's row first; the functions of a whole platform alone. The briefs of TADMS13c and TADMS23b have it already, those of TADMS14 and TADMS15b do not. No code calls two of them in one transaction today.
2. **Low, money: `leftMinor` still read any text as an instant.** The step made `millis` strict, but `deposit-loss.ts` kept its own `Date.parse`. A reading without a zone was read in the machine's zone and could prove that an account is empty when it is not. It now uses the same form (`millisOrNaN` in `look-times.ts`); such a text proves nothing. Two cases added; with the strict form taken out of `look-times.ts` the tests fail.
3. **Low: "closed tenant" was stated differently in 4123 and 4126**, although the comment in 4123 said they were the same. From the moment staff bring a tenant back until `billing_advance` runs, its need was missing in the sum, so `center_empty` could come too late. The builder had seen this and left it to TADMS24; it is one expression, so I mended it. **I corrected one test of TADMS05b** ("the sum leaves out a tenant that only its billing calls closed"): its closed tenant had no trial that was over, which no code makes. It is a real one now, and a tenant that was brought back stands beside it. Red with the old file, green now.
4. **Low: `ads_trades_put` was the last function that let a table's check print a row** to `erp_client` (the caller's own list and the version, nothing of a tenant). Red with the old file, green now. The exception in `docs/ARCHITECTURE.md` is gone.
5. **Low: `saveDetails` passed `now` on unchecked**, unlike every other write of the folder. It goes through `instant` now and throws before anything is written. Test added.
6. **Low: the strict `millis` had no test of its own.** Added: no zone, a date alone, `+01:00`, month 13, empty.
7. **Low: sentences of `docs/ARCHITECTURE.md` that were not true.** `refused` can also go to `leaving`; a deleted tenant's slots without an account are deleted, not kept; `deleteTenant` also removes tasks and invoice lines; what counts as a closed tenant was not said.

## Checked

- **Leaks by value.** 67,697 random calls of all 19 functions of 4121, 4122, 4123 and 4126 as `erp_client` in a scratch database, with empty, too long, wrong, null, infinite and out-of-range values and the ids of two tenants with accounts. For each error I searched message, detail, hint, context, query, table and constraint for a printed row, the tenants' and slot's ids and planted secrets: none. Every refusal came from a function's own words. The values were drawn at random, not one planned case for each check. That an error is the same with and without an account is shown by the builder's cases and those of 05b and 05c.
- **What still tells something, as decided before:** `ads_slot_extra`, `ads_slot_used` and `ads_unknown_accounts` tell that an id is known, never whose it is; `TENANT_NOT_FOUND` tells that there is no such tenant.
- **Locks.** The functions mixed on 8 connections, several calls in one transaction in the allowed order, against two real `deleteTenant` loops, 60 s: 10,346 transactions, 1,283 deletions, 70 times `TENANT_NOT_FOUND`, no deadlock. The same run with the forbidden order gave the 3 deadlocks of point 1, so the probe can see one. Two earlier versions of it had no overlap with the deletion and proved nothing; I do not count them.
- **The merges.** `choose-rules.ts`, `tasks.ts`, `settings.ts`, `details.ts`, `request.ts`, `account-doubt.ts`, `deposit-match.ts`: read against their versions before. Same behaviour but for the strict instants and the members' names. The error of `instant` is now a `RangeError`, before a `TypeError`; nobody catches either. Every user of the moved names is below `managed/` or its tests.
- **Rules in two files.** Platforms, states, reasons, causes, answers and task codes: the builder's test compares them with the tables. Requests that are over: the same in `choose-rules.ts` and `beginAgain`. Slots by default: `rules.test.ts` compares them with 4121.
- **Planted faults: 17, 16 caught.** 9 in the rules, 3 in `deleteTenant`, 5 in the database's functions and view; 11 of them ran against `free-half.test.ts` alone, which caught 10. The one that survived took a second comparison of the tenant out of `ads_task_end`; the first one, by the unique index, says the same, so no answer changes.
- `free-half.test.ts` proves what the brief lists. A held trade that staff allow is not in it; `trade-check.test.ts` has it.
- 4126 is still the same as in lane 5; there was no review report of TADMS05c there.

## Left as it is

- `deleteTenant` writes `closed_at = now()` for a tenant that was closed earlier, so days that no look had read are lost. The brief of TADMS23b names it, with the mend and a test.
- An open `account_gone` that is for the tenant makes `ads_look_end` fail for its platform (review of TADMS05b, threat model).
- The git index still has an entry for my probe file `packages/server/test/advertising/managed/tmp-probe.test.ts`, shown as deleted. The file is gone. I did not touch the index; nothing of it is to be committed.

Not done: the full `pnpm verify` (the orchestrator's); no measurement of time differences; no test against the other tracks' branches.

Lines for docs/DECISIONS.md:
- TADMS00 (review): `ads_need_sum` (4123) leaves out a tenant closed by billing only while `billing_state` still computes `closed`, as the view `ads_slots_watched` (4126) does; `ads_trades_put` refuses a list over 256 KiB itself, so no function of 4121 to 4126 leaves a caller's value to a table's check.
- TADMS00 (review): several of the `ads_*` functions in one transaction: `ads_slot_take` first and for one platform, then the slot functions, then the tasks by code and subject; without a take the tenant's row is locked first; `ads_look_*` and `ads_watch_*` never together with another.
- TADMS00 (review): `leftMinor` and `saveDetails` take instants in the one form of `look-times.ts` (ISO 8601 in UTC with `Z`); in `leftMinor` any other text proves nothing, `saveDetails` throws.

Lines for autobuild/FINDINGS.md:
- TADMS00 (review, mended): a step made one parser of instants strict while a second file of the folder kept its own `Date.parse`; look for every reader when a form is tightened.

For later steps:
- TADMS14, TADMS15b: call the `ads_*` functions through `platformApi()`, each by itself. If two must share a transaction, keep the order of `docs/ARCHITECTURE.md`; `ads_slot_used` followed by a task in one transaction can deadlock with `deleteTenant`.
- TADMS23b: the staff transaction that closes accounts locks the tenant's row before its slots, and writes tasks last.
- TADMS18c: `leftMinor` counts a reading without `Z` as no proof; give it the ISO text of the stored instant.
- TADMS10, TADMS10r: judge 4123 in its new form.

Ran:
- `tadm-checks.mjs tests packages/server/test/advertising/managed packages/server-admin/test/fleet packages/server-admin/test/export-delete`: 37 files, 847 passed, exit 0
- `pnpm test packages/db`: 112 files, 3226 passed, exit 0
- `vitest run` of `isolation/platform-api.test.ts`, `isolation/client-functions.test.ts` and `restore/outside.test.ts`: 650 passed, exit 0
- `pnpm kpi:k1 --gate`: 0 leaks, 2591 cases, exit 0; `pnpm kpi:k2 --gate`: 13003 of 13003, exit 0
- `tadm-checks.mjs free`, `contract`, `clean`, `scope TADMS00`, `report TADMS00 …`: exit 0 each
- `verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `ads-daily-look.test.ts` with the old 4123: 2 failed, the two that should
- the probe of values, 40 s, and the probe of locks, 60 s, in the allowed and in the forbidden order: above; the file is removed
- 17 planted faults, each taken out again: above
- both `db:migrate` commands twice after the undo: 1 file each, then 0

Read:
- `packages/db/migrations/tenant/4120_ads_managed.sql`, `packages/db/migrations/platform/{4121_ads_slots,4122_ads_tasks,4123_ads_daily_look,4126_ads_closed_accounts}.sql`; of `0641_billing_state.sql` and `0644_billing_notices.sql` the closing of a tenant
- `packages/server/src/advertising/managed/*.ts`, all but the beginning of `choose-rules.ts`, which I read as a diff
- `packages/server-admin/src/procedures/delete.ts`, `packages/server-admin/src/fleet/ads-task-rules.ts`, the `ads_*` lines of `packages/server-admin/src/restore/outside.ts`
- the `ads_*` methods of `packages/db/src/platform-api.ts`, the `ads_*` lines of `tenant-tables.ts`
- `free-half.test.ts`, `support.ts`, `ads-watch-races.test.ts`, `scratch.ts` (in part); the step's changes to `ads-slots.test.ts`, `ads-tasks.test.ts` and `tasks.test.ts`; parts of `ads-daily-look.test.ts`, `ads-closed-accounts.test.ts`, `details.test.ts` and `deposit-loss.test.ts`
- the new section of `docs/ARCHITECTURE.md`, the rows CF-8 of `docs/THREAT_MODEL.md` in part
- `autobuild/steps/TADMS00.md`, the contract (parts 2 and 4 to 8), the report of TADMS00, the review of TADMS05b; of the briefs of TADMS13c, 14, 15b and 23b the lines on slots, tasks and transactions
