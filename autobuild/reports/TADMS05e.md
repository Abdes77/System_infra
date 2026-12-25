STATUS: DONE

# TADMS05e · What the merge of main left: export, deletion, documents

Every "Done when" item holds. Built in lane 3, so there is no line for a full run.

## Done when

- **`a note of staff is in no export`**: `lifecycle/export.test.ts`: a deposit with a note, exported by the real runner; no entry of the archive holds the note, the line has every other column of the table (compared with the row in the database), `leftOut` of the manifest names both columns. `export-delete/ads-lifecycle.test.ts`: the files a deletion keeps, its certificate and its operation hold no note.
- **`an automatic deletion does not pass money`** (`ads-lifecycle.test.ts`): closed 40 days ago, 500.00 `unknown`, balance 480.00: six looks, each `wait` for a day, `progress.waitsFor` `ads_money`, no error code, both rows there, no file kept; when the money is gone it ends `done`. Nine kinds of money one by one: `ready`, `sending`, `unknown`, `done`, `failed` by `silence`, `failed` by `staff`, balance 1, -1 and never read. By staff (`lifecycle/delete.test.ts`, through `tenants.delete`): `CONFLICT` `ads_money`, also when staff take over the automatic deletion that waits; with the deposit refused for certain it goes on.
- **`closed since the closing, not since the deletion`** (`ads-lifecycle.test.ts`): after a deletion by the runner `ads_closed_accounts().since` is `tenants.closed_at` to the microsecond, and that of the slot with its own `closed_at` is its own; `ads_watch_next` gives the day after each as the first day to read.
- **Attack cases** (`ads-lifecycle.test.ts`): a balance below 0; the same money of another tenant holds up nobody and stays; reopened while it waits: `cancelled` `not_closed`, seen by the runner, by the hourly part, and when it was closed again. Added: money that arrives while the audit log is written.
- **The races with one lock**: `packages/server-admin/test/export-delete/` green with `lockTenant` as the only lock of the tenant's row.
- `tadm-checks.mjs needs tadh`: exit 0. `apart`: ok. `contract`: ok. `tests` over the four paths of the brief: 11 files, 122 tests, ok.
- `pnpm test packages/server-admin`: exit 0, 158 files and 2138 tests passed, 3 files and 8 tests skipped as before.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. One lint run beside other work was killed for lack of memory (exit 137); run alone it is exit 0.
- `tadm-checks.mjs scope TADMS05e` and `report TADMS05e 'Rule 14:' 'Provides:'`: ok.

Also run: `packages/db/test` with `packages/server/test/isolation`: 8259 of 8260 passed; `migrate.test.ts`, "builds an index concurrently while a second runner waits", ran over its 5 s there and passes alone (17 of 17). `free-half.test.ts`: green. Slow suites `delete-all`, `export-full`: green; `stack.slow.test.ts`: 2 tests fail, and the same 2 fail with `export.ts`, `delete.ts` and `tenant-rows.ts` of the commit this step began from.

Six faults planted, each caught by a test and taken out again: the note's entry removed; the second look in `objects` removed; `tenants.closed_at` left out; only balances above 0 stop; every `failed` deposit passes; the automatic deletion fails instead of waiting. Not planted: the removal of `lockTenant` (the merge's review did that).

## Notes

Rule 14: nothing searched and no package added; platform-specific code. Used `tableShape`, the runner's answers `wait` and `failed`, `lockTenant`, `reopened`.

Deviations:

- The money is asked for twice, in `check` as the brief says and once more in `objects` before the first removal, because a job under way can still write a deposit while the audit log is copied. There the Stripe subscriptions are cancelled already. Between that look and `purge` no lock is held, as for a reopened tenant.
- By the brief's words a deposit that arrived (`done`) stops a deletion for good, also at a balance of 0, until TADMS23b. A deposit staff settled as failed stops it too: Q41.1242 calls only `answer` certain. A balance never read counts as money.
- `deleteTenant` called by itself does not ask for the money. In production only the runner calls it; the others are tests, `tools/db/prune-test-tenants.mjs` and `tools/rehearse/restore.mjs`.
- `docs/RUNBOOK.md` also explains `ads_money` under "A failed deletion".

Also changed: `packages/server-admin/src/lifecycle/alert-rules.ts` (the code `ads_money` in the closed list, else the alert says `other`); `packages/db/test/tenant-rows.ts` (the sample deposit is a refused one and the sample balance is 0, because tests that fill every table and then delete the tenant would stop at the money); `packages/db/test/ads-managed-tables.test.ts` (starts its cases from the old sample, so every case tests what it did); `packages/server-admin/test/lifecycle/export-support.ts` (`leftOut` in the type of the manifest); `packages/server-admin/test/tenant-access/logged.test.ts` (the list of places that open a tenant's database without a log row has one more entry, the new query in `delete.ts`, with its reason).

Provides: `LEFT_OUT_COLUMNS: readonly { table, column, reason: 'staff_only' | 'own_entries' }[]` (`lifecycle/export.ts`); `leftOut: { table: 'tenant.<name>', column, reason }[]` in `manifest.json`; `ADS_MONEY = 'ads_money'` and `ADS_MONEY_WAIT_MS` (`lifecycle/delete.ts`); `progress.waitsFor` of a deletion. For TADMS23b: replace `adsMoney` and `stoppedByMoney` in `lifecycle/delete.ts`, both places that call it.

Skipped: none

Lines for docs/DECISIONS.md:

- TADMS05e: a deletion stops at every deposit that is not `failed` by `answer`, so also at `done`, `silence` and `staff`, and at every balance that is not known to be 0, a null one included: it fails closed, nothing writes a deposit before TADMS23b, and only `answer` is a certain no (Q41.1242).
- TADMS05e: the money is asked for in the phase `check` and again in `objects`, before the first removal; an automatic deletion waits a day in either phase with `progress.waitsFor` `ads_money`, one by staff ends `failed` `ads_money`.
- TADMS05e: `manifest.json` of an export names the columns left out (`leftOut`: table, column, reason code); the format stays 2, because a member was only added.

Lines for autobuild/FINDINGS.md:

- TADM-F32 is repaired by TADMS05e: `LEFT_OUT_COLUMNS` of `lifecycle/export.ts`, with a test.
- TADM-F33 was repaired in `main` (K4R3): `deleteTenant` locks the tenant's row first (`packages/server-admin/src/tenant-lock.ts`); TADMS05e took out our second lock.
- TADMS05e (open; older than this track, in `main`): the tenant export, low. The detail is with the chain session; it is repaired by whoever keeps the export.
- TADMS05e (open; not of this track): `packages/server-admin/test/lifecycle/stack.slow.test.ts`, "drops the old month with finishArchiveRuns once C is gone", fails in both of its variants on 25 December 2026: the answer has a second entry, `too_recent` for `audit_log_v2_y2025m11`. The same with the lifecycle code from before TADMS05e. A slow test, in no gate.
- TADMS05e (not of this track): two tests ran over their 5 s while another run went beside them, and pass alone: `packages/server-admin/test/export-delete/export-delete.test.ts`, "archives the record table of the tenant’s layout only" (2 of 6 runs over; alone 3.5 s, 2.6 s with the code from before this step), and `packages/db/test/migrate/migrate.test.ts`, "builds an index concurrently while a second runner waits" (1 of 2 runs over).

Verify: exit 0 in 2881 s (2553 test files, 112034 tests)
