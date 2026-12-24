No changes needed.

Frozen contract file changed by this step (independently reviewed here): `docs/contracts/tenancy.md`
(section 3, four rows added, no other row touched). Its sha256
`8399e423be2e6873595dbedc69fd4b2be415362fed21e8391ad2febe1b700a65` equals the record line in
`docs/DECISIONS.md` and `tools/contract-frozen.json`. Nothing under `packages/*/test/contract/**` changed.

## Read and compared

- `billing_notices_claim_region` against `billing_notices_claim` (0644) with `diff`. The only differences:
  the name and the added argument, the variable `v_regions` and its query, the tenant filter in `again`,
  the filter in `cand` (the model's `or` chain is in brackets, so the filter binds to all of it), and the
  grant's line breaks. Nothing after 0644 replaces the model. Known difference: a notice whose tenant row
  is gone is not claimed again; the contract row and `docs/DECISIONS.md` both say so.
- `sweep_region_tenants` against `sweep_tenants` (0090): same limit rule, status, order and paging. The
  served ids are read once into an array. A region without a row serves itself; `ca` serves nobody.
- `signup_set_region`: locks the signup row before it reads the status, as `provision_tenant` does; null,
  unknown, closed and served-by-another regions are refused; nothing is written before a refusal.
- All four `platform_api` functions: definer, `pg_temp` last, types qualified, revoked from public, granted
  by name. `platform.serving_region` is invoker, without a grant.
- What the client role gains (CF-2, CF-7, CF-8): the sweep and the claim answer a subset of what their models
  answer. New are the serving region of a tenant id, and moving an unprovisioned signup whose id is known to
  another open region. Row `CF-TS7B-1` states both; with only `eu` open the second has no effect today.
- `platform.regions`: no right for `erp_client`, SELECT only for `erp_admin`.
- Existing tenants take their region from `platform.databases` row `main`, which 0002 seeds as `eu`, so
  `eu` serves them. The hosted database was not looked at.
- The index file, the RUNBOOK recovery, the TypeScript wiring, the Drizzle table and the scratch helper
  match the brief. No duplicate implementation, stub or work of a later step found.
- The tests assert results and stored rows, run in a scratch database where they open a region, and loosen
  no existing test.

## Run by the reviewer (all exit 0)

- `pnpm db:migrate` twice (0 files applied both times: the files were already applied on this machine);
  `pnpm check:migrations`
- `pnpm test packages/db/test/regions/functions.test.ts` (20 passed)
- `pnpm test packages/server/test/isolation/regions.test.ts` (2 passed)
- `pnpm test` on `platform-api.test.ts` and `client-functions.test.ts` of `packages/server/test/isolation` (591 passed)
- `pnpm test packages/db/test/security` (88 passed); `pnpm test:contract packages/db/test/contract` (1520 passed)
- `node tools/verify.mjs --only typecheck` (answered from the cache), `--only lint`, `--only check`

Not run, as the brief says: the full `pnpm verify` and `pnpm kpi:k1 --gate`.
