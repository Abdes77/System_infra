# Review of TSEC1S04: every function with a fixed search path ends it with pg_temp and names its types with their schema

No changes needed.

I did not see the work being built. I read the brief, the diff `992afce..26c038d`, the rules in `packages/db/test/security/definer-rules.ts`, the creating migrations and the case of TSEC1S02, and ran every check of the gate myself.

## Frozen contract files changed by this step

- `docs/contracts/tenancy.md` (§3: the sentence on the search path and the schema-qualified types, plus the new sentence for every other function in either database; §9: the row of `withTempObjects`)
- `packages/db/test/contract/platform-api.test.ts` (§3: the pinned constant is now `'search_path=pg_catalog,platform,pg_temp'`)

Both changes are exactly what the brief names, and nothing else in either file changed. The §3 wording matches the brief word for word. The §9 row agrees with the comment of `withTempObjects` in `packages/db/src/testing.ts`. `docs/DECISIONS.md` ends with one `- CONTRACT` line per file, each with the hash that `tools/contract-frozen.json` holds, its clause, its reason and this report as the review. The rescue line stands exactly once, under `## Final build, track TSEC1` and above the two lines. `node tools/checks/frozen.mjs` exits 0 (52 files).

## What I checked and found right

- **Which functions.** I listed every non-system function from the catalog of `erp_dev`, `erp_test`, `erp_test_platform`, `erp_test_tenant` and `erp_test_tenant_b`. In scope are 23 in the platform database and 2 in a tenant database, and `0090` re-creates each of them. The six `pgboss` functions set no path and are not definer. No migration numbered above `0099` on this branch creates or replaces a function in scope (`tenant/0200` and `0201` only mention the word).
- **Each function beside its creating file, by eye and by a second method.** I read all 25 bodies beside `0002`, `0003`, `0005`, `0007` (platform) and `0001`, `0003` (tenant). I also compared the files word by word after applying the brief's rewrites to the old text (independent of check 3, which reads the catalog). The only differences are line breaks in argument lists and the place of the grant lines. Argument names, order, the default `p_remove … default false`, the column names of every `returns table`, `#variable_conflict use_variable`, `language`, and `security definer` (present on the 22 that had it, absent on `signup_insert`, `template_versions_guard` and `protect`) are unchanged.
- **Paths.** Platform: `pg_catalog, platform, pg_temp` on all 23. Tenant: `pg_catalog, pg_temp` on both.
- **Types.** No `::` without `pg_catalog.`, no declaration without a schema, no bare type word in arguments or results. `interval '…'` is `'…'::pg_catalog.interval` in both places; `::` binds tighter than `*` and `+`, so both expressions mean what they meant. The JSON word in `jsonb_typeof(…) <> 'boolean'` stays, as the brief says. The policy text of `tenant_fn.protect` casts to `pg_catalog.uuid` in both clauses.
- **Patterns.** `\d` became `[[:digit:]]` and `\.` became `[.]`; I confirmed on the server that the new patterns accept and refuse the same sample strings.
- **Grants.** The grant lines are those of `0003`, `0005` and `0007` (platform) and `0003` (tenant), by name, to the same roles. `signup_create_staff` is not in any grant to `erp_client`. No `drop`, `alter`, `revoke` or new grant.
- **A type name the rules miss.** I looked for name lookups that are not written as a type:
  - A one-argument call with no exact match (`jsonb_agg(k.key …)` in `tenant_runtime`) makes PostgreSQL ask whether the function name is a type. I planted temporary domains named `jsonb_agg` and `length` and called both: PostgreSQL 16 does not look in the temporary schema for this (the call stayed the function). No hole.
  - `collate "C"`, operators and function names are never looked up in the temporary schema.
  - Relations: every table is written with its schema; `pg_class` and `pg_namespace` in `purge_tenant` are found in `pg_catalog`, which is first in the path.
  - No `%type`, `%rowtype`, `regtype` or `regclass` text is resolved inside a body.
  I found none.
- **Behaviour unchanged for callers.** `create or replace` keeps owner and grants. `protect` prints `tenant.<table>` with the new path as with the old one. Policies made before `0090` are stored parsed and are equivalent.
- **Honest tests.** The two test edits are the two expectations the brief names; nothing was skipped, loosened or mocked. The specifying tests (`definer-temp-types.test.ts` with its registry, `packages/db/test/security/definer-*`) and `packages/db/src/testing.ts` are untouched.
- **Scope and copies.** The step's commit holds only owned paths, `autobuild/kpi.json`, `docs/KPI_LOG.md` and the builder's report. Nothing was copied from outside the repository and no package was added, so `THIRD_PARTY.md` needs no row.

## Commands run (all on the committed tree, no edits by me)

- Check 1, `pnpm db:migrate` with `--target test` and `--target split`: exit 0.
- Check 2 (paths end with `pg_temp` in five databases; at least 22 definer functions): exit 0.
- Check 3: `same bodies, signatures, owners and grants: 0 differences`, exit 0.
- Check 4, `pnpm test:contract …`: 14 files, 358 tests passed.
- Check 5 (the case alone, with its control), check 6 (`pnpm test:split …`), check 7 (the whole old `usage_add` put back: the case fails and names it), check 8 (thirteen planted breaches named; passes without them): each exit 0.
- Checks 9 to 12 and `node tools/checks/frozen.mjs`: each exit 0.
- `pnpm verify`: 358 files passed, 7 skipped; 10502 tests passed, 13 skipped; `verify: ok`.
- `K4_STEP=TSEC1S04 pnpm kpi:k4 --gate`: `0 failed of 5705 requests … jobs: 1711 events counted, 0 lost, 0 run twice; target met`, exit 0. This run wrote `autobuild/kpi.json` and added one row to `docs/KPI_LOG.md`; those are the only files I changed besides this report.
- No server and no scratch database is left behind.

## For the chain session

- T14R's `fx_rates_put` and `fx_rates_on` (`1400`, `1401`) still have the path `pg_catalog, platform`. They are not on this branch. When T14R and this track meet, the catalog test will name them; they need one more file in part 14's block (QSEC1.6). The builder's report says the same.
- The header comment of `packages/db/migrations/tenant/0090_functions_search_path_pg_temp.sql` describes the attack in general terms. Neither tenant function was open to it before (`purge_tenant` already had `pg_temp` last; `protect` is not definer and only its owner may run it). The file is defence in depth there, which the comment could say more plainly. I left it: changing it is a wording edit that would need the migrator's bookkeeping cleared in every local database.
- The §9 row of `withTempObjects` does not mention that the role `dispatch` has no platform connection. The helper's own comment does not either; no change made to the frozen file for it.
