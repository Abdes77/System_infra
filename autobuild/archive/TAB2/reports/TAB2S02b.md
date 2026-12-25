STATUS: DONE

`platform.experiment_totals` (migration 4310) and `tenant.experiment_totals` (migration 4311) exist with the same shape, the Drizzle definitions, the restore kind, the rights lists and the tests.

Verify: exit 0 in 1159 s

## Done when

1. Migrations and checks
   - `pnpm db:migrate && pnpm db:migrate --target test && pnpm db:migrate --target split`: exit 0, 2 + 2 + 3 files applied. The same three a second time: exit 0, `migrate: ok, 0 file(s) applied` three times.
   - `pnpm check:migrations`: `migrations ok: 154 migration files`.
   - `pnpm check:frozen`: `frozen ok: 53 frozen files match the manifest`.
2. `packages/db/test/experiment-totals.test.ts`, in the platform home and in every tenant database:
   - each of the 11 checks has at least one value; the test works out from the catalog that the value breaks only that check, then sees the insert refused under its name. The values at the limits are accepted for each app role;
   - columns (order, type, not null, default), key and checks equal the Drizzle definition, which is made into a temporary table so that PostgreSQL prints both; the two homes differ only by `tenant_id`;
   - 10,000 amounts of 17 digits, added in slices of 500, and their squares equal the `BigInt` sums; the same test shows that a float sum is wrong;
   - `erp_client` gets 42501 for select, insert, update and delete on the platform table and holds no right there;
   - another tenant reads nothing, updates and deletes 0 rows, and is refused a row that names the first tenant (new or moved);
   - `purge_tenant` removes the tenant's rows and leaves the other tenant's.
3. Tests
   - `pnpm test packages/db packages/server-admin/test/restore packages/server/test/isolation/tables.test.ts packages/server/test/isolation/client-role.test.ts`: `Test Files 125 passed (125)`, `Tests 3668 passed (3668)`.
   - `pnpm test:split packages/db/test/experiment-totals.test.ts`: `Test Files 1 passed (1)`, `Tests 24 passed (24)`.
4. `node tools/verify.mjs --only typecheck` (ok in 37.8 s), `--only lint` (ok in 3.5 s), `--only check` (ok in 63.2 s), each exit 0. Then one full `pnpm verify`: `VERIFY-END exit 0 in 1159 s`. No file outside `docs/` and `autobuild/` was changed after it started.

The index `(test_id, source)` is not needed, so there is none. Plan on 360,000 rows per home (500 tests, each with 12 goal keys, 5 stages, 4 versions and 3 sources), in a transaction that was rolled back, for the rows of one source of one test:

```
platform, erp_admin:
 Delete on experiment_totals (actual rows=0 loops=1)
   ->  Index Scan using experiment_totals_pkey on experiment_totals (actual rows=240 loops=1)
         Index Cond: ((test_id = '…250'::uuid) AND (source = 'ads'::text))
         Buffers: shared hit=20
 Execution Time: 0.275 ms
tenant, erp_client:
 Delete on experiment_totals (actual rows=0 loops=1)
   ->  Result, One-Time Filter on app.tenant_id
         ->  Index Scan using experiment_totals_pkey on experiment_totals (actual rows=240 loops=1)
               Index Cond: ((tenant_id = '…001'::uuid) AND (test_id = '…250'::uuid) AND (source = 'ads'::text))
               Buffers: shared hit=24
 Execution Time: 0.112 ms
```

Rule 14: nothing generic; nothing was searched or added.

Settled details:
- The check on `hits` is `hits between 0 and greatest(n, 0)`. With plain `hits between 0 and n` an `n` below 0 always breaks both checks, so no value could break only `n >= 0`. Together the two refuse exactly what the brief's two do. Recorded in `docs/DECISIONS.md`.
- `sum` and `squares` have a second check each, `< 'Infinity'::numeric`: PostgreSQL sorts NaN above Infinity, so it refuses both; `-Infinity` is refused by `>= 0`.
- `n`, `sum`, `squares` and `hits` have no default: a writer always names them. `updated_at` defaults to `now()`; no trigger moves it.

Deviations: none.

Skipped: none.

For later steps:
- Drizzle names: `experimentTotals` in `packages/db/src/schema/platform.ts` and in `packages/db/src/schema/tenant.ts`. `sum` and `squares` are strings there; `n`, `hits` and `seq` are `bigint` columns read as numbers.
- An update must set `updated_at` itself.
- The row factory `tenantRows.experiment_totals` (`packages/db/test/tenant-rows.ts`) gives a row of the source `units` with goal `booked_14d`.
- The tables do not know the endings `:uncut` and `:missing`, nor that the source `units` is the engine's own: TAB2S04b refuses those.
