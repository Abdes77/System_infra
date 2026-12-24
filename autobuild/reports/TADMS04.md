STATUS: DONE

# TADMS04 · Slots and settings

Built in lane 3 (attempt 1), full run by the orchestrator, mended in the main checkout (attempt 2). The work is uncommitted.


Attempt 2 changed only packages/db/test/ads-slots.test.ts (its connections, below); the full run named at the end of this report is of the code after that change.

## Attempt 2: the test file starved its neighbours

The gate's `pnpm test packages/db` failed because `ads-slots.test.ts` opened 50 of the server's 100 connections, twice, and kept
those of its other cases until the end of the file.

- **Mended.** "The last place" and M6-2 keep their 50 callers, 100 calls and every assertion, on 8 connections. Each connection
  keeps the transaction of its first call open until all 8 have their answer or are seen waiting for a lock, so 8 calls are at work
  at the same moment by construction; the other calls follow, one after another per connection. No limit was raised, no case dropped.
- **The other cases** had a smaller form of the same fault: five opened 1 or 2 connections and left them until the file ended. Every
  connection of a case is now closed in `afterEach`.
- **Proof that the case still catches the fault.** A scratch copy of the test file (deleted again) replaced `ads_slot_take` in its own
  scratch database by the same function without its locks. 80 runs of both cases per row, 40 of them with 6 busy processes beside:

  | `ads_slot_take` | 50 callers | M6-2 |
  |---|---|---|
  | as in 4121 | 80 of 80 pass, 1 taker each | 80 of 80 pass |
  | without the advisory lock | 80 of 80 fail, 8 takers each | 80 of 80 pass |
  | without it and the lock on the tenant's row | 80 of 80 fail, 8 takers each | 80 of 80 fail (23505, `ads_slots_tenant_key`) |

  M6-2 passes in the middle row rightly: for calls of one tenant the lock on its row is enough.
- **Why not simply 8 connections with a queue:** measured without the advisory lock and with 6 busy processes, that form missed the
  fault in 7 of 20 runs (one taker by luck). Starting all 8 together behind a table lock missed 3 of 40 with both locks out.
- **`ads-slots.test.ts` alone**, five times: 73 passed each. **`pnpm test packages/db`**, twice: 109 files, 3065 tests passed, exit 0
  (68 s, 67 s). At most 10 connections to the database of ads-slots and 60 and 55 to the whole server (sampled about four times a second).
- **Refusals** ("remaining connection slots are reserved") during these runs, in the log all lanes share: none from this file's
  databases (`erp_ads_slots_ced95ffa`, `erp_ads_slots_0d15d378`). Second run: none at all. First run: 39, of which 21 name
  `erp_ads_slots_3f614d04`, which was never on this server, and 18 `erp_test`, which every lane has; as this server stood at 60 of 100
  at most, I take them for those of a lane that still has the old test file. Lanes with the old copy do this until they are reset.
- `phases.sh`: typecheck, lint, check exit 0. `free`, `contract`, `attacks --step TADMS04`, `scope TADMS04`: ok.
- This report was missing from the main checkout; it is restored from the lanes' copy of attempt 1 (the same in seven lanes), the line

## Done when

- **Both `db:migrate` commands twice without a change.** After 4121 was applied, `pnpm db:migrate` and `pnpm db:migrate --target
  test`, twice each: `migrate: ok, 0 file(s) applied`.
- **`packages/db/test/ads-slots.test.ts`**: 73 tests passed, in a scratch database, as `erp_client`, time only by `p_now`:
  - 50 callers for the last place, on 8 connections since attempt 2: one `taken`, 49 `wait`. Two connections, the first one open: the second is
    seen waiting for the advisory lock, then `wait` after a commit and `taken` after a rollback.
  - The oldest first under `active` and under `perWeek`; 37 hours; a place given back and taken again; Google's freed slot counts no
    more, Meta's does; `by_hand` over both limits; no setting (and nine wrong or incomplete ones): `shut`; the defaults of all five.
  - `ads_slots_waiting`: without who stopped asking, a `held` row after 25 hours, not after 23. Two slots in doubt are legal and count.
  - `closed_at`: null while in use, set by the giving back and for a second account, never moved. A second `ads_slot_used` with the
    parent's id fills it and changes nothing else.
  - `ads_slot_extra` with an id of a slot that is `used`, `freed`, `held` or of a deleted tenant: false, every column as before; the
    same new id twice: true, one row.
  - Every check of `ads_slots` refuses a bad row by its name; `erp_client` gets 42501 on both tables for all four verbs.
- **An id used once stays refused after `deleteTenant`; the deletion of A leaves B's rows; `deleteTenant` sets `closed_at` where it is
  null**: `export-delete.test.ts`, the test of TADMS04 (it runs M1-10 with the real `deleteTenant`).
