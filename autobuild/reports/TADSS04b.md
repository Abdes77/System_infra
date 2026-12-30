STATUS: DONE

# TADSS04b: tables for the platforms' fees and for the country of a place

Verify: exit 0 in 1507 s (GitHub, 731a4984f1824e99d9387f47630474922bc8c1c0, 15 jobs)

## Done when

- **Every check of `ads_platform_fee_days` with one row that breaks it; another tenant's rows**: `packages/db/test/ads-platform-fees.test.ts`, 30 tests, green. Among the 19 broken rows: one of the customer's two set alone (each way), above `fee_minor`, on a row `unassigned`, with `known` false, a customer's rate of 0. One test compares the cases with the catalog, so a check without a case turns it red. Tenant B sees, writes, takes over by an upsert and deletes nothing of tenant A, as `erp_client` and as `erp_admin`; `erp_admin` may not delete.
- **Each check of the new columns with one row that breaks it**: `country_fees_at` without a version, `percent_on_all_at` without `country_fees_at`, `port_owed` (six: a list, a text, no `what`, a `what` of null, an unknown one, over 2 KiB), `cap_reading` (three) in `ads-accounts-tables.test.ts`; `ads_assets.country` (five) and the reading `country` in `ads-objects-tables.test.ts`. They stand there because each of these files compares its cases with the checks of its tables in the catalog.
- **`pnpm test packages/db`**: exit 0, 229 files, 5559 tests.
- **Both `db:migrate` commands twice**: applied once, then "0 file(s) applied" each time. **`pnpm check:migrations`**: "migrations ok: 292 migration files".
- **`pnpm kpi:k1 --gate`**: exit 0, "0 leaks (4963 cases, 0 failed; tenant tables covered 172 of 172; ...)" (171 before).
- **The label of a place**: `owned.test.ts`, "keeps the label of a place word for word" (500 characters), "refuses a place whose label has ..." (501 characters, a lone surrogate, a NUL: `place_unclear`, no row, an existing row untouched). The two older cases, which cut and clean the label of another kind, are unchanged.
- **Export**: `export-secrets.test.ts` and `export-ads.test.ts` pass. With a planted fee the archive holds the day's spending and the customer's part, neither our rate nor our fee; the manifest names the four columns left out. `EXPORT_RULE` is unchanged.
- **Cleaning**: `keep.test.ts`: days 26 months old go, days 24 months old stay, and the border by one day; another tenant's stay; nothing is added to the money spent; a slice is shared with the figures; it waits for the lock of the account; the staff role is refused.
- **`linear.test.ts` and `locks.test.ts`** with the new table: green.
- **`node autobuild/steps/tads-checks.mjs tests`** with the four files of the brief and `accounts/rows.test.ts`: exit 0, 72 tests.
- **`node autobuild/steps/phases.mjs`**: typecheck, lint and check exit 0. **`scope`**, **`attacks --step TADSS04b`** ("asked for 0") and **`needs tadk tadh`**: exit 0.

Also run, all green, in all node projects: `packages/server/test/advertising` (65 files, 4442 tests); `packages/server/test/export` and `isolation/{client-role,client-functions,lifecycle,tenant-restore,dispatch-role,tables}`; `packages/server-admin/test/{lifecycle,restore,export-delete}`, `packages/server/test/jobs/accounts.test.ts` and `tools/kpi/test/fleet.test.ts` (56 files, 803 tests).

Rule 14: no search; the table, its checks and its cleaning are specific to this platform. Used from the repository: `tenant_fn.protect`, `lockAccounts`, `accountsIn`, the row factories, `createExportRunner`.

Provides: `noteAsset(tx, { ..., country?: string | null })`, `AdsSettings.countryFeesAt` and `.percentOnAllAt` (`string | null`, ISO in UTC) from `lockSettings(tx)`, `AdsAccountRow.capReading: unknown`, `clearOld` with `feeDays` in its audit, table `tenant.ads_platform_fee_days` (`adsPlatformFeeDays` in the schema), kind `country` of `ads_reads`

- `noteAsset` throws `ValidationError` with `{ path: 'label', code: 'place_unclear' }` for a place. The same key noted again without `country` sets it to null.
- A `country` that is not two capital letters is refused by the database (`ads_assets_country_check`), not with a code: TADSS09b has to bring the platform's word into that form first.
- **For TADSS22d**: "the whole day is replaced" by a `delete` outside `core/keep.ts` turns the test "core/keep.ts is the only file of the track that deletes" in `keep.test.ts` red. Either the statement lives in `keep.ts`, or that step decides about the test.

Deviations:

- The counts are those of the code in front of me: 89 keep in all, 84 beside the change log and the payments, 172 tables in K1. `tenant-tables.test.ts` has the two new titles.
- `packages/server/test/isolation/world.ts` is unchanged: no table `tenant.ads_*` has a row of its own there. K1 takes the rows of every tenant table from the factories in `tenant-rows.ts`, and the new table is among the 172 it covers.
- Outside "Owns", because an existing test asks for it: `accounts/rows.ts` reads `cap_reading` as `capReading: unknown` (`rows.test.ts` wants every column of the table), and `limits/split.test.ts` names the two new answers of `lockSettings`.
- The wider check of `ads_reads.kind` is added beside the old one, validated, the old one dropped, and then renamed to the old name, so that names in tests and in the schema stay.
- `clearOld` leaves a fee day whose account does not exist, as it does with a figure. Accounts are never deleted.
- `docs/ARCHITECTURE.md` got the row of the table, the new columns and the order of locks; two lines went into `docs/DECISIONS.md`.

Count baseline: written by hand from vitest's report for the ten test files whose names changed; 70 tests more. Names that are gone: the two titles with counts in `tenant-tables.test.ts`, and "of the cleaning: the settings, the accounts and their figures, changes, plans" in `locks.test.ts`, which now names the fee days. Eight of the 70 are the tables `automation_units` and `portal_links` in `isolation/tables.test.ts`: they came with `main` and were missing in the baseline.
Not changed there, found on the way: twelve other files of `packages/db/test` that came with `main` have no entry in the baseline, and two names of `accounts/rows.test.ts` hold a random id, so a whole comparison reports them as missing.

Skipped: none.

Size: about 275 lines of code with the migration + about 690 lines of tests

`autobuild/state.json` was already changed when the step began and was not touched. `autobuild/kpi.json` was written by the K1 measurement.
