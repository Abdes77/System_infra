# TADMS05b · Invoice lines, and the daily look's functions: review

**Migration 4123 was changed: a lane that holds an earlier one must take this file** (sha256 `bfa778c6ccba…`, before `c553eb6901a7…`) and undo and apply it in its own `erp_dev` and `erp_test`. I did that in lane 4 only: the six functions, the table and the row in `meta.schema_migrations` dropped, then both `db:migrate` commands twice (1 file, then 0). No signature, table, right or grant changed. The exact change:

| Function | Change |
|---|---|
| `ads_look_note` | collects the ids of the slots it locks (`v_slots`, by id) and writes only those; `missing_since`, `ended_at` and `watch_due_at` stay when `missing_since > p_run_at` |
| `ads_look_end` | locks the tasks it ends in the order of their ids |
| `ads_need_put` | refuses `p_minor` outside 0 to 9007199254740991 (23514, "minor is out of range") before it looks for the slot |
| `ads_need_sum` | also leaves out a tenant whose `platform.tenant_billing.state` is `closed`; answers at most 9007199254740991 |

Changed in the lane before the full run: `packages/db/migrations/platform/4123_ads_daily_look.sql`, `packages/db/src/contract.ts` (comments only), `packages/db/test/ads-daily-look.test.ts`, `packages/server-admin/test/export-delete/ads-look-races.test.ts`

Also edited: the row `CF-8 (TADMS05b)` of `docs/THREAT_MODEL.md`, and the sentences of `autobuild/reports/TADMS05b.md` that these changes made false. No frozen contract file changed.

## Problems found and mended

1. **Medium, a leak: `ads_need_put` with a negative amount printed the slot's whole row.** The table's check failed, and PostgreSQL's error detail gave `erp_client` the slot id, the account id and every instant of the tenant named. For a tenant without an account the same call answered nothing, so the error also told who has one. Refused beforehand now, in the same words for a tenant with an account, one without, and an id nobody has. Test: red before, green now.
2. **Medium: `ads_look_note` could deadlock** (40P01). It locked by id, but then wrote by the condition, so a slot whose account was recorded in between was locked out of order. Reproduced against `ads_look_end`; red before, green now. The slot recorded in between is noted by the next look.
3. **Low: two looks that end at once could deadlock over the tasks they end**, which were locked in the order of each connection's query plan. Reproduced with two different plans; now by id. Test: red before, green now.
4. **Low: a late page of an older look undid a newer one.** It cleared `missing_since` and `ended_at` that a later complete look had led to. A page of the same look still clears them. Test: red before, green now.
5. **Low: the money.** One absurd need made `ads_need_sum` fail for the whole platform (22003), and a sum above 2^53 lost digits in code. Capped now. Test: red before, green now.
6. **Low: `ads_need_sum` counted a tenant that only its billing calls closed.** Contract section 6, point 24 and the view of 4126 call it closed. `billing_advance` sets both states in one statement, so I know of no ordinary way to have only one. Test added; I did not run it against the old function.

## The patch from TADMS00's builder

I read it as a proposal. Both faults are real, and both are mended here.

- **Its change to `ads_look_note`** is the one I had already made; only the name of the variable differs. Its test uses a second connection that locks as the deletion does, mine the end of a look. I kept mine.
- **Its change to `ads_need_sum`** is taken over (point 6), with a test of my own.
- **Where 4123 here differs from theirs:** points 1, 3, 4 and 5 are not in the patch. Their file should not replace this one.

## The questions of the brief

