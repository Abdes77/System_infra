# TADLS03 · Fixture format, harness, accounts and structure

## Outcome

The proof of the track exists before the code: a conformance test that runs every fixture against `wire`,
prints which operations are covered, and holds the rules every request must keep; and the fixtures of
accounts and structure, written from LinkedIn's pages by an agent that will not write the code. Operations without code are printed as missing and fail nothing until TADLS14.

## Read

- autobuild/steps/TADL-contract.md (sections 2 and 5 above all)
- docs/research/advertising-wire-linkedin.md: `## Common to every request`, `## Settled questions` and the
  sections of the five operations below; and the vendor's pages themselves (contract, section 2, says how):
  under `https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/`
  `create-and-manage-accounts`, `create-and-manage-campaign-groups`, `create-and-manage-campaigns`,
  `create-and-manage-creatives`, and `…/linkedin/shared/api-guide/concepts/error-handling`, each with
  `?view=li-lms-2026-11`
- autobuild/SPEC.md: Q41.1007 to Q41.1013 (lines 136 to 217), Q41.1026 (384 to 394)
- packages/ads-wire-linkedin/src/adapter.ts and src/wire.ts (the input and output types); test/operations.ts

## Owns

- packages/ads-wire-linkedin/test/conformance.test.ts, test/fixtures.ts (the reader),
  test/fixtures/context.json and test/fixtures/{listAccounts,getAccount,listObjects,getObject,findByMarker}/

## Do not change

- `src/**`, `test/operations.ts`, the tests of TADLS02; everything outside the package.

## Interfaces

Review: open the vendor page named in each fixture and compare method, address, field names, enum words and success
status; list the pages opened in the review report under `Pages opened:`.

The operations and cases (at least; one file each, tight):

- `listAccounts`: a request with a cursor; an answer with two accounts (one with `BILLING_HOLD`, one closed)
  and a next page; an error 401. `getAccount`: request, answer, an error 404 (class `notFound`).
- `listObjects`: a request for each kind, `ad_group` and `ad` with a parent, each with the status words of its own kind
  (the document's section `listObjects`); answers with a `DRAFT` campaign group and one that is `CANCELLED` (two L, question 20:
  `removed`), a LinkedIn campaign with both budgets and an end, a rejected creative; an error 429 with the text LinkedIn
  publishes (class `rate`) and one that names a day limit (class `quota`; no page shows such a text, so
  `confirmed: false`). `getObject`: a
  creative by its encoded URN with `fields`, its answer with `metadata`; `answer-not-found.json`, a 404
  that is `ok` with null; an error 403 with `BILLING_HOLD` (no page shows its text: `confirmed: false`).
- `findByMarker`: a request with a parent, a cursor and `sortOrder=DESCENDING` (question 5); an answer with one match,
  and one without a match that still has a next page; an error 5xx (`outcome: 'unknown'`).

`test/fixtures.ts` reads a fixture, merges `ctx` over `context.json`, turns `$base64` into bytes and
`body`/`bodyText` into a `WireResponse`. Later steps use it in their own tests.

`test/conformance.test.ts` runs what `wire.operations` and `wire.manager` hold, and walks the folders of
`test/fixtures`. The names an operation may have come from `test/operations.ts` (TADLS02), because `wire` is still
empty; the test holds no list of its own. It:

- runs each fixture of an operation that `wire` has: `build` gives the expected request (JSON bodies are
  compared as values, a `$base64` body as bytes), `parse` the expected answer;
- holds for every request, also those of fixtures whose operation has no code yet: `https`, a host of
  `wire.hosts`, no user, port or fragment; none of the headers `host`, `connection`, `transfer-encoding`,
  `upgrade`, `te`; a body of at most 262,144 bytes, or `maxRequestBytes`; `secrets` equal to the placeholders
  in the address and headers; no `{{secret:` in a body; for `api.linkedin.com` the headers of Q41.1007 and the path `/rest/`; for `www.linkedin.com` exactly the two
  headers `Authorization` and `Content-Type`;
- holds the members, page and day of every fixture; a folder whose name is not in `test/operations.ts` fails;
- prints a table (operation, build, answer, error, confirmed, code yes or no) and the line
  `KAD14 <n> of 28`, where n counts operations with code and all three kinds. Until TADLS14 a missing
  operation is a row, not a failure. No `skip`, `todo` or `only`.

Small examples in the test prove that the harness bites: a wrong expected value, a wrong header for each host, a wrong
byte, an unknown folder and a missing member each fail. No later step up to TADLS13 may edit the harness, so it must
already take every later case: bytes in inputs and requests, `bodyText`, `manager.<name>` folders, operations of `wire`
that have no fixture yet.

The spec's outline gives this step more fixtures; with them it would pass the spec's own limit of about 770 lines.
TADLS03b writes those of the two creates, TADLS09 those of Q41.1021.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures listAccounts getAccount listObjects getObject findByMarker` passes
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts` passes and prints the KAD14 line
- the report names under `Not confirmed:` each fixture with `confirmed: false`
- `node autobuild/steps/tadl-checks.mjs scope` and `contract` pass
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS03` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- Code in `src`; fixtures of the other operations (TADLS03b, TADLS05, TADLS07 to TADLS13).
