# TADYS01 · Tables, fee table, permissions, feature key

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS01 > .tmp/run-TADYS01.out 2>&1 &   # log: .tmp/tady-TADYS01.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS01.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS01 packages/db/test/ads-funds-tables.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

The database holds what advertising money needs, nothing uses it yet, and nothing changes for people. The branch scan, the reading of
Stripe's pages and the check of the existing code are done (contract sections 1, 15, 16): do not repeat them. If you meet something in the code that contradicts the
contract, write it under `Contract:` in the report, with the correction, for the orchestrator.

Migration `4105_ads_funds.sql` (tenant) with the four tables of Q41.501 plus the columns of
contract section 0 item 8, the two partial unique indexes, the unique keys and indexes, checks on every enumerated column, on
`fee_bp`, on `period` (`^\d{4}-\d{2}(#[1-9]\d*)?$`), on `currency` (three capitals) and on the lengths of free text; `update` and `delete` on
`tenant.ads_funds` revoked from `erp_client, erp_admin` (as `0110_launch_staff_access.sql`), so rows are insert only and
`tenant_fn.purge_tenant` still removes them. Migration `4106_ads_fees.sql` (platform) with `platform.ads_fees` (no
right for `erp_client`), `platform_api.ads_fee_of(p_plan_key pg_catalog.text)` returning `pg_catalog.int4` by the recipe of
`docs/HOWTO.md` "How to add a definer function", and the permission grants written like migration 1205: `owner` gets
`advertising.read` and `advertising.money`, `support` gets `advertising.read`; running it twice changes nothing.

`docs/DECISIONS.md` gets a new last section `## Final build, track TADY` with the table of contract section 1 in short (need, what is used) and one line per item of contract section 0 (`- TADYS01: ...`).

## Read

- autobuild/SPEC.md: "Where the track starts", Q41.501, Q41.502, Q41.525
- autobuild/steps/TADY-contract.md sections 0, 1, 2, 4 (`FundingRow`), 6 (`ChargeRow`), 11 (refund rows), 16
- docs/HOWTO.md: "Add a migration", "Add a tenant table", "How to add a definer function", "Add a staff permission", "Add a feature key"
- packages/db/migrations/tenant/3720_schedule_settings.sql, 0110_launch_staff_access.sql; packages/db/migrations/platform/1205_fleet_staff_permissions.sql, 3791_module_setting_presets.sql
- packages/db/test/schedule-tables.test.ts (form of the test) and the `1205` cases at the end of packages/db/test/platform/staff-roles.test.ts

## Owns

- packages/db/migrations/tenant/4105_ads_funds.sql, packages/db/migrations/platform/4106_ads_fees.sql
- packages/db/src/schema/tenant.ts, schema/platform.ts, tenant-tables.ts (four lines, kind `keep`), contract.ts and platform-api.ts (`ads_fee_of(planKey: string): Promise<number | null>`)
- packages/db/test/ads-funds-tables.test.ts (new), tenant-rows.ts, client-role.extras.json, tenant-tables.test.ts (its two counts of `keep`, each + 4), platform/staff-roles.test.ts (a case for 4106)
- packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/client-functions.test.ts (verdict `CF-8`), docs/THREAT_MODEL.md (one row CF-8, TADYS01)
- packages/config/src/features.ts (key `advertising.funds`), packages/api-contract/test/contract.test.ts (its exact list of feature keys: the key and its place in the title), packages/server/src/testing.ts and packages/server/test/billing/support.ts (leave out keys that start with `advertising.`)
- packages/api-contract-admin/src/roles.ts, packages/api-contract-admin/test/contract.test.ts (the list of `support`), packages/i18n/locales/en.json (labels under `admin.permissions`), then `node packages/i18n/scripts/test-language.ts` for ar-XB.json
- docs/DECISIONS.md (the new section at the end)

## Do not change

`docs/contracts/**`, `packages/*/test/contract/**`: the spec expects no frozen clause to change. If one must, stop and report `STATUS: BLOCKED` with the clause.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Provides the tables, `platformApi().ads_fee_of`, the feature key and the two permission names. Labels, the same as track TADH
  writes: `advertising.read` "Read advertising" / "See the advertising of tenants: accounts, money and state."; `advertising.money`
  "Manage advertising money" / "Set fees and limits, correct a tenant's advertising funds and refund them."
- `ads_fee_of` names no tenant: K1's input is one text argument, like `module_setting_presets_of`.
- The columns `lease_until`, `synced_at`, `next_budget_minor`, `next_from`, `via`, `refund_minor`, `credit_minor` have a check each where a value is enumerated or a month; `next_budget_minor` and `next_from` are both null or both set.

## Done when

- `pnpm db:migrate` twice, `--target test` and `--target split` exit 0; `pnpm check:migrations` exits 0
- `packages/db/test/ads-funds-tables.test.ts` passes with `describe` titles `ads funds tables: checks`, `ads funds tables: unique keys`, `ads funds tables: insert only`, `ads fees`: bad values refused; the same `source_key` or a second open `first` refused in one tenant and allowed in another; a second `renewal` for a month refused unless the older is `void`; update and delete on `ads_funds` refused to both roles while `purge_tenant` empties it; `ads_fee_of` null, 0 and a value; `erp_client` cannot read `platform.ads_fees`
- the existing suites named in the gate pass: tenant tables, staff roles, security, client role, platform API, client functions, the contract of the staff API
- `packages/api-contract/test/contract.test.ts` and `tools/seed/platform.test.ts` pass (they pin the feature keys and the role rows); `node tools/checks/frozen.mjs` exits 0 and no file under `docs/contracts` changed
- docs/DECISIONS.md has the section with at least twenty `- TADYS01` lines; the report has `Contract:` (or "none")
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS01 packages/db/test/ads-funds-tables.test.ts` passes

## Out of scope

Any file under `packages/server/src/advertising/`; procedures; the use of the tables.

## Review

Check as someone who did not see the work: keys start with `tenant_id`, `tenant_fn.protect` on all four, no way to change a ledger row as an app role, `support` without `advertising.money`.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS01 | second look at the isolation of the four tables, the insert-only rights, `ads_fee_of` and the two staff permissions (independent review done on Opus at high) | git log --oneline --grep '^TADYS01' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS01:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
