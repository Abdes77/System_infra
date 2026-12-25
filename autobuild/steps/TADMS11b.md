# TADMS11b · The customer's data: procedures and tasks

- Mark: second free half (contract section 6, point 29). It uses TADH, which is in `main`, and nothing of TADS or TADY: no
  name, table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- Requirements: Q41.1265, Q41.1215. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1265 Q41.1215`.
- Beside: TADMS26b and TADMS20d (contract section 6, point 29)

## Outcome

An admin of the tenant sees what we know about the business, with its source, and completes it once; nobody else can, and what is
missing is one question and not ten.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.16 6.29
  6.33 8`
- with `req`: Q41.1265, Q41.1215
- `packages/server/src/advertising/managed/{details,trade-check,tasks,trades,request,members,links}.ts`; the needs of the screen:
  autobuild/steps/TADMS34.md (moved to TADU1)
- a pair of `main` as the pattern: `packages/api-contract/src/contract/connections.ts`,
  `packages/server/src/procedures/connections.ts`; `packages/server/src/tenant-admins.ts`; one matrix test in
  `packages/permissions/test/matrix/` and one file of `packages/server/test/isolation-inputs/`
- docs/HOWTO.md: "Set `effect` on a new procedure"

## Owns

- `packages/api-contract/src/contract/advertising/managed.ts`, `packages/server/src/procedures/advertising/managed.ts`, one line
  each in `packages/api-contract/src/contract/index.ts`, `packages/server/src/procedures/index.ts`
- `packages/server/src/advertising/managed/details.ts`,
  `packages/server/test/advertising/managed/{details,details-procedures}.test.ts`
- `packages/permissions/test/matrix/part-41.test.ts` (new here; TADS adds its rows to the same file at the merge),
  `packages/server/test/isolation-inputs/advertising-tadm.ts`, `packages/server/test/billing-stage/matrix.test.ts` (rows)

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
- `website` in `details.ts` asks `URL.canParse`: `new URL` in a `try` instead (contract section 4).
- Answers hold no trade number, no staff note and nothing of another tenant.
- **Router `advertising`, member `details`.** `main` has no key `advertising` yet; TADS adds `status`, `accounts` and others to
  the same object, and both sides stay at the merge. The handler gives `now` once, at its top (contract section 6, point 29);
  "wanted" platforms are those with a request that is not `refused` or `left`, and "an account exists" is a request that is
  `made`, `open` or `leaving`.
- **`details.get` is complete for the customer's screen in one call**, and this step fixes its types. Beside the data with their
  sources, the trades with labels and `missing`: `needs`, the open tenant tasks, oldest first, each with its code and text, the
  platform, **our** `accountId` of the request, the names of missing members, the platform's link (`links.ts`), the name of the
  Page asked for, since when, `lookedAt` and `nextLookAt` (null until TADMS16e fills them); `mayChange` (the caller is an admin),
  and when not, the names of the tenant's admins; `laterOnly`; `fixedForever`, the members a platform never lets us change (zone
  and currency at Google) with their platforms. The labels of the members stand in `en.json` since TADMS26a: read,
  tested against the list, not written here.

## Done when

- `details.test.ts`: a website whose host has an umlaut is taken, also after 10,000 calls in one process
- `details-procedures.test.ts`: read and change; each invalid member; `laterOnly`; the task appears, changes and ends
- `the customer's screen needs no second call`: the parts of TADMS34 as a table (part of the screen, member of the answer), each
  there and filled for a tenant with each of the needs; nothing needed: an empty list and no member missing
- the matrix: no grant, grant without admin, admin, API key, other tenant, feature off
- `attacks --step TADMS11b`, `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node autobuild/steps/tadm-checks.mjs
  apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/details-procedures.test.ts packages/server/test/advertising/managed/details.test.ts
  packages/permissions/test/matrix/part-41.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS11b`, `pnpm kpi:k1
  --gate`, `pnpm kpi:k2 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS11b` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS11b --report` when your work is joined. Only when you are
  told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS11b` yourself, last, and copy its
  line `Verify: exit 0 in <s> s`

## Out of scope

- The staff's `details.set` (TADMS26). The screen (TADU1). The button "I have done it": `advertising.details.lookAgain` (TADMS16e).

## Review

By an agent that did not see the work, on Opus at high effort. Call both as every kind of member. Look for a value of the customer
in an error, a task or an event. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS11a (review): a tenant that changes one part of an address that came from the legal entity makes the other parts missing. Let the form send the five address members together.
- TADMS11a (review): a short failure of Stripe looks like missing data and can put `advertiser_data`; the next read ends it. Do not send a message to the tenant on the first one.
- TADMS11a (review): the zone of the legal entity is not compared with a country the tenant saved; show it with its source, because Google's can never be changed.
- TADMS00: put the answer of `missingFor` into the task `advertiser_data` as it is; the names are those of the columns.