- **The tenants of open `account_gone` tasks: the lock is needed.** New case in `ads-look-races.test.ts` with the real `deleteTenant`: the tenant has two such tasks and no missing account. With that part taken out of the function (in lane 4's `erp_test`, put back afterwards) the look ends with 40P01; with it the look waits for the tenant and all is well.
- **Ending `account_gone` beyond the brief: right.** Q41.1260 lists the code under "Staff, by itself", and a task that a state made ends when the state is over. The state is over when the account is listed again or closed, and those are the cases in which the look does not ask again. An older look ends nothing that a newer one asked for (`last_at < p_run_at`). A second end with the same `p_run_at`, after a page that came late, leaves the task open until the next look.
- **The look against `ads_slot_take`, `ads_slot_free` and `ads_task_put` of the same tenant**, two connections, each first: six cases, now in `ads-daily-look.test.ts`. The second always waits and none fails. When the look is first and the place is then given back, the task stays open until the next look.
- **Which tenant holds an account:** besides point 1 I found no answer or error that tells. `ads_unknown_accounts` tells only that an id is known, as the brief allows. I read the functions for differences in time and did not measure them: what could differ is again whether an id is known.

## What I checked besides

- **Random run**, 40 s on 8 connections in a scratch database, on the final file: about 86,000 calls of the look's functions, take, used, free, task put and end, and the deletion's SQL (copied), a fifth of them with times 3 days back. The only errors were `TENANT_NOT_FOUND`; no deadlock and no second open task for one account. The script is deleted.
- **Odd arguments** by psql as `erp_client`: 21 times 25 ids in a two-dimensional array are refused, a nested array is read flat, an empty text and a line break come back as given, a list of trades over 256 KiB is refused with only the caller's own list in the error, `-infinity` and the year 4713 BC do no harm. `infinity` is accepted: contract section 6, point 1 leaves false times to TADMS10.
- **`missing_since`, `closed_at`, `ended_at`:** read through for every combination, against the builder's cases and mine.
- **Rights:** `search_path` with `pg_temp` last, revoked from public, granted by name (the builder's test, and `definer-temp-types.test.ts`).
- **An incomplete look** writes stamps only; nothing is called gone until `ads_look_end` is called.

Runs on the final code, all exit 0:

- The plan's five test files with `ads-look-races`, `ads-slots-races` and `definer-temp-types`: 712 passed.
- `pnpm test packages/db`: 111 files, 3139 passed, one run.
- `pnpm kpi:k1 --gate`: 0 leaks, 2579 cases.
- `free`, `contract`, `attacks --step TADMS05b`, `scope`, `report`, and typecheck, lint and check by `phases.sh`.

Not done: the full `pnpm verify` (the orchestrator's); all of `packages/server-admin/test/restore` (only `outside.test.ts`); no measurement of time differences.

## Left as it is

- **An open `account_gone` that is for the tenant instead of staff makes `ads_look_end` fail for the whole platform** (`ads_task_put` refuses to change whom a task is for). It takes a caller that breaks the closed list of Q41.1260 and knows the account id, and it fails loudly. It stands in the threat model's row now.
- **Base, not of this step: `ads_slot_used` of 4121 prints the row in the same way** when the currency or the id has a wrong form. With a known account id the row shows all of that slot; for a place without an account it shows its id and instants. It is on the lane's base and used in other lanes, so I did not change it.

Lines for docs/DECISIONS.md:
- TADMS05b (review): `ads_look_note` with a `p_run_at` before `missing_since` stamps the slot but leaves `missing_since`, `ended_at` and `watch_due_at`: a late page of an older look knows less than the complete look that missed the account.
- TADMS05b (review): `ads_need_put` refuses an amount that is negative or no safe integer before it looks for the slot, and `ads_need_sum` answers at most 2^53 - 1: the table's own check would print the slot's row, and one account's need must not make the sum of a platform fail.
- TADMS05b (review): `ads_need_sum` calls a tenant closed as contract section 6, point 24 does, by `platform.tenants.status` or `platform.tenant_billing.state`.

Lines for autobuild/FINDINGS.md:
- (next free number) `ads_slot_used` of `packages/db/migrations/platform/4121_ads_slots.sql` (TADMS04) lets the table's checks refuse an id or a currency of a wrong form; the error detail then prints the slot's whole row to `erp_client`, and only when the tenant named has a place. Seen in lane 4 on 24 December 2026. Repair: check the form of the arguments before the update, as `ads_need_put` of 4123 does; look at the other definer functions of the track for the same.

For later steps:
- TADMS05c, TADMS10: a definer function that writes a caller's value into a table with checks must refuse a bad value itself: PostgreSQL's error detail prints the whole row to the caller.
- TADMS05c: a function that locks slots by id and then writes them must write by the ids it locked, not by the condition again.
- TADMS21: `ads_need_put` refuses a negative need; round and cap before the call.
- TADMS24: `account_gone` is put for `staff` only; one for the tenant stops the look of its platform until it is ended.
- TADMS24: `ads_need_sum` adds needs without asking for their currency; it is right only where all are in the wallet's currency, as at TikTok (Q41.1244).
