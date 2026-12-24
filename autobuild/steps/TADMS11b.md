# TADMS11b · The customer's data: procedures and tasks

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1265, Q41.1215. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1265 Q41.1215`.
- Beside: TADMS06b

## Outcome

An admin of the tenant sees what we know about the business, with its source, and completes it once; nobody else can, and what is
missing is one question and not ten.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.16 8`
- with `req`: Q41.1265, Q41.1215
- `packages/server/src/advertising/managed/{details,trade-check,tasks,trades}.ts`
- TADS's pair as the pattern: `packages/api-contract/src/contract/advertising/core.ts`,
  `packages/server/src/procedures/advertising/core.ts`, `packages/permissions/test/matrix/part-41.test.ts`,
  `packages/server/test/isolation-inputs/advertising-tads.ts`
- docs/HOWTO.md: "Set `effect` on a new procedure"

## Owns

- `packages/api-contract/src/contract/advertising/managed.ts`, `packages/server/src/procedures/advertising/managed.ts`, one line
  each in `packages/api-contract/src/contract/index.ts`, `packages/server/src/procedures/index.ts`
- `packages/server/src/advertising/managed/details.ts`, `packages/server/test/advertising/managed/details-procedures.test.ts`
- `packages/permissions/test/matrix/part-41.test.ts`, `packages/server/test/isolation-inputs/advertising-tadm.ts`,
  `packages/server/test/billing-stage/matrix.test.ts` (rows)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- The rows of the permission matrix first, from the spec and not from the contract.
- Admin means the grant `config.edit.workflows` **and** a place in `tenantAdmins(tenantId)` at the moment of the call. Feature
  `advertising.managed`; no API key.
- After `set`, and after every other change of the data: `advertiser_data` is put, changed or ended with the **names** of the
  missing members for the platforms that are wanted; after an account exists, the staff task `details_changed` and `laterOnly:
  true`.
- Answers hold no trade number, no staff note and nothing of another tenant.

## Done when

- `details-procedures.test.ts`: read and change; each invalid member; `laterOnly`; the task appears, changes and ends
- the matrix: no grant, grant without admin, admin, API key, other tenant, feature off
- `attacks --step TADMS11b`, `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/details-procedures.test.ts packages/server/test/advertising/managed/details.test.ts
  packages/permissions/test/matrix/part-41.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS11b`, `pnpm kpi:k1
  --gate`, `pnpm kpi:k2 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS11b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS11b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The staff's `details.set` (TADMS26). A screen: one line for `autobuild/UI_DEFERRED.md`.

## Review

By an agent that did not see the work, on Opus at high effort. Call both as every kind of member. Look for a value of the customer
in an error, a task or an event. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS11a (review): a tenant that changes one part of an address that came from the legal entity makes the other parts missing. Let the form send the five address members together.
- TADMS11a (review): a short failure of Stripe looks like missing data and can put `advertiser_data`; the next read ends it. Do not send a message to the tenant on the first one.
- TADMS11a (review): the zone of the legal entity is not compared with a country the tenant saved; show it with its source, because Google's can never be changed.
- TADMS00: put the answer of `missingFor` into the task `advertiser_data` as it is; the names are those of the columns.
