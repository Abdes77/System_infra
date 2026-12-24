STATUS: DONE

# TADMS05b · Invoice lines, and the daily look's functions

Built in lane 4: no `save` and no line about the full run; both are the orchestrator's (`/var/tmp/tadm-lanes/RULES.md`). The work is uncommitted, on the base with TADMS04's review and TADMS05a.

## Repair after the first report: a deadlock with the deletion of a tenant

- **The fault** (found by TADMS05c's builder): `ads_look_end` held slots and then needed a key share lock on the tenant's row for the task; `deleteTenant` holds that row and waits for the slots.
- **The repair**, in `ads_look_end` only: it locks the tenants concerned `for key share` in the order of their ids, then the slots by id, then writes the tasks. The tenants of the platform's open `account_gone` tasks are among them, because the function may end those too.
- **What changes between the two locks:**
  - A slot lost its tenant (the deletion was ahead, or the account was given up): the slots are read afresh, it is closed then, is noted as missing and gets no task.
  - A tenant that is not locked got an account: the slot is left out of this look, whose list was read before the account was recorded. The next look counts it.
- **What it costs:** until the look commits, the deletion of a tenant concerned waits. Closing a tenant and `ads_slot_take` do not.
- **The other functions keep the order.** `ads_look_note` locks many slots by id, writes only those (since the review) and locks nothing after them; it needs no tenant's row, because `tenant_id` stays as it is. `ads_need_put` writes one slot. `ads_unknown_accounts` and `ads_need_sum` only read, `ads_trades_put` writes one setting.
- **Proof:** `packages/server-admin/test/export-delete/ads-look-races.test.ts`, the real `deleteTenant` and the look on two connections, each first. With the old function both cases fail with 40P01, one in the deletion and one in the look; with the new one it passed in all runs. A new case in `ads-daily-look.test.ts` covers the account recorded in between; it fails when the filter on the locked tenants is taken out. The lock on the tenants of tasks that only end has its case since the review.
- 4123 was undone by hand in lane 4's `erp_dev` and `erp_test` (functions, table, its row in `meta.schema_migrations`) and applied again. **Any other database that has the earlier 4123 (sha256 `7af24998…`) refuses the new file until the same is done there.**

## Done when

- **Both `db:migrate` commands twice without a change.** 4123 was first proven in scratch databases only, then applied once to lane 4's `erp_dev` and `erp_test`. After the repair it was undone and applied once more; then both commands twice: `migrate: ok, 0 file(s) applied`, four times. The review changed the file afterwards (sha256 now `bfa778c6…`) and did the same again: `TADMS05b.review.md`.
- **`packages/db/test/ads-daily-look.test.ts`** (39 tests since the review, scratch database, as `erp_client`, time only by `p_run_at` and `p_now`):
  - not stamped and older than 48 hours: one `account_gone`; exactly 48 hours old and in doubt: none
  - 501 ids refused, 500 taken; the answers are ids that were given, or numbers (case M7-9)
  - the sum leaves out the other platforms, freed and closed accounts and closed tenants
  - trades: no array, an entry of another shape and 262,145 bytes refused, 262,144 taken
- **`missing_since`**, same file: set by the first complete look without the account, kept by the second, cleared when it is listed; a closed slot gives no `account_gone`; an ended account that is listed again has `ended_at` and `watch_due_at` null.
- **Deletion of A leaves B's lines**: `export-delete.test.ts`, the test of TADMS05b, with the real `deleteTenant`; lines without a tenant stay too.
- `tadm-checks.mjs tests` on the five files of the plan: 685 passed, exit 0. `free`, `contract`, `attacks --step TADMS05b`: exit 0.
- `pnpm test packages/db`, on the final code: 111 files, 3130 tests passed, exit 0, one run (earlier red runs: see "Red runs").
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2579 cases, 0 failed; …)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 on the final code.
- Besides: `packages/server-admin/test/restore` and `test/export-delete`: 158 passed.
- `scope TADMS05b`: exit 0, run on this report before its last writing.

## Red runs

All of these were before the new base, on which `ads-slots.test.ts` uses 8 connections. `pnpm test packages/db` ran seven times then with all files: two green, five red. The failures are time limits (one `schema "t_…" does not exist` beside them, in the run of 23:43), and none is in `ads-daily-look.test.ts`:

- **The server runs out of connections**: three red runs (23:32, 23:37, 23:43 UTC) fall together with bursts of about 50 to 390 refused connections in the PostgreSQL log (which all lanes share). `ads-slots.test.ts` (TADMS04) opens 50 connections at once and the server allows 100. It failed in all three, in two of them with other files.
- **`storage-default.test.ts`**: its `afterAll`, which drops databases, passed its 10 s limit in three of the seven runs (23:21, 23:32, 23:35), and once when the file ran alone beside another lane's work; alone again, at lower load, it passed. No refused connections at 23:21 and 23:35. The cause was not looked for further. TADMS05a saw the same file fail.
- **Without this step's file**: the other 110 files named one by one, three runs: two green, one red (8 tests, 23:41 UTC, again with such a burst). So the new file is not needed for the first cause. It held at most 6 connections. These few runs under changing load do not show that it makes no difference to how often a run is red.
- The first run of the five files had one failure, a mistake in the new case of `ads_look_end` in `platform-api.test.ts`: it looked for rows by the transaction's id, but `ads_task_put` writes in a subtransaction. The case now finds the task by its tenant and code. The function did not change.

