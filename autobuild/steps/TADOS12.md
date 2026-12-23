Mark: **after TADS, TADM (with TADH); what TSI1 and TADX bring is optional**. Needs `platformSide` of TADOS07; optional:
`platform.automations`, `automation_events`, `experiment_index`. Merged code wins over the names here and in the spec (contract
section 3).

# TADOS12 · Versions, tests, returns

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1945 Q41.1906 Q41.1941`
- After: TADOS08

## Outcome

The overview shows how many versions, tests and returns there are, in numbers from platform tables, and says "not known" where the
source is not in `main`.

## Read

- `autobuild/steps/TADO-contract.md`
- what TADOS01 wrote about TSI1, TSI3 and TADX in `docs/DECISIONS.md` and its report
- the merged migrations of the three tables, where they exist
- `packages/server-admin/src/advertising/read-tenant.ts`

## Owns

- `packages/server-admin/src/advertising/improve.ts`; one member in `platformSide` of `read-tenant.ts`
- `packages/server-admin/test/advertising/overview/improve.test.ts`

## Do not change

- Parts 43 and 44: only read.

## Interfaces and what is settled

- Provides `automationsOf(db, now)` and `testsOf(db, now)`, each the shape of Q41.1945 or `null`; `tests_running` per tenant in the
  page's query. TADOS13 puts them into the summary.
- No probing of the catalog at run time: a source that is not in `main` is a function that answers `null`, with a comment naming
  table and member, and a `Hand-over:` line. A source that is there and empty answers an empty list or zeros, never null.

## Done when

- for each source that is in `main`: counts by state and the returns of 30 days against hand-counted rows, two tenants apart, other
  kinds of test left out
- for each that is not: `null`, and `tests_running` null in every row; the report has its `Hand-over:` line
- the page still makes one platform query
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS12`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- Listing or steering versions and tests.

## Review

By an agent that did not see the work, on Opus at high. Is anything counted twice or for another kind, and can a missing source look
like zero? No full `pnpm verify` unless you changed product code.
