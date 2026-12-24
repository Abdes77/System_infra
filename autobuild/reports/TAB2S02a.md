STATUS: DONE

`platform.revenue_entries` and its three functions exist (migration `4312_revenue_entries.sql`), with the TypeScript wrappers, the Drizzle definition, the change in `deleteTenant` and the tests.

Verify: exit 0 in 1145 s

## Done when

1. Migrations and checks
   - `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm db:migrate --target split`: exit 0. The first run applied `platform/4312_revenue_entries.sql`; the second run of each printed `migrate: ok, 0 file(s) applied`.
   - `pnpm check:migrations`: `migrations ok: 147 migration files`.
   - `pnpm check:frozen`: `frozen ok: 53 frozen files match the manifest`.
2. `packages/db/test/revenue-entries.test.ts` passes and covers every case of the brief:
   - each malformed item alone among good ones (each of the ten keys missing and null, and 26 other faults) writes nothing;
   - 500 rows and 501; a repeated and a changed repeated row; three calls at once with the same rows in other orders;
   - a refund before and after its invoice's row, on a line without a row, and for a tenant that goes away while the call waits for its lock;
   - an unknown subscription; two signups of one tenant; a signup without a user; a tenant without a signup;
   - `erp_client` gets 42501 on the table and on both readers; `erp_admin` can update only `tenant_id` and `user_id`;
   - the Drizzle definition equals the catalog: it is made into a temporary table, and columns, key, checks and indexes are compared as PostgreSQL prints them.
3. `packages/server-admin/test/export-delete/export-delete.test.ts` has `a deleted company keeps what it paid`, and the race against the real `deleteTenant` with two connections in both orders.
   - Checked by breaking the code: without `for key share` three race cases fail; with the update placed before `delete from platform.tenants` the case "rows written while the company is being deleted" fails. Both were put back before the runs below.
4. `pnpm test packages/db packages/server-admin/test/restore packages/server-admin/test/export-delete packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/definer-temp-types.test.ts`: `Test Files 126 passed (126)`, `Tests 3730 passed (3730)`.
5. The three phases: `node tools/verify.mjs --only typecheck` (ok in 20.9 s), `--only lint` (ok in 3.3 s), `--only check` (ok in 59.9 s), each exit 0. Then one full `pnpm verify`: `VERIFY-END exit 0 in 1145 s`. No code was changed after it.

Frozen files changed: `packages/db/test/contract/platform-api.test.ts` (only the name `revenue_put` in `FUNCTIONS`, on the line that begins with `billing_set_past_due`). `tools/contract-frozen.json` was rebuilt by `pnpm contract:record`; the CONTRACT line is at the end of `docs/DECISIONS.md` and names `autobuild/reports/TAB2S10b.review.md`, which does not exist yet.

Ids from outside: every place where an id a caller sends enters SQL. All are bound parameters or `jsonb` values; there is no dynamic SQL.

| Function | Id | Where it goes |
| --- | --- | --- |
| `revenue_put` (`erp_client`, `erp_admin`) | `subscription` | `auth.subscription.stripe_subscription_id = …`, which decides the tenant. Any company's Stripe subscription id is trusted; the "CF-7 recommended" case shows it with B's id. Not stored. |
| | `invoice` | for a refund or dispute: `revenue_entries.source_id = …` with source `invoice`, whose tenant, user and signup time are copied. It wins over `subscription`. Not stored itself. |
| | `source_id`, `line` | stored as part of the key; `on conflict do nothing` |
| `revenue_of` (`erp_admin` only) | `p_user_ids`, `p_tenant_ids` | `user_id = any (…) or tenant_id = any (…)`, read only |
| `revenue_workspaces_of` (`erp_admin` only) | `p_user_ids` | `user_id = any (…)` in `platform.signups` and `platform.revenue_entries`, read only |
| `deleteTenant` (staff) | `tenantId` (checked to be a UUID) | `update platform.revenue_entries set tenant_id = null where tenant_id = …` |

`revenue_put` answers two counts only. With SQL as `erp_client` one could store rows for a company whose Stripe subscription id is known, and learn from `unknown` whether such an id exists; no stored row can be read or changed.

Rule 14: nothing generic; nothing was searched or added.

Settled details:
- `revenue_put` refuses three things beyond the brief's list: an `invoice` row whose `source_id` is not its `invoice`, an amount beyond 2^53 - 1, and a time without a zone (`Z` or an offset such as `+02:00` is needed).
- The readers answer more than 500 ids with `INVALID_BATCH`; no new error code.
- Rows are written invoices first, then by key, whatever order they are sent in. So a refund in the same call as its invoice finds it, and calls with the same rows do not deadlock. Of two rows with the same key in one call the first wins.
- A tenant without any signup (made by staff) gets a row with its `tenant_id` and no person.
- `revenue_of` answers the oldest payment first; `revenue_workspaces_of` answers by person, then time.

Deviations:
- `RESTORE_OUTSIDE` says "what a tenant paid …" instead of "what a company paid …": the check `no-crm-code` refuses the word "company" in a string there.
- The CF-1 case of `client-functions.test.ts` pins the functions `erp_client` may not run; it needed `revenue_of` and `revenue_workspaces_of` added. It is still an exact list.
- The world's subscription has no Stripe id, and giving it one could change the billing cases that use it. So the isolation input sends the id of the `auth.subscription` row, as `billing_event_once` does; the trusted case with B's real Stripe id is in "CF-7 recommended", rolled back.

Skipped: none.

For later steps:
- The types are exported by `@erp/db`: `RevenueRowInput`, `RevenueEntry`, `RevenueSource`, `RevenueWorkspace` (the answer of `revenue_workspaces_of`).
- `unknown` also counts an invoice row that is stored already when its company has been deleted since: the company is looked up before the key.
- `deleteTenant` changes `tenant_id` after its `delete from platform.tenants`; keep that order when TAB2S05e changes that function.
- `platform.signups` has no index on `user_id`, so `revenue_workspaces_of` reads that table through. Call it with many ids at once, not once per person.
- Not written here, because the brief does not name them: the rows for the three functions in `docs/THREAT_MODEL.md` (CF-7), `docs/contracts/tenancy.md` §3 and `docs/ARCHITECTURE.md`.
- The tenant export (`tenants.export`) does not contain these rows.
