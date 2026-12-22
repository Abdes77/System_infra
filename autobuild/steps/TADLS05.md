# TADLS05 · Accounts and pages

## Outcome

The wire lists the ad accounts a signed-in person can manage, reads one, and lists the Pages in whose name
that person may advertise.

## Read

- autobuild/steps/TADL-contract.md
- autobuild/SPEC.md: Q41.1006 (lines 119 to 135), Q41.1010 and Q41.1011 (183 to 193)
- docs/research/advertising-wire-linkedin.md: `listAccounts`, `getAccount`, `listIdentities`
- packages/ads-wire-linkedin/src: `restli.ts`, `request.ts`, `errors.ts`, `ids.ts`, `json.ts`, `adapter.ts`;
  the fixtures of the two account operations
- tools/checks/no-crm-code.mjs

## Owns

- packages/ads-wire-linkedin/src/accounts.ts, src/identities.ts, src/vendor/words.json; additions to
  `adapter.ts`, `notes.ts`, `ids.ts`
- packages/ads-wire-linkedin/test/fixtures/listIdentities/, test/accounts.test.ts, test/vendor-words.test.ts

## Do not change

- `src/wire.ts` (the contract; a mistake in it is a BLOCKED report), files of earlier steps beyond adding
  lines or a small additive change you name in the report, and everything outside contract section 2.
- `test/conformance.test.ts`, `test/fixtures.ts` and `test/operations.ts`: the harness that judges this step.

## Interfaces

Fixtures first for `listIdentities` (contract, section 5).

Review: open the vendor page named in each fixture and compare method, address, field names, enum words and success
status; list the pages opened in the review report under `Pages opened:`.

- `listAccounts`: `GET /rest/adAccounts?q=search`,
  `search=(type:(values:List(BUSINESS)),status:(values:List(ACTIVE,CANCELED)))`, `pageSize=100`, the cursor as
  `pageToken`; `metadata.nextPageToken` is `nextCursor`, absent, null or empty is null.
- `getAccount`: `GET /rest/adAccounts/{id}`. One function reads an account for both, and for
  `manager.findAccounts` (TADLS13): export it, and the request builder with it.
- Reading: `managerId` null; `timeZone` `'UTC'`; `cap` null; `usable` only for status `ACTIVE` without
  `RESTRICTED_HOLD` or `INTERNAL_HOLD` among the serving statuses; `payable` false with `BILLING_HOLD`, true
  with `RUNNABLE`, else null. An account without id, name or currency makes the answer class `unknown`:
  nothing is dropped silently.
- `listIdentities`: `GET /rest/organizationAcls?q=roleAssignee&state=APPROVED`, `count=100`, `start` from the cursor
  (digits only, else `TypeError`). Keeps `ADMINISTRATOR` and `DIRECT_SPONSORED_CONTENT_POSTER`; each organization once
  per answer; `kind: 'organization'`; `name` is the id. The next cursor comes from `nextStart` over the raw elements,
  before the roles are filtered (LinkedIn names no greatest `count`, so 100 rows are not promised; `WIRE_NOTES` says
  so). The organization is read from `organization` or `organizationTarget`, as `urn:li:organization:<id>` or in the
  older form, whose prefix (`urn:li:company:`) stands only in `src/vendor/words.json` under `legacyOrganizationPrefix`
  (no page shows it for page roles, question 15; it is read all the same). An entry of a brand page
  (`urn:li:organizationBrand:<id>`) is left out: we send `urn:li:organization` only, and `WIRE_NOTES` says so.
- `test/vendor-words.test.ts` proves for every entry of `words.json` that the check's word rule refuses its
  value and that a file of `src` uses `words.<key>`; it passes when the file does not exist.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures listAccounts getAccount listIdentities`, `words` and
  `notes listAccounts getAccount listIdentities` pass
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts accounts.test.ts vendor-words.test.ts` passes
- `node tools/checks/no-crm-code.mjs` passes, the check itself unchanged
- `node autobuild/steps/tadl-checks.mjs scope` and `contract` pass; the report has `Fixtures first:`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS05` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- Names of Pages (the answer has none); `manager.findAccounts` and page requests (TADLS13).
