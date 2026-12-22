# TADLS13 · Manager operations

## Outcome

The wire can open an ad account for a customer who has none, find it again, ask a Page's owner for the right
to advertise in its name, see whether the right was given, and close the account.

## Read

- autobuild/steps/TADL-contract.md
- autobuild/SPEC.md: Q41.1025 (lines 364 to 381), "Decisions taken by default" 3 and 12
- docs/research/advertising-wire-linkedin.md: the five `manager.…` sections, `## Settled questions`
- packages/ads-wire-linkedin/src: the helpers, `accounts.ts`, `identities.ts`; `wire.ts` lines 404 to 441

## Owns

- packages/ads-wire-linkedin/src/manager.ts; additions to `adapter.ts`, `notes.ts`, `ids.ts`, `identities.ts` (export what is shared)
- packages/ads-wire-linkedin/test/fixtures/manager.{createAccount,findAccounts,requestIdentity,identityState,closeAccount}/,
  test/manager.test.ts

## Do not change

- `src/wire.ts` (the contract; a mistake in it is a BLOCKED report), files of earlier steps beyond adding
  lines or a small additive change you name in the report, and everything outside contract section 2.
- `test/conformance.test.ts`, `test/fixtures.ts` and `test/operations.ts`: the harness that judges this step.

## Interfaces

Fixtures first for the five operations (contract, section 5).

Review: open the vendor page named in each fixture and compare method, address, field names, enum words and success
status; list the pages opened in the review report under `Pages opened:`.

LinkedIn has no manager account: for these operations **`ctx.accountId` is the id of our member who signed in**
(`^[A-Za-z0-9_-]{1,64}$`), and `accountOf` is null except for `closeAccount`.

- `createAccount`: `POST /rest/adAccounts` with `name` (through `fitName`), `currency` (one of LinkedIn's 31, listed
  by TADLS01, else `TypeError`), `type: 'BUSINESS'` and, when `identityId` is given, `reference` (the organization's
  URN). No `test` member. Time zone, country, address, trade and `billingId` are left out, also when `billingId` is
  not null; `WIRE_NOTES` lists them, and that LinkedIn bills an account in BRL in USD (question 10 has the 31
  currencies). The answer's id comes from `x-restli-id` of a 201, as `accountId`; no page names the status of a single
  create: `confirmed: false`.
- `findAccounts`: the request and the reading of `listAccounts` (`src/accounts.ts`; do not write it twice); with a
  marker `parse` keeps the names that end with ` [<marker>]` and passes the cursor on, also from an empty page.
- `requestIdentity`:
  `PUT /rest/organizationAcls/(organization:<encoded URN>,role:DIRECT_SPONSORED_CONTENT_POSTER,roleAssignee:<encoded member URN>)`
  with the same key fields and state `REQUESTED` in the body, as the page shows, for the member itself. The key is
  written with `record`. Only 204 is `ok`. `WIRE_NOTES` says that this page answers 401 "Malformed requests" for wrong
  fields too (the table of errors keeps it `auth`), and that a second request is not described.
- `identityState`: `GET /rest/organizationAcls?q=roleAssignee&role=DIRECT_SPONSORED_CONTENT_POSTER`, `count=500`,
  `start=0`, without a state filter. `APPROVED` is `granted`, `REQUESTED` `pending`, everything else `none`; several
  rows for the page: the best one counts. When the page is missing from a **full** answer, class `unknown`, code
  `truncated`, never `none`. Full is when `nextStart` is not null, not only at 500 rows: 500 is a guess, LinkedIn may
  allow less (tests with 500 rows, with 100 rows and `paging.count` 100, and with a `next` link); `confirmed: false`.
  Both URN forms of an organization are read (`src/identities.ts`).
- `closeAccount`: `PARTIAL_UPDATE` of `/rest/adAccounts/{input.accountId}` to status `PENDING_DELETION`; only 204 is `ok`.
  `WIRE_NOTES` says that only the billing admin may do it.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures manager.createAccount manager.findAccounts manager.requestIdentity manager.identityState manager.closeAccount` passes
- `node autobuild/steps/tadl-checks.mjs notes manager.createAccount manager.findAccounts manager.requestIdentity manager.identityState manager.closeAccount` passes
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts manager.test.ts account-of.test.ts` passes
- `node autobuild/steps/tadl-checks.mjs scope` and `contract` pass; the report has `Fixtures first:`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS13` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- Payment methods and invoicing (LinkedIn has no call); who the member is and where the token is kept (TADH, TADM).
