# TAB1S09: review

No fault found in the code. Missing tests for calls at once added; no source file changed.

## Found

1. **Low, repaired: nothing proved that calls at once do not hang on the shared platform pool** (the point the brief added for the reviewer). Reading the code shows no such place, see "Checked". Added to `packages/server-admin/test/experiments/procedures.test.ts`:
   - "answers 8 calls of each kind at once", for each home: 8 `create`, `start` and `setShares`; 8 staff members with `get`, `events` and `list` together (each of a tenant's reads with its own first record of the day); 8 `stop` of one test, of which one ends it and seven are `CONFLICT`.
   - "takes 8 calls for one tenant at once, and says what the row says", for `switch`.

   With a second connection asked for inside `movePlatform` as a trial, the three cases ran into their time limit; the source was put back unchanged. In that trial the tenant and `switch` cases failed because the platform case had already used up the pool, so for those two it is no proof of its own.
2. **Low, not changed: a tenant's move and its staff audit row are not one transaction.** They are in two databases. When the staff audit cannot be written after the move, the answer is 500 and the move stands; the tenant's own audit row names the staff member. For `stop` the reason is lost then, because it stands in the staff audit alone and a second `stop` is `wrong_state`. The brief orders this form.

## Checked

- **The pool:** `movePlatform` and `switch` do everything on their own `tx` (store, second read, audit row). In `noteStaffRead` the transaction of the staff audit uses its `tx` only. The change in the tenant asks for a platform connection (`notify` reads `tenant_runtime`), but it holds one of the tenant pool, which is another pool, and no platform transaction here waits for a tenant connection, so there is no circle.
- **The record before the read:** `list` with a tenant, `get` and `events` all go through `lookInto`; ids and cursor are refused before it. A failing record answers 500 and nothing of the test.
- **Tenant boundary:** each tenant query names `tenant_id` and runs in `getTenantDb`; a test of another tenant or home is `NOT_FOUND`. The list over all tenants reads `platform.experiment_index` alone.
- **SQL:** all values are parameters; the names put into `pageOf` are constants of the file. Order and cursor use the same pair (time, id), to the microsecond.
- **Moves:** `rev` reaches both stores; the `rev` answered comes from the same transaction or from the change itself; `start` answers `rev + 1`, which holds because a start is made on exactly that `rev`.
- **The switch:** the tenant's row is locked before the switch row, in the same order as the deletion; scope and reason are checked as the constraints of 4300 check them.
- **Permissions and audit:** three procedures need `experiments.read`, five `experiments.manage`; 4302 writes only the row `support`; the three reads are read-only procedures; `versions` and `goals` are redacted.
- **Deviations of the builder** are sound: `scope: 'index'` for the index row, the case for `all` in a transaction that is rolled back (`kind` and `tenant` are asked through `platformApi('client')`), and `setTenantShares` answering `rev`.
- **Changed lists in tests** (`gate`, `no-record-data`, `staff-roles`, `seed/platform`, `contract`) only grew; nothing was loosened.
- **Duplicates, copied files, secrets, frozen files:** existing cursor, id and refusal functions are used; nothing copied, no secret, no frozen contract file changed.
- `grep -rn "Manage alerts" e2e apps packages/blocks-staff` finds only the built `apps/client/dist/locales/en.json`.

## Ran

- `pnpm db:migrate` for dev, test and split: 0 files to apply.
- The step's `pnpm test` command: exit 0, 26 files, 859 tests.
- `procedures.test.ts` with `ERP_TEST_ENV=split`: exit 0, 29 tests. An earlier run of the same printed "close timed out", as the builder's report says.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify`. `TAB1-common.md` leaves it to the next step's run for a reviewer.
