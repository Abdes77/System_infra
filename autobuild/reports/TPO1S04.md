STATUS: DONE

Verify: exit 0

Full run on the finished work, with the machine to itself: `pnpm verify > .tmp/verify-TPO1S04.log`, last lines `Tests 119458 passed | 63 skipped (119521)`, `verify: ok in 3888.3 s`, `exit 0`. No test was skipped or loosened by this step.

Built: migrations 5800 (`post_switches`, `post_switch`), 5805 (`post_expiries`, `post_expiry_put`), 5806 (`post_networks`, `post_network_note`), their Drizzle tables, their methods in `platformApi()`, the two lines in `deleteTenant`, and the entries the brief lists.

## Done when

The first six items are cases of `packages/db/test/post-platform.test.ts` (27 passed, `pnpm vitest run packages/db/test/post-platform.test.ts`).

- All combinations of the three scopes, null tenant, null network and `facebok` are off; the refused rows: cases "post_switch: every combination of the three scopes, …" (8 combinations, with rows that are not off and without rows, for this and another tenant and network), "as erp_client: off for the one tenant …" and "takes its three scopes and refuses every other shape with 23514".
- 10:00 then 12:00, 12:00 then 10:00, twenty at once, each raises `rev`: cases "keeps the earlier time and raises rev with each put, per tenant and kind" and "twenty puts at once keep the earliest, and each raises rev" (20 different `rev`, in the order of `put_at`).
- Put, deleted, put; `put_at` from after the wait: case "a put after the entry was deleted: …" (the sweep's delete with the first `rev` and `put_at` moved back 6 minutes finds 0 rows), and six cases "a put that waited for …": a lock only, the sweep that raised the time, the sweep that deleted the entry, another put, a first put, a first put that is undone. I planted six faults in the function in the test database (no lock on the entry, no advisory lock, neither, `excluded.put_at`, `rev` from 1, no lock on the tenant): each made one to seven cases fail; the function was put back and the file passed.
- A put for a tenant that is being deleted leaves no row: case "leaves no row for a tenant deleted while it waits, and holds off a deletion that comes later" (`TENANT_NOT_FOUND`, 0 rows). It waits for the lock to be seen in `pg_blocking_pids` instead of sleeping.
- `erp_client` gets 42501 for the four verbs on the three tables, `erp_admin` for the three functions: cases of "the rights"; also the frozen case "each exists once" with `grantees` `erp_client`.
- Rows of scope `all` and `network:*`, and rows of `post_networks`, are written by tests in a rolled-back transaction only. After the full run `erp_test` holds 0 such rows in each table and 0 entries in `post_expiries`.
- The restore test knows the tables: `packages/server-admin/test/restore/outside.test.ts` passes. A deleted tenant leaves no row: `packages/server-admin/test/trials/lock-order.test.ts`, 'a deletion that waits for the tenant holds no other row of it', plants one row of each and expects none after.
- Isolation: `packages/server/test/isolation/platform-api.test.ts` (733 passed; swapped ids for `post_switch` and `post_expiry_put`, a case of its own for `post_network_note`) and `client-functions.test.ts` pass.

Changed frozen files: `/home/user/System_infra/packages/db/test/contract/platform-api.test.ts` (the list `FUNCTIONS`; the clause `grantees` of the case "each exists once", a third answer `erp_client` for exactly the three names) and `/home/user/System_infra/docs/contracts/tenancy.md` (three new rows in section 3; clause 1.7: `erp_admin` may execute every `platform_api` function except those granted to `erp_client` alone). Both have their record line in `docs/DECISIONS.md`, made with `pnpm contract:record`; `tools/contract-frozen.json` was rebuilt by it. `pnpm check` exits 0.

Deviations: `post_expiry_put` takes an advisory lock on tenant and kind, and the entry `for update`, before its upsert. `put_at` is still `clock_timestamp()` in the `do update`, as the brief says, but that alone fails when the waited-for entry was deleted or a first put was undone: PostgreSQL then inserts the values computed before the wait.
Deviations: the isolation world plants a switch (not off) for each tenant, but no entry in `post_expiries`; its fingerprint reads both tables. The sweep of TPO1S12 looks at every tenant's entries in the shared test database and would change a planted one beside the suite.
Deviations: `post_expiries` also has checks on a finite `due_at` and on `rev` (1 to 2^53 - 1), and an index on `due_at` for the sweep.

Skipped: none

Searched for existing code (rule 14): not applicable, the step is platform-specific.

Open points: the server's method `post_switch` answers off for anything but a clear `false`; a failed call still throws, and the reader of TPO1S10 has to treat that as off.
Open points: `ThreatRow` in `packages/server/test/isolation/client-functions.test.ts` still lacks `CF-TS6C-2` and `CF-TS6C-3`, which that file uses; it is older than this step, tests are not type-checked, and it was left as it is.
For Fable: the two locks in `post_expiry_put` (`packages/db/migrations/platform/5805_post_expiries.sql`): please confirm the order tenant, advisory lock, entry, and that neither the deletion of a tenant nor a sweep that changes only the entry can stand in a ring with it.
For Fable: row CF-TPO1-2 of `docs/THREAT_MODEL.md`: SQL run as `erp_client` can keep an entry fresh with repeated puts; TPO1S12 must still empty what is due then and only not raise the time.
For the live check: none
Plan changes needed: none
