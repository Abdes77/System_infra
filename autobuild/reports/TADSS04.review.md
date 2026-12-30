# Review of TADSS04: Tables: mirror, found assets, figures, readings

No changes needed.

No code or test was changed, so the builder's full run still counts (`verified TADSS04`: ok). The only edit is the
"Fable owed" line at the end of `autobuild/FABLE_OWED.md`, as the brief asks. No frozen contract file changed. Nothing was
copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## What was checked

- **Columns, checks, indexes and rights** of 4113 and 4114 against the brief, Q41.1111, Q41.1115, Q41.1116 and design
  section 7: nothing missing, no column `platform` in `ads_objects`, counters are `integer`.
- **`WireObject` and `WireFigure`**: every member has a column but `WireObject.name`, which the guard does not use (it goes into
  `data`). I also read `GuardItem` and `LiveObject` on `origin/claude/final-build-tadk`: every member can be filled from the five
  tables and `ads_accounts`; the lists of `status`, `review` and `pausedBy` are the same, and `previousMaxMinor` is never null there,
  so `budget_since` and `budget_previous_max` set together fits.
- **Limits the builder chose**: the longest `plan_key` the kernel can make (keys up to 40, keyword up to 80 characters) is under
  300; `adContentHash` is SHA-256 in hex, as `content_hash` wants.
- **The checks the builder added** (`ads_assets_platform_id_state`, no defaults, `NaN`) against the briefs of TADSS09b, 10a, 13, 14,
  14b, 16, 17b and 22a: I found no write there that they would refuse.
- **Tenant isolation, on the catalog of `erp_test`**: one policy per table, for all commands and roles, with the tenant in both `using`
  and `with check`; `erp_client` and `erp_admin` hold exactly the named rights; no other role but the owner `erp_migrator` holds any.
  The step's test covers foreign reads, updates, planted rows, a moved `tenant_id` and an upsert on the key of a foreign row.
- **By hand as `erp_client`** (rolled back). Refused: `Infinity` leads, JSON `null` in `cursor`, `review_reasons` and `data`, a
  `ready` conversion turned into an ad.
- **Drizzle against SQL**, with a script of my own: all 38 checks have the same text; columns, order, types, `not null` and defaults
  are the same. Keys and indexes were compared by eye.
- **Honest tests**: refusals are compared by constraint name, and the catalog case fails for a check without a case.
  `base-tables.test.ts` and `tenant-tables.test.ts` are still exact comparisons; only names and counts were added.

## Commands run

- `pnpm db:migrate` and `pnpm db:migrate --target test`, twice each: `0 file(s) applied` every time.
- `tads-checks.mjs tests` with the two paths of the brief: 85 passed.
- `pnpm test packages/db`: 110 files, 3229 tests passed.
- `pnpm kpi:k1 --gate`: 0 leaks, 2558 cases, tenant tables covered 108 of 108.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `tads-checks.mjs` `free`, `scope`, `attacks --step TADSS04`, `owed TADSS04`, `verified TADSS04`: ok (no attack case names this step).
- Not run: the full `pnpm verify` (contract section 1), and the run with `ERP_TEST_ENV=split` the builder reports.

## For later steps

- **For TADSS14: one long text from outside must not fail a page.** The LinkedIn wire hands `finalUrl` on without a length limit, and
  the platform's review reasons come from outside too. `final_url` takes 1 to 8,192 characters (an empty text is refused) and
  `review_reasons` 64 KiB: the reader makes such a value null or shorter before it writes, or the mirror of that account stops.
- **For TADSS10a: any `platform_id` in `ads_assets` vouches for its id**, also in state `running`, where the database allows one.
  `sourcesOf` decides whether a `running` row counts.
- **For TADSS22a: `platform_leads` is rounded to four decimals** by the database (0.33335 becomes 0.3334), as the builder says.
