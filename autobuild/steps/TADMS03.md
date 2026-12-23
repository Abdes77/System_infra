# TADMS03 · Tenant tables

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1201. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1201`.
- Beside: TADMS18a

## Outcome

The customer's data, the request for an account, the last look at an account's money and every deposit have tables of their own,
closed to other tenants, and the database itself refuses two open deposits for one account and a state that contradicts its columns.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 5 6.1 6.10
  6.14 6.17 6.18 8`
- docs/HOWTO.md: "Add a migration", "Add a tenant table"
- `packages/db/migrations/tenant/3740_integration_oauth.sql` (style) and `packages/db/test/oauth-tables.test.ts` (its test)
- `packages/db/src/tenant-tables.ts`, the block `keep`; `packages/db/src/schema/tenant.ts`, the last tables;
  `packages/db/test/tenant-rows.ts`, the last factories; `packages/db/test/client-role.extras.json`
- with `req`: Q41.1201, Q41.1220 (states and reasons), Q41.1234 (its columns), Q41.1240 (what the balances store), Q41.1242;
  docs/design/part-41.md section 7, row 4120

## Owns

- `packages/db/migrations/tenant/4120_ads_managed.sql`
- `packages/db/test/ads-managed-tables.test.ts`
- added lines: `packages/db/src/tenant-tables.ts`, `packages/db/src/schema/tenant.ts`, `packages/db/test/tenant-rows.ts`,
  `packages/db/test/client-role.extras.json`, `packages/db/test/tenant-tables.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Columns: Q41.1201 and design row 4120, the six columns of Q41.1234 included, **and every column of contract section 6, point 10**,
  each in the table named there. The comment of a column says who sets it and by which clock.
- **No reference to a table of another track**: `account_id` is a plain uuid, as `connection_id` is in 3740; the account's row comes
  later than the request. No foreign key, no function of 4110 to 4119. So the file works on a database without them and with them.
- Checks: the platform is one of `google`, `meta`, `microsoft`, `tiktok`, `linkedin`; the states of Q41.1220 (`waiting`, `ready`,
  `sending`, `unknown`, `made`, `open`, `refused`, `leaving`, `left`) and of the deposits; `reason` set exactly in `waiting`, with a
  format check only (`^[a-z][a-z0-9_]{0,39}$`), because the list is code; `marker` `^[a-z2-7]{12}$`; `sent_at` set in `sending` and
  `unknown` (it may stay set in later states; no check ties `sent_at`, `attempt`, `missing_reads` or `last_complete_at` to null or 0
  in another state: TADG2 counts with them while a request is `made`); a `sending` deposit has `request_id`, `sent_at` and
  `balance_minor`; `failed_how` exactly when `failed`; `ended_at` exactly in `done` and `failed`; `note` at most 500 characters; a
  `loss` has state `done`; `delta_minor <> 0`, and `moved_minor` null or with the same sign; currency three capitals; zones,
  countries and texts with length checks; jsonb at most 16 KiB and of the right kind.
- Checks for the Page: without `identity_id` every instant of a Page, `identity_signed_by` and `identity_lease_until` are null and
  `identity_state` is `none` with no `identity_proof`: the list of contract section 6, point 18, with its one exception
  `identity_changed_at` (no instant of one Page is ever read for another); `identity_signed_from` and `identity_signed_at` are null
  or set together, the first not later than the second.
- The unique indexes of Q41.1201 as written there; besides `(tenant_id, state, next_at)` on requests and deposits and `(tenant_id,
  account_id, sent_at)` on deposits.
- Every table: `tenant_fn.protect`, `TENANT_TABLES` with `keep`, a row factory. The app roles need no delete on `ads_deposits`:
  revoke it, and say it in `client-role.extras.json`.

## Done when

- both `db:migrate` commands run twice without a change
- `ads-managed-tables.test.ts`: one row per constraint, and one per column of the Page that is still set without `identity_id`
  (state and proof too; `identity_changed_at` alone may stand); every column of contract section 6, point 10 exists; two open
  deposits of one account refused, also from two connections at once; a second transaction id for one account refused; `protect`; no
  foreign key to any table
- `pnpm test packages/db` and `pnpm kpi:k1 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/db/test/ads-managed-tables.test.ts
  packages/db/test/tenant-tables.test.ts`, `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm test packages/db`, `pnpm kpi:k1
  --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS03`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS03` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The transitions of a request (TADMS13a), the platform tables (TADMS04, TADMS05a, TADMS05b), the rules of the proof (TADMS16b).

## Review

By an agent that did not see the work, on Opus at high effort. Look for a row the checks allow and the rules must never hold, for a
way to have two open deposits, and for one tenant's access to another's row. TADMS10 (Fable) looks at this file again. A reviewer
does not run the full `pnpm verify` (contract section 1).
