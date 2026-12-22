# TADSS25a · Shapes of the procedures

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Beside: every free step but one that edits packages/api-contract (none does).
- Requirements: Q41.1185, Q41.1187. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1185 Q41.1187`

## Outcome

The inputs and answers of the tenant and staff procedures exist as zod schemas and types, so that the report (TADSS25b) and the
procedures (TADSS25c, TADSS26) are written against one shape. No procedure is mounted: the feature keys are not in `main` yet.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/SPEC.md: the two tables of Q41.1185 and Q41.1187; docs/design/part-41.md lines 717 to 770
- packages/api-contract/src/schemas/schedule.ts, schemas/money.ts, schemas/index.ts (the pattern);
  packages/api-contract-admin/src/contract.ts lines 1 to 60

## Owns

- packages/api-contract/src/schemas/advertising.ts, one line in schemas/index.ts,
  packages/api-contract/test/advertising-schemas.test.ts
- packages/api-contract-admin/src/advertising/schemas.ts, packages/api-contract-admin/test/advertising-schemas.test.ts

## Do not change

- Both `contract.ts` files and `contract/index.ts`: a procedure without a handler or feature key fails the checks.
  `packages/api-contract-admin/src/index.ts` (TADH edits it; TADSS26 adds the export).
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Inputs are `z.strictObject`; amounts are safe integers >= 0 (a budget > 0); currency three capitals; days real days; `from <= to`
  and at most 400 days; ids uuids; external ids 1 to 200 characters without control characters; reasons 1 to 500.
- Names: `advertisingPlatformSchema` (five platforms and `amazon`), `advertisingReportRowSchema` with `AdvertisingReportRow` (the
  members of Q41.1186, costs nullable), `advertising<Procedure>InputSchema` and `…OutputSchema`; error codes as `z.enum` lists
  beside them.
- What the table shows as `| null` is nullable, nothing else is. No answer has a member for a platform's message: `needs` and
  `pausedBecause` are codes.
- Staff: `tenant.get` (state, budget, limits, accounts, months, needs, worst case), `setMode`, `stop`, `start`, `limits.*`,
  `plans.*` (the plan itself is `z.unknown()` with a size limit of 256 KiB: the kernel judges it), `changes.*` with a cursor.
  `error_message` of a change is in the staff answer only.

## Done when

- per schema a table of accepted and refused values, an unknown member refused
- the types compile against a hand-written example of each answer
- `pnpm test packages/api-contract packages/api-contract-admin` passes; `pnpm check` finds no new procedure
- `node autobuild/steps/tads-checks.mjs tests packages/api-contract/test/advertising-schemas.test.ts
  packages/api-contract-admin/test/advertising-schemas.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS25a` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Contract modules, handlers, permissions (TADSS25c, TADSS26); shapes of `accounts.request`, `overview` and other tracks.

## Review

By an agent that did not see the work, on Opus at high effort. Compare each member with the two tables; look for an answer that
could carry another tenant's data or a platform's words. A reviewer does not run the full `pnpm verify` (contract section 1).
