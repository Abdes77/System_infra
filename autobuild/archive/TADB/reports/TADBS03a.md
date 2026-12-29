STATUS: DONE

# TADBS03a: Fixtures: format, loader, errors, accounts, structure, manager

Written: `packages/ads-wire-microsoft/test/fixtures.ts` (format, loader, compare functions), `test/fixtures.test.ts`,
167 fixture files for the eight operations, `test/fixtures/errors/cases.json` (58 cases), `changes/cases.json` (29),
`accountOf/cases.json` (26), `test/fixtures/CORRECTIONS.md` (head only), five lines in `docs/DECISIONS.md`.

## Done when

- `node autobuild/checks/tadb-checks.mjs fixtures listAccounts getAccount listObjects getObject findByMarker findTargets createAccount findAccounts`:
  `tadb fixtures ok`.
- `pnpm test packages/ads-wire-microsoft`: 4 files, 448 tests passed. `fixtures.test.ts` has a named proof for each kind the
  brief lists: wrong header, extra header, wrong body value, wrong secret, wrong account, wrong result, wrong vendor
  message, empty own message, missing throw, wrong `cause.code`; and that a right operation gives no problem.
- `Rule 14:` and `Unconfirmed:` stand below.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. `tadb-checks.mjs scope`, `wire`, `changed`: ok.
- Full `pnpm verify`, one run, no earlier red run:

Verify: exit 0
Verify time: 1273 s

## How the values were made and checked

- The expected values were written by hand into a scratch script that only writes the files (the pages with 100 rows are
  loops). Shapes come from the research document; the JSON templates were compared with copies of Microsoft's pages already
  in `.tmp/ms/`. Not compared again with its page: the answer half of `Customer/Signup`. No page was fetched and no platform called.
- A throwaway implementation of the eight operations, `faultOf`, `changeResult` and `accountOf` was written from the
  briefs, outside the repository, and run through `runFixtures` and the case loaders: all 281 tests passed. Six deliberate faults in it
  (extra header, a status, page size, the year 2050, a refusal code, `ParentCustomerId`) each made `runFixtures` fail. It has the same
  author as the fixtures, so it finds slips, not a wrong reading. That a red `runFixtures` turns the run red was shown
  only there; the repository's tests prove `fixtureProblems`, which `runFixtures` expects to be empty.

## For the next steps

- `fixtures.ts` also exports `fixtureProblems`, `shapeProblems`, `caseProblems` and `loadErrorCases`, `loadChangeCases`, `loadAccountCases`,
  which turn the three `cases.json` into real `WireResponse` and `WireRequest` values. `answerProblems(case.error, faultOf(case.response))` compares a single error.
- Values the briefs left open and the fixtures now fix (all in `docs/DECISIONS.md`): `field` of `unreadable`; the codes `missing_field`,
  `bad_marker`, `marker_missing`; dotted `field` for `advertiser.*`; no `maxResponseBytes` for `getObject`; a nested error that names nothing.
- No fixture covers the code for a null `managerId` or for an id that is not 1 to 19 digits: no brief names it, and TADBS04 writes that function.
- `secrets` is compared in order: `oauthAccessToken`, then `developerToken`.

Rule 14: no search was needed, the format is this package's own. Used: `isDeepStrictEqual` and `inspect` of `node:util` (they
decide and print every comparison) and Vitest, both installed. No package was added and no file copied.

Deviations:

- The loader is stricter than the brief: it refuses a file with a member the format does not know, `secrets` that differ
  from the placeholders, a `ctx` member equal to `BASE_CONTEXT`, `confirmed: false` without a `note`, and a missing message where
  Microsoft's answer has one. A refusal must also have class `invalid` and outcome `not_applied`, as the brief of TADBS04 says.
- `errors/cases.json` entries may have a `note`. The `request` of an `accountOf` case has `json`, or `body` as raw text for a body that cannot be read.
- `runFixtures` and the loaders take the folder as an optional last argument, so that the loader's own tests can use a temporary one.

Skipped: none.

Unconfirmed:

- `createAccount/build-country-without-states.json`: The address page requires a postal code, the account page only for Brazil and India. An empty one is sent as null.
- `createAccount/error-address-line.json`: This service gives no name with the code: 207 is an address line here, not "too many reports". The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `createAccount/error-front-server.json`: No page shows the body of an answer that never reached the service. The account may exist all the same.
- `createAccount/error-role-missing.json`: Two pages disagree on whether the Aggregator role is needed. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `findAccounts/answer-customer.json`: The page does not say whether a search by our CustomerId also returns the accounts of the customers under us.
- `findAccounts/build-customer-second-page.json`: The page does not say whether a search by our CustomerId also returns the accounts of the customers under us.
- `findAccounts/build-customer.json`: The page does not say whether a search by our CustomerId also returns the accounts of the customers under us.
- `findAccounts/error-list-null.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `findAccounts/error-not-authorized.json`: The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `findAccounts/error-null-entry.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `findByMarker/error-campaigns-null.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none"). "Not found" here would lead to a second campaign.
- `findByMarker/error-internal.json`: The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `findByMarker/error-null-ad.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `findTargets/error-fault.json`: Whatever came back, the answer is not_supported. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `getAccount/answer-pause-reason-as-text.json`: The JSON template shows PauseReason in quotes, the table calls it a number (unsignedByte). Both forms are read.
- `getAccount/error-not-authorized.json`: The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `getAccount/error-unknown-account.json`: The page does not say what an unknown id answers; the error page offers 106, 1001 and 210. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `getObject/answer-ad-group-not-found.json`: The page does not name the code that comes with an unknown id.
- `getObject/answer-ad-not-found.json`: The page does not name the code that comes with an unknown id.
- `getObject/answer-campaign-not-found.json`: The page does not name the code that comes with an unknown id.
- `getObject/answer-empty-list.json`: The page says that the list runs in step with the ids; our reading for a missing place is "not found". The page does not name the code that comes with an unknown id.
- `getObject/answer-keyword-not-found.json`: The page does not name the code that comes with an unknown id.
- `getObject/answer-null-without-error.json`: Our reading: nothing there and nothing refused is "not found". The page does not name the code that comes with an unknown id.
- `getObject/error-list-missing.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `getObject/error-list-null.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `getObject/error-unknown-parent.json`: The whole request is refused, there is no list: an error, not null. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `listAccounts/error-list-missing.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `listAccounts/error-list-null.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `listAccounts/error-not-authorized.json`: The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `listAccounts/error-null-entry.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `listAccounts/error-token-expired.json`: The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `listObjects/error-ad-groups-null.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `listObjects/error-ads-null.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `listObjects/error-campaigns-missing.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `listObjects/error-campaigns-null.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `listObjects/error-keywords-null.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `listObjects/error-not-authorized.json`: The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `listObjects/error-null-campaign.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none" (listObjects, "An empty list or none").
- `listObjects/error-partial.json`: The page names no PartialErrors for a list. Should one come, the list may be short: an error.
- `listObjects/error-too-many-calls.json`: The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `listObjects/error-unknown-campaign.json`: The page names no code. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `errors/cases.json`: 56 of 58 cases, all but the two "no fault". Open for nearly all: which HTTP status comes with which code. For the
  `AdCenter…Fault` kinds: known from msads 13.0.31 only. For unreadable bodies and a fault behind status 200: no page shows one. Each case has its note.
- `changes/cases.json`: the format has no `confirmed`, but the whole file rests on "Open: answer of a change", which is not confirmed.
