# TADSS05b · Platform tables: switches, exposure, breaker

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1117, Q41.1136, Q41.1137. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1117 Q41.1136
  Q41.1137`

## Outcome

The database can say whether a platform is stopped, sealed or in a breaker; it holds the ceiling on what all tenants together may
still spend; and it opens the breaker when failures pile up, without letting one tenant stop the others.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md lines 321 to 332 (4.9) and the rows `ads_exposure`, `ads_platforms` of section 7
- packages/db/migrations/platform/4115_ads_core.sql and packages/db/test/ads-due.test.ts (TADSS05a: style and lists)

## Owns

- packages/db/migrations/platform/4117_ads_platform_state.sql
- packages/db/test/ads-platform-state.test.ts
- the shared lists as in TADSS05a (packages/server/test/isolation/platform-api.test.ts among them), with one row `CF-8 (TADSS05b)`
  in docs/THREAT_MODEL.md

## Do not change

- 4115.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `platform.ads_platforms (platform)`, six platforms and `all`: `stopped_at`, `stopped_by`, `reason`, `sealed_at`, `breaker_until`,
  `breaker_reason`, `exposure_max_usd_cents` (only on `all`), `updated_at`. The seven rows are inserted by the migration, all values
  null: **no exposure ceiling, so no managed spending**. `platform.ads_exposure (tenant_id)`, `platform.ads_failures (id)` as
  Q41.1117.
- Rights as in TADSS05a: nothing for `erp_client`, the default ones for `erp_admin` (the spec's words would lock out
  `tenants.delete` and `ads:switch`); both tested.
- `ads_platform_state(platform, p_now)` → `stopped`, `sealed`, `breaker`, each true when the platform's row or `all` says so.
- `ads_exposure_put(tenant_id, usd_cents, exact default false)` → boolean. Locks the row `all` `for update`; false without a
  ceiling, or when the sum of the other tenants plus the new value would pass it; writes the higher of old and new. `exact` (differs
  from the spec, which gives no way to lower): writes the value as it is; a lower one is always written, whatever the ceiling. **The
  caller of `exact` holds the tenant's `ads_settings` row lock**, as the claim does, else a raise of the same moment would be lost:
  say so in the comment of the typed method.
- `ads_failure_note(platform, tenant_id, p_now)` → boolean "opened just now". `p_now` as in TADSS05a, by the same helper. Counts the
  10 minutes before `p_now`, at most 7 of each tenant; more than 20 sets `breaker_until` 60 minutes ahead. A row older than a day
  goes, at most 100 per call.
- `ads_breaker_open(platform, tenant_id, reason, p_now)` → boolean "opened just now": `breaker_until = 'infinity'`, until staff
  close it. Added by the plan: Q41.1137 lets an account over its limit open the breaker, and the spec names no function the client
  side could use. `reason` is a code; only `over_limit` is accepted.
- A closed or unknown tenant writes nothing. Deleting a tenant removes its rows of `ads_exposure` and `ads_failures`;
  `RESTORE_OUTSIDE` `keep` for both.
- `ads_platform_state` takes no tenant id and answers three booleans of no tenant: its entry in
  `packages/server/test/isolation-inputs/platform-api.ts` is in `ACROSS_TENANTS` with a case of its own that it writes nothing.
- The whole test file runs in one scratch database (contract section 4) with a committed ceiling and fifty real connections; no test
  holds a lock around the calls it races. The function computes the amount as a number of US cents it is given; it knows no
  currency.
- **`updated_at` of `ads_platforms` moves strictly forward at every write** (TADO compares milliseconds): the later of the time
  given and the old value + 1 ms, by a trigger, so that no writer can forget it. `ads_breaker_open` writes also when the breaker is
  open for ever already: it answers false, and `updated_at` moves.
- **`ads_exposure.budget_usd_cents bigint not null default 0`: a hint for the order of a stop, nothing else** (TADO).
  `ads_budget_note(tenant_id, usd_cents)` writes only that tenant's hint (a new row has exposure 0) and takes no lock on the row
  `all`. **It is never part of the sum, the ceiling or any answer of `ads_exposure_put`.** A tenant with connected accounts only has
  no exposure and would else be woken last (TADSS19b).
- Constraints as in TADSS05a. The `p_now` of every function here passes the clock check of TADSS05a; the time given to a direct
  write (`ads:switch`) is the database's.

## Done when

- both `db:migrate` commands run twice without a change
- `ads-platform-state.test.ts`: fifty tenants at a ceiling that fits seven of them: seven true, and the sum never passes it; the
  higher value stays; a hint of any size changes no answer of `ads_exposure_put`, and a call for one tenant writes no other; two
  writes of `ads_platforms` with one time differ in `updated_at`, a second trip of an open breaker too; `exact` lowers and never
  raises past the ceiling; no ceiling: false; one tenant with 1,000 failures does not open the breaker, three tenants with 7 each
  do; a breaker open for ever is not shortened; the client role is refused on the tables, the admin role is not
- `pnpm test packages/db packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/export-delete
  packages/server-admin/test/restore/outside.test.ts` passes
- `node autobuild/steps/tads-checks.mjs tests packages/db/test/ads-platform-state.test.ts
  packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts
  packages/server-admin/test/restore/outside.test.ts` passes, and so do the other commands of the plan for this step: `pnpm
  db:migrate`, `pnpm test packages/db packages/server-admin/test/export-delete`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS05b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS05b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Who sets the values: `tools/ads/platform-switch.mjs` (TADSS19b). Converting to US cents (TADSS15c).

## Review

By an agent that did not see the work, on Opus at high effort. Deadlocks between the row `all` and a tenant's row; a way for one
tenant to stop the others; a number that can end too low. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS05b | second look at `ads_exposure_put`, `ads_failure_note`, `ads_breaker_open`, `ads_platform_state` (limits over all tenants), and that the hint `budget_usd_cents` never counts as exposure (independent review done on Opus at high) | `git log --oneline --grep '^TADSS05b'` |
```
