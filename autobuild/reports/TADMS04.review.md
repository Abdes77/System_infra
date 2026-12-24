# TADMS04 · Slots and settings: review

**Migration 4121 was changed: steps built on it in other lanes must take the new file** (sha256 `2f2883bf5115…`, before `31ee022e7549…`,
which lanes 2 to 9 held when I looked) and rebuild their `erp_dev` and `erp_test`. The exact change, in the second statement of
`platform_api.ads_slot_free` only (a comment stands above it):

```sql
     and s.state in ('held', 'used');                                   -- before
     and s.state in ('held', 'used') and s.external_id is not null;     -- now
```

No signature, table, right or other function changed.

Changed after the full run: `packages/db/migrations/platform/4121_ads_slots.sql`, `packages/db/test/ads-slots.test.ts`, `packages/server-admin/src/procedures/delete.ts`, `packages/server-admin/test/export-delete/ads-slots-races.test.ts`
Also changed: `packages/server-admin/test/export-delete/ads-slots-races.test.ts` (new, not under "Owns": the real `deleteTenant` against the four functions; a file of its own, because other lanes add to the end of `export-delete.test.ts`)

## Problems found and mended

1. **Medium: `ads_slot_free` failed when the same tenant took a place at the same moment.** It deletes places without an account, then
   frees the others. A place committed by another call between the two statements was seen by the second one without an id, and the
   call ended with 23514 (`ads_slots_doubt_check`). No wrong row was written, but the transaction of the caller (a job, staff closing a
   tenant) would fail. Found by a random run of 8 connections (2 times in 71,004 calls). Now the later place stays, as if it was taken
   afterwards. Test in `ads-slots.test.ts` ("a place that is taken while an earlier one is given back stays"): red before, green now.
2. **Medium: deadlock between `deleteTenant` and `ads_slot_take`** (40P01, reproduced with the real deletion). The deletion locked the
   places, then the tenant's row; the take locks them the other way round. It needs a tenant that is still `active`: the staff
   procedure refuses those, but `deleteTenant` itself does not, and the tools that delete test tenants call it. Without the lock,
   a take between the two statements of the deletion could also have left a slot in doubt that counts for good (by reading, not
   reproduced). `deleteTenant` now locks the tenant's row just before the places.
3. **Low, for later steps: `deleteTenant` locked several places of a tenant in no fixed order**, and `ads_look_note` of TADMS05b locks
   many by id. It now locks them by id. Test: red without that statement, green with it.
4. **Low: no test showed a tenant being closed while it asks.** Added, both orders: the take waits for the closing and is refused with
   `TENANT_NOT_FOUND`; the closing waits for an open take. Without the lock on the tenant's row it fails (one run of the final case).

Three lines are added to `docs/DECISIONS.md`.

## 8 connections instead of 50

The case still proves its claim. The first 8 calls overlap by construction, and what decides is that a second caller counts what the
first one committed, not how many wait. In a scratch copy of the test file (deleted again) I took locks out of `ads_slot_take`:

| taken out | "50 callers" | M6-2 | the new closing case |
|---|---|---|---|
| the platform's lock | fails, 3 of 3 runs | passes | – |
| the lock on the tenant's row | passes | passes | fails |
| both | fails, 3 of 3 runs | fails, 3 of 3 runs | fails |

M6-2 alone notices only the loss of both locks; that is right, since either is enough for one tenant.

## What I checked

- **Deletion against the functions**, real `deleteTenant`, two connections, each first (8 cases): take, used, free, and extra with the
  tenant's own account id. With the deletion first, it is held after it changed the places and before the tenant's row goes. All end
  without an error but `TENANT_NOT_FOUND` for the take; no row keeps the tenant; the known id stays blocked and closed. Extra with a new
  id touches no row of the tenant and was not raced.
- **Random run after the mending**, twice: 76,737 and 68,987 calls of take, used, extra, free and deletion (its SQL copied, the locks
  included) on 8 connections with 12 tenants. No deadlock, no id answered true for two tenants, never more than 4 held at google, whose limit was 4 (looked at throughout).
  The only error was `TENANT_NOT_FOUND`. The script is deleted.
- **One account, two tenants; one tenant, two places:** the unique keys hold both; a freed id is refused also for its own tenant.
- **What a caller learns:** `wait` and `shut` name nobody; unknown and closed tenants get the same error; `false` says only that an id
  is not free, which the brief wants. A tenant id is trusted as in tenancy.md section 3.
- **Definer functions:** `search_path` with `pg_temp` last, rights taken from `public` and granted by name, `erp_client` 42501 on both
  tables, null time refused. A null or unknown platform: take and extra raise, used answers false, free does nothing, waiting answers 0.
  The brief asks for no more; left as it is.
- **Brief and spec:** Q41.1202 and Q41.1227, columns, checks, defaults, `RESTORE_OUTSIDE`, `ACROSS_TENANTS`, the threat model's row.

## Commands

- `erp_dev` and `erp_test` were dropped and rebuilt while nobody used them (`db:setup`, both `db:migrate`, both again: 0 files). After the
  restart of the machine both hold the new file: checksum in `meta.schema_migrations` and function text looked at.
- After the restart: `ads-slots.test.ts` and the folder `export-delete`: 107 passed, and 107 with `ERP_TEST_ENV=split`. `phases.sh`: typecheck,
  lint, check exit 0. Both `db:migrate`: 0 files. `scope TADMS04`: ok.
- Before the restart, on the same code: `tadm-checks.mjs tests` on the plan's files, the rest of `export-delete`, `prune-test-tenants.test.ts`
  and `tools/seed/platform.test.ts`: 764 passed. `pnpm test packages/db`: 109 files, 3067 passed. `pnpm kpi:k1 --gate`: 0 leaks, 2547 cases.
  `free`, `contract`, `attacks --step TADMS04`: ok.
- Not run: the full `pnpm verify`, as told.

Frozen contract files changed: none. Nothing was copied from elsewhere.

For later steps:
- TADMS05a, 05b, 05c, 06a and every lane with the old 4121: take the new file and rebuild the lane's databases; the migrator refuses a changed file.
- TADMS05b, 05c: lock several rows of `platform.ads_slots` in the order of their `id`, as `deleteTenant` now does; a function that also locks the tenant's row does that first.
- TADMS05a, 05b and TADMS23b: `deleteTenant` holds the tenant's row from the places on. A deletion of theirs that stands after it is safe against a function that locks the tenant first, not against one that locks its own row first and then waits for the tenant's.
- TADMS13c, TADMS23b (claim, closing, `force`): in one transaction call `ads_slot_take` before every other slot function, and never take places at two platforms in one transaction: the platform locks are held to its end, and two tenants in the opposite order would deadlock.
- TADMS13c: `ads_slot_used` is false also when the tenant was deleted a moment ago; the account then exists at the platform and no slot row has its id.
- TADMS13c, TADMS05b: ids are compared letter by letter. `111-111-1111` and `1111111111`, or `act_1` and `1`, are two ids to the table, so always pass the one form the wire gives.
- TADMS06a, TADMS24: `ads_slots_waiting` answers 0 for a platform name it does not know, which would end the staff task; pass only the five names.
- TADMS24b: `ads_slot_take` answers `taken` for a `used` place whose `closed_at` the look has set (a tenant closed by billing and brought back by hand); that account is closed, so the caller must not treat it as open.
- Tests in `erp_test`: every run of the isolation suite leaves `used` rows at google (`k1-slot-…`), because known ids are never deleted. Count slots only in a scratch database.
