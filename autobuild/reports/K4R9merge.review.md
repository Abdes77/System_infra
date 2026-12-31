# K4R9: independent review of the merge 0ed888374

Merge of main 60cd040ec into `claude/keeper-repairs-4-c` (first parent f028c3cf5, merge base fe0b917db). The reviewer did not see the work.

## Verdict

**Approve with changes.** The merged code is right: nothing is lost, and nothing of main breaks a rule of this batch. One change is asked, a test only (finding 1). It can go into this branch or into the next step.

## Proved by running

- Files both sides changed: a line count over base, both parents and the merge. No line of either side is missing in FINDINGS, DECISIONS, KPI_LOG, `delete.ts`, `pnpm-lock.yaml` and `contract-frozen.json`. In `kpi.json` only the K1 detail differs: main's (3831 cases) was taken. No conflict marker in the tree. Beyond the four lists, only the comment of `tenant-lock.ts` was edited by hand in the merge.
- `node tools/checks/frozen.mjs --reviewed`: ok, 54 files. `pnpm check`: ok, self-test included. `pnpm typecheck`: ok, but all 48 results came from the shared cache.
- `packages/server-admin/test`, whole: 151 files and 2067 tests passed; 3 files and 8 tests skipped.
- Second run: 113 files and 6382 tests passed. It held `packages/server/test/advertising` and `finder`, the 12 test files of `packages/db` that main changed, `packages/config/test`, `packages/money`, the zone cache test, and the print format and formula values tests.
- Nothing was red, so HEAD^2 was not run.
- Own stress test (not kept): 6 tenants deleted while 8 callers ran `ads_pace_take` and `ads_alarm_note` for them. No deadlock, no error, no alarm row left.
- Own order test (not kept): while `deleteTenant` waits for the tenant's row, it holds no row in `tenant_billing`, `ads_alarms` or `ads_pace_tenants`.

## Planted faults (each alone, then restored)

- (a) The `ads_*` rows and the billing row deleted before the lock: **the repository's tests stay green** (`lock-order`, `export-delete`, `ads-pace`: 74 of 74). The fault is real: the own stress test got `deadlock detected` in `lockTenant`, and the own order test found all three tables held.
- (b) Main's two `ads_*` deletes removed: red, in `export-delete.test.ts`, "deletes the advertising pacing and alarm rows of the tenant (TADHS06)".
- Extra: the `lockTenant` line removed from `deleteTenant`: red, 8 of 10 cases of `lock-order.test.ts`.

## Read only

- Item 2, true. In the apps, the runtime and the blocks main changed one line, a comment in `apps/admin/src/routes/connectors.tsx`. No new query client or cache there.
- Item 3, true. `finder.*` and migrations 3900 to 3902 lock finder tables only; `advertisingManagers.*` and 4101 lock `ads_managers` only; the rule of `ads-rules.ts` only reads. `ads_alarm_note` locks the tenant first.
- The comment on `ads_pace_take` is true. It waits for the tenant's pace row while it holds only the bucket's row, which no deletion wants. Its clean-up skips locked rows. `takeSlot` runs each call as a statement of its own.
- Item 4, true. No own `/100`, `toFixed` or digit table for money. `WireContext.currencyDigits` is a type member that nobody fills.
- Item 6: no new caller or implementer of the config store's `rollback` in main's code.
- Item 7: no new cache per time zone. The finder's file cache is bounded (8 files, 32 MB) and holds public data only.

## Findings

1. **Medium, change asked.** No test in the repository holds the order "nothing of the tenant before its row" for `deleteTenant`; planted fault (a) passes them all. Add a case to `packages/server-admin/test/trials/lock-order.test.ts`: hold the row of `platform.tenants`, start the deletion, wait until it is blocked, then read the tenant's rows in `tenant_billing`, `ads_alarms` and `ads_pace_tenants` with `for update skip locked` and expect every one to be free. The reviewer ran this case: green on the merge, red with fault (a).
2. **Low.** The K1 row of `kpi.json` is main's measurement, not one of the merged tree. Measure K1 and K6 again on the merge, as planned; the reviewer did not run them.
3. **Low, known (TADH-F10), not from this merge.** `ads_pace_take` can leave a pace row of a tenant that was just deleted. The lock of this batch does not change that.

## Not done

- No browser suite, no K1 or K6, no full `pnpm verify`.
- An own race of `trials.extend` against `deleteTenant` ran into its time limit, with and without the fault. It proves nothing.
