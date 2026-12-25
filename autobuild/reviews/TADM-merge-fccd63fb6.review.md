# Review of the merge 7b2c16c14 (main fccd63fb6 into claude/final-build-tadm-e)

By an agent that did not see the work, in lane 1, 25 December 2026. Verdict: **the merge itself is clean**; no line lost or
doubled, no conflict resolved wrongly, no code changed by this review. Two medium findings are real behaviour of the
merged tree and were known (TADM-F32, brief of TADMS23b); both are harmless only while nothing writes deposits.

## Findings

1. **Medium. The tenant export hands out the staff note of a deposit.** `packages/server-admin/src/lifecycle/export.ts:147`
   (`tableShape` leaves out `files.bytes` alone) against `packages/db/migrations/tenant/4120_ads_managed.sql` (`note`: "never
   leaves the staff side"). Shown: a tenant with one row in `ads_deposits` and the note `ZZNOTE staff only`, exported by the
   real runner; `tenant/ads_deposits/00001.jsonl` holds the note. Nothing else of ours leaked: the planted staff task of the
   tenant is in no entry, and no row of `ads_slots`, `ads_tasks` or `ads_invoice_lines` is exported. This is TADM-F32, still
   open; must be closed before TADMS26 or TADMS27 writes a note. Nothing writes the column today.
2. **Medium. An automatic deletion forgets money that lies at TikTok.** `packages/server-admin/src/lifecycle/delete.ts:211-240`.
   Shown: a tenant closed 40 days ago, a deposit of 500.00 in state `unknown`, a last balance of 480.00, one `used` slot at
   tiktok; the automatic deletion ends `done` with `left_minor` null, no task `money_left`, and the deposit and balance rows
   gone since the phase `purge`. The slot stays, closed and watched. The step TADMS23b owns the repair and its brief already
   says that the amounts must be read before `purge`. Not reachable today: no code writes a deposit.
3. **Medium. The same deletion dates the closing of the account 40 days late.** `delete.ts:228-234`, `coalesce(closed_at, now())`.
   Shown in the same run: `ads_closed_accounts().since` is the time of the deletion, not `tenants.closed_at`, so
   `ads_watch_next` would read days from tomorrow on and spending of the 40 days before is never read when no look has dated the
   slot. In the brief of TADMS23b, needed before the job of TADMS24b runs. Not repaired here (a change of behaviour, and the
   test of that step belongs to it).
4. **Low. The tenant's row is locked twice in `deleteTenant`.** `delete.ts:176` (`lockTenant`, new in main) and `delete.ts:216`
   (ours). With our statement taken out the 65 tests of `export-delete.test.ts` and `ads-*.test.ts` stay green, so it is only redundant; the comment above
   it still explains it as if it were the first lock. Remove it with the next change there.
5. **Low. Documents that main made out of date.** `autobuild/FINDINGS.md:515` (TADM-F33) reads as open; main repaired it
   (K4R3, `tenant-lock.ts`). `docs/ARCHITECTURE.md`, "What is missing until TADS is here", names TADH's `sendManager` as missing
   and says there is no feature key; both are in the tree (`transport/managed.ts:143`, `packages/config/src/features.ts:453`).
   `docs/RUNBOOK.md:1820` explains TADH's alert `ads_wrong_account`; the three alerts of `ads-task-rules.ts` have no entry.
6. **Low. Three forms of an account id.** Slots and invoice lines take `[!-~]{1,100}` (4121, 4123), TADH's transport
   `[A-Za-z0-9_-]{1,100}` (`transport/index.ts:107`), tasks `[0-9]{1,30}` (`managed/tasks.ts:227`). An id with a dot could be
   recorded in a slot and would then make every send `wrong_account`, a critical alert, and no task could name it. All five
   platforms number their accounts, so read in the code only, not seen. The strictest form belongs in the store of TADMS07c.
7. **Low. Our platform argument is `string`, TADH's is `AdsPlatformKey`** (`packages/db/src/contract.ts`). The lists differ on
   purpose: `amazon` has no managed way (`docs/design/part-41.md:1564`), so 4121 to 4123 rightly refuse it. A type with the five
   would find a wrong name before the database does.

No high finding.

## The four questions

1. **Lines.** Every line of the 24 files changed on both sides was counted in the base, both parents and the merge; the only
   differences are the two test totals (10 and 15 units; right, main has 7 and 12 and ours are three more), one rewritten comment, and lines both
   sides had added alike (`fast-check`, `bigint`), which stand once. Each file changed on one side only equals that side, but for
   `autobuild/state.json` (the orchestrator's `watchdog`).
2. **Main's rules.** Restore: our four tenant tables are `keep`, our platform tables stand in `RESTORE_OUTSIDE`. Export: finding 1.
   JSON: every JSON parameter of ours is `$n::text::jsonb` and the pool has `JSON_TYPES`. Secrets: our tables hold none. New role
   `erp_finder_import` (and `erp_dispatch`): no right on an `ads_*` function or table. Audit: this track has no staff procedure
   yet, so no entry in `READ_ONLY_PROCEDURES` or `REDACTED_INPUT` is due; TADMS26 needs both (`note`). Tenant move: this tree
   has only its registry (`hosting.*`), no mover; `test/lifecycle/export-moved.test.ts` and the standby's table list pass with our
   tables.
3. **Deletion.** Order: `lockTenant`, then our slots by id, tasks, invoice lines, the tenant, then TADH's rows. A stress run of
   the functions of both tracks (`ads_look_end` at two platforms, `ads_look_note`, `ads_watch_*`, `ads_slot_take`, `ads_need_put`,
   `ads_task_put`, `ads_alarm_note`, `ads_pace_take`), `lockTenant` and 18 real deletions at once: no
   error, and no slot names a deleted tenant. The same run without the two tenant locks gave 20 deadlocks, 5 of them ended
   the deletion, so the run can see one.
4. **TADH.** No name twice; the managed platforms of `transport/platforms.ts` and `managed/rules.ts` are the same five. `ads_alarms`
   (a count behind an alert) and the task `alarm_wrong_account` (only without a tenant) do not overlap. The platform's own jobs
   cannot use `sendManager` for a closed or deleted tenant (`closedFor` answers `feature_off`); contract point 26 and TADMS07c
   plan for that.

## Faults planted, all taken out again

| Fault | Seen by a test |
| --- | --- |
| entry of `ads_slots` lost in `outside.ts` | yes, `restore/outside.test.ts` |
| `ADS_TASK_RULES` lost in `FLEET_RULES` | yes, `fleet/alert-rules.test.ts` |
| a grant lost in `client-role.extras.json` | yes, `contract/client-role.test.ts` |
| `ads_deposits` as `restore` | yes, `tenant-tables.test.ts` |
| params of a task encoded twice | yes, `ads-tasks.test.ts` (14 cases) |
| tasks not deleted with the tenant | yes, 3 cases |
| slots not locked by id | yes, `ads-slots-races.test.ts` |
| `lockTenant` taken out, ours kept | yes, 9 cases, `trials/lock-order.test.ts` among them |
| both tenant locks taken out | yes, 33 cases |
| `closed_at` of the slot not set | yes, 12 cases |
| TADH's alarms not deleted | yes, `export-delete.test.ts` |
| `ads_need_sum` calls another function | yes, `ads-daily-look.test.ts` |
| our second tenant lock taken out | no, redundant (finding 4) |

## Changed

Nothing but this file. A probe test (`packages/server-admin/test/export-delete/zz-probe.test.ts`) was written, run and removed.

Ran:
- `vitest run` on server-admin `restore`, `export-delete`, `lifecycle`, `fleet`, `trials/lock-order`, `json-encoding`, `advertising`,
  `contract`, `staff-roles`, and `tools/standby`, `tools/backup`, `tools/db`: 93 files, 1,564 tests, green (slow tests left out)
- `vitest run` on server `isolation` (platform-api, client-functions, definer*, whole, lifecycle, advertising-transport),
  `advertising`, and db `ads-*`, `tenant-tables`, `json-encoding`, `contract`, and `tools/checks`: 75 files, 5,305 tests, green
- `node tools/verify.mjs --only check`: ok; the line count over base, parents and merge; the probe; 13 planted faults
- Not run: the full `pnpm verify`, typecheck, lint, browser tests, slow tests, `pnpm test:split`

Read:
- `git show 7b2c16c14 --cc` for `packages/`; migrations 4120 to 4123, 4126, 4100, 4101, 1135, 3001 (part)
- `lifecycle/{delete,auto,export,retained}.ts` (the last two in part), `restore/outside.ts`, `tenant-lock.ts`, `fleet/ads-*.ts`
- `advertising/transport/{index,managed}.ts`, parts of `connected.ts` and `accounts.ts`; `advertising/managed/tasks.ts`
- the diffs of both parents in `packages/db/src`, the isolation inputs and `world.ts`; `tools/checks/json-types.mjs`
- TADM's section of `docs/ARCHITECTURE.md`, its rows in the threat model, TADM-F1 to F33, the brief of TADMS23b, parts of TADMS24b
- Only in part: `docs/DECISIONS.md`, the changes of `docs/HOWTO.md` and `docs/contracts`, `managed/settings.ts` and `rules.ts`
