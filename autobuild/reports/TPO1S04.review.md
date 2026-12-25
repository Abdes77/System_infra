# Review of TPO1S04 · Switches, life spans and networks in the database (5800, 5805, 5806)

No changes needed.

Verify: not run, `pnpm vitest run packages/db/test/post-platform.test.ts packages/db/test/contract packages/db/test/security packages/server-admin/test/trials/lock-order.test.ts packages/server-admin/test/restore/outside.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts` (18 files, 2,436 tests passed) and `pnpm check` (ok)

I changed no code. The builder's log `.tmp/verify-TPO1S04.log` is there and ends with `verify: ok in 3888.3 s`, `exit 0`.

## What I checked

- **Calls as `erp_client`** (own script on `erp_test`, rolled back). `post_switch`: null tenant, null network, both null, `facebok` and `X` answer off; own id, another tenant's id and an unknown id answer "not off" (no switch stood), as `experiment_off` does. `post_expiry_put`: null and unknown tenant `TENANT_NOT_FOUND`; null kind and null time `23502`; infinite time `23514`; another tenant's id is accepted, because the function trusts the server with the id (tenancy.md section 3), as `ads_alarm_note` does. `post_network_note`: nulls `23502`, `facebok` `23514`. Reading `post_expiries` directly: `42501`.
- **Rights**: in the catalog exactly eight functions of `platform_api` are closed to `erp_admin`: the five `ads_manager_*` and these three. That is what clause 1.7 now says.
- **The two checks of `post_switches`**: a scope of one tenant with another id, null or capitals is refused, on insert and on update; every other scope needs a null id.
- **`rev` and `put_at`** (read, and the tests that wait for a real lock): each statement of the function takes a new snapshot, so what is read after a wait is current. While the advisory lock and the entry's lock are held, nobody can delete the entry between the look and the upsert, and no other put can insert it.
- **Lock order of `post_expiry_put`**: tenant (`key share`), advisory lock of tenant and kind, entry. The deletion takes the tenant `for update` first, and a put that waits there holds nothing yet. A sweep that changes only the entry, in a transaction of its own, waits for nothing a put needs. I found no ring for one put per transaction, which is how `platformApi()` calls it.
- **Deletion**: both deletes come after the tenant's own row, inside the transaction of `deleteTenant`. The case in `lock-order.test.ts` sees both rows before and none after.
- **Isolation**: the fingerprint reads both tables, neither is in `NOT_COMPARED`; `post_network_note` is in `ACROSS_TENANTS`, in the pinned list, and has its own rolled-back case.
- **Shared rows**: after my run `erp_test` holds no switch of scope `all` or `network:*`, no row of `post_networks` and no entry in `post_expiries`.
- **Deviations** of the builder (two more locks, no planted entry in the isolation world, three additions to the table): right, each with its reason in the report or in `docs/DECISIONS.md`.
- **Rule 7**: nothing was copied; `THIRD_PARTY.md` needs no row.

## Frozen and forbidden files

Changed frozen contract files, all by the builder, none by me:

- `/home/user/System_infra/packages/db/test/contract/platform-api.test.ts`: accepted. The list `FUNCTIONS` has three names more. The clause `grantees` of the case "each exists once" gets a third answer, `erp_client`, for exactly `post_switch`, `post_expiry_put` and `post_network_note`; every other name is judged as before. Narrower, not looser.
- `/home/user/System_infra/docs/contracts/tenancy.md`: accepted. Clause 1.7 and three rows in section 3, which say what the functions do.

Both have their record line in `docs/DECISIONS.md`; the hashes there and in `tools/contract-frozen.json` are those of the files.

`packages/server/src` and `packages/server/test/connectors/send/moved-golden.json`: not changed, by the builder or by me.

Open points: `post_expiry_put` for two kinds in one transaction, in opposite orders by two callers, could wait in a ring. No planned caller does that: `withExpiry` (TPO1S12) commits one put at a time and should stay so.
Open points: row CF-TPO1-2 of `docs/THREAT_MODEL.md` says that the sweep empties what is due also when the entry is fresh. The sweep does not exist yet; the brief of TPO1S12 orders it that way, and its reviewer should check it.
For Fable: the lock order of `post_expiry_put` (`packages/db/migrations/platform/5805_post_expiries.sql`) together with the sweep, once TPO1S12 is built.
For Fable: `post_expiry_put` accepts the id of any tenant that exists, as `ads_alarm_note` does; the isolation inputs therefore swap only ids of another kind.