- **Each function with a foreign, unknown and deleted tenant**: foreign and unknown in `ads-slots.test.ts` and in the swaps and own
  cases of `platform-api.test.ts`; deleted in `export-delete.test.ts` (take: `TENANT_NOT_FOUND`, used: false, free: nothing).
- `tadm-checks.mjs tests` on the five files of the plan: 696 passed, exit 0. `attacks --step TADMS04`: ok (M1-9, M1-10, M1-17, M6-2,
  M6-3). `free`, `contract`: ok.
- `pnpm test packages/db`: 109 files, 3065 tests passed, exit 0. `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2547 cases, 0 failed; …)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `scope TADMS04`: see attempt 2.
- Besides: `ads-slots` and `export-delete` with `ERP_TEST_ENV=split`: 87 passed. All of `packages/server-admin` and `tools/db`: 1306
  passed, 7 skipped (none of them mine), exit 0.

Rule 14: nothing generic to look for (places per platform, tenant isolation). Used what exists: the pattern of 3722, `platformApi`, `packages/db/test/dated/scratch.ts` (the scratch template), `managedCase`, the world and registry of the isolation suite.

Provides: `platform.ads_managed_settings`, `platform.ads_slots` (Drizzle `adsManagedSettings`, `adsSlots`), the type `AdsSlotAnswer` (`'taken' | 'wait' | 'shut'`, exported by `packages/db/src/contract.ts`) and six methods of `platformApi()`, `now` an ISO text:
- `ads_slot_take(platform, tenantId, byHand, now): Promise<AdsSlotAnswer>`; throws `TENANT_NOT_FOUND`
- `ads_slot_used(platform, tenantId, externalId, parentExternalId | null, currency | null, timeZone | null, now): Promise<boolean>`
- `ads_slot_extra(platform, externalId, parentExternalId | null, currency | null, timeZone | null, now): Promise<boolean>`
- `ads_slot_free(platform, tenantId, now): Promise<void>`
- `ads_slots_waiting(platform, now): Promise<number>`
- `ads_managed_setting(key): Promise<Json | null>`
- For TADMS06a: the defaults of `slots` are the jsonb constant `v_defaults` of `ads_slot_take`, the reusable platforms the line
  `v_reusable … := p_platform in ('google')`.
- For later test rows, checks the brief does not list: `waiting` and `held` have a tenant, `asked_at` and `seen_at`; every other state
  than `waiting` has `taken_at`; `waiting` has no external id; `freed` has `freed_at` and `closed_at`; a `used` or `freed` row without
  an external id has no tenant (so `force` sets both in one statement); `need_minor` stands with `need_at`; `left_minor` with
  `left_currency` and `left_at`; ids have 1 to 100 visible ASCII characters without a space.

Deviations:
- The brief's "50 callers on 50 connections" are 50 callers on 8 connections (attempt 2): 50 connections are half of what the server
  has, and the test files beside this one were refused theirs. The 8 are certain to overlap, which 50 loose ones were not.
- Size: about 1,740 lines instead of 770 (migration 423, tests about 1,080). No clean cut: the tables, functions and rights are one
  frozen file, and each function needs its isolation case.
- `ads_slot_used` stores `p_now` nowhere (no column of the spec takes it); null is refused as settled.
- The defaults hold also where the stored `slots` cannot be read, each number for itself.

Also changed: none by hand. `autobuild/kpi.json` was written by `pnpm kpi:k1`.

Skipped: none.

Lines for docs/DECISIONS.md:
- TADMS04: `ads_slot_take` that answers `shut` writes nothing, so nobody queues at a platform staff did not open: Q41.1223 gives the place back for the reason `shut` too. A place that is there (`held`, `used`) answers `taken` also then.
- TADMS04: `ads_slot_used` is also false, and writes nothing, when the place already has another account id or the tenant has no place (`waiting` is none): a place is taken before an account is recorded, and an id is never replaced (cases M1-9, M1-17).
- TADMS04: `ads_slot_take` with `by_hand` on a place the machine holds sets its `by_hand` to true and changes nothing else: staff then make that account (case of `hand-accounts.json`: "the slot has by_hand true").
- TADMS04: `ads_slot_take` refuses every isolation but read committed (25000): in an older snapshot the count after the lock would not see the place another caller has just taken. Lock order: the tenant's row, then the platform; the other functions take no platform lock, the unique key settles two callers with one id.
- TADMS04: a `held` row that has an external id (no function makes one, the brief tests it) is treated as an account: giving back makes it `freed`, `deleteTenant` makes it `used` without a tenant. Rows with a known id are never deleted.

Lines for autobuild/FINDINGS.md: none

Verify: exit 0 in 1418 s (1561 test files, 59798 tests)