I changed neither test file; the first was repaired by TADMS04.

Rule 14: nothing generic to look for (tenant isolation, sums and stamps over own tables). Used what exists: `ads_task_put` for `account_gone`, the pattern of 4121 and 4122, `platformApi`, `packages/db/test/dated/scratch.ts`, `managedCase`, the world and registry of the isolation suite.

Provides: `platform.ads_invoice_lines` (Drizzle `adsInvoiceLines`), the types `AdsLookEnd` (`{ gone, used }`) and `AdsTrade` (`{ id, name, parentId: string | null }`) of `packages/db/src/contract.ts`, and six methods of `platformApi()`, instants as ISO text:
- `ads_unknown_accounts(platform, externalIds): Promise<string[]>`, in no order; at most 500 ids; refuses an unknown platform
- `ads_look_note(platform, runAt, externalIds): Promise<void>`, at most 500 ids too
- `ads_look_end(platform, runAt): Promise<AdsLookEnd>`; only after a complete list; `used` counts every slot in that state, closed ones and those in doubt among them
- `ads_need_put(platform, tenantId, minor, now): Promise<void>`, refuses an amount that is negative or no safe integer; `ads_need_sum(platform): Promise<number>`, at most `Number.MAX_SAFE_INTEGER`
- `ads_trades_put(list, now): Promise<void>`, into `tiktokTradeList`
- For TADMS25: `set_by` is required; `ok` and `compared_at` are null together until a line is compared; `ledger_minor` may be negative or null; `account_id` needs a `tenant_id`; `tenant_id` may be null.

For later steps:
- TADMS24: `account_gone` ends by itself in `ads_look_end`; the job does nothing for it. A list page above 500 ids is split for both functions.
- TADMS24: age is counted from `taken_at`, the only instant 4121 has. A place held for more than 48 hours whose account is made while a look runs can be called gone once; the next look ends that task.
- TADMS05c, TADMS24b: `ads_look_note` clears `ended_at` of every listed account, as the brief says. If a platform goes on listing accounts that we closed, a look that ended by `close_ok_at` starts again each day.

Deviations:
- `ads_look_end` also ends the open `account_gone` tasks of the platform that this look did not ask for again. The brief does not say it, but Q41.1260 lets this task only end by itself, staff may not end it (case M8-8), and no caller learns the tenant that `ads_task_end` needs.
- `ads_look_note` refuses more than 500 ids as well; the brief asks it only of `ads_unknown_accounts`.
- `ads_need_sum` leaves out closed accounts and closed tenants (by their status or, since the review, by their billing).
- `ads_trades_put` also checks the shape of each entry. `p_now` is required and stored nowhere: the table has no column for it.

Also changed: `packages/server-admin/test/export-delete/ads-look-races.test.ts`: new, the race of the look with the deletion. `packages/server/test/isolation-inputs/types.ts` and `packages/server/test/isolation/definer-temp-types.test.ts`: the argument type `bigint` for `ads_need_put`, which the registry of the isolation suite did not know (two casts and a list of bad values, nothing removed). `autobuild/kpi.json` was written by `pnpm kpi:k1`.

Skipped: none.

Lines for docs/DECISIONS.md:
- TADMS05b: the invoice lines and the functions of the daily look stand in `platform/4123_ads_daily_look.sql`, not in 4122 as Q41.1202 says, so that no step is twice the size it should be (`autobuild/steps/TADM-contract.md` section 5).
- TADMS05b: `ads_look_end` ends an open `account_gone` that a complete look did not ask for again (the account is listed again, or closed): the task may only end by itself (Q41.1260), and no caller knows its tenant.
- TADMS05b: `ads_look_note` takes at most 500 ids, as `ads_unknown_accounts` does; both get the same page.
- TADMS05b: the lock order of managed advertising is the tenant's row, its slots by id, its tasks. `ads_look_end` keeps it over many tenants by locking all concerned first (`for key share`, by id); a slot whose tenant it has not locked is left to the next look.
- TADMS05b: `ads_need_sum` counts only slots `used` without `closed_at` whose tenant is not closed, by its status or its billing (contract section 6, point 24): such an account must not spend, and its last need would stay in the sum for good.
- TADMS05b: `ads_unknown_accounts` refuses an unknown platform, where every id would look unknown.
- TADMS05b: `platform.ads_invoice_lines.tenant_id` may be null (an account whose slot names no tenant is on the invoice too), and `ledger_minor` may be negative (corrections); `invoiced_minor` and `tax_minor` may not.

Lines for autobuild/FINDINGS.md:
- TADM-F10 (repaired since: TADMS04's second attempt uses 8 connections): `packages/db/test/ads-slots.test.ts` (TADMS04) opens 50 connections at once while the server allows 100 and other files run beside it. In lane 4 (23 December 2026, 23:32, 23:37, 23:41 and 23:43 UTC) `pnpm test packages/db` failed on time limits in up to four files at the moments when the log shows refused connections, once without any file of TADMS05b. Repair: the 50 calls over about 8 connections, as in `ads-tasks.test.ts`, if TADMS04's reviewer finds that it still proves the last place.
- TADM-F11: `packages/db/test/storage-default.test.ts`: its `afterAll` passes the 10 s limit under load, once also when the file ran alone; it passed alone at lower load. Cause not known.

Verify: exit 0 in 1760 s (1572 test files, 60076 tests)
