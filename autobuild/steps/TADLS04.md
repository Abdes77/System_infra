# TADLS04 · Addresses, errors, `accountOf`

## Outcome

The helpers every operation uses exist once and are right: addresses that no id, name or cursor can
break out of; the credential named in one header and nowhere else; errors read into the contract's classes
without an exception; the account a request acts on, read back from the finished request, which the server
uses as its last check before money moves; amounts and names without rounding or cut characters.

## Read

- autobuild/steps/TADL-contract.md (section 4 is the interface)
- autobuild/SPEC.md: Q41.1007 to Q41.1009 (lines 136 to 180), Q41.1022 (310 to 314), Q41.1027 (395 to 397)
- docs/research/advertising-wire-linkedin.md: `## Common to every request`, `## Settled questions`
- packages/ads-wire-linkedin/src/wire.ts lines 1 to 80; test/fixtures.ts; the request fixtures

## Owns

- packages/ads-wire-linkedin/src/: `restli.ts`, `request.ts`, `ids.ts`, `json.ts`, `errors.ts`,
  `account-of.ts`, `amounts.ts`, `names.ts`, `days.ts`; `adapter.ts` (adds `accountOf`)
- packages/ads-wire-linkedin/test/: one test file per helper (`restli.test.ts`, `errors.test.ts`,
  `account-of.test.ts`, `amounts.test.ts`, `names.test.ts`; the small ones may share a file)

## Do not change

- `src/wire.ts` (the contract; a mistake in it is a BLOCKED report), files of earlier steps beyond adding
  lines or a small additive change you name in the report, and everything outside contract section 2.
- `test/conformance.test.ts`, `test/fixtures.ts` and `test/operations.ts`: the harness that judges this step.
- The fixtures of TADLS03, unless the vendor's page proves one wrong (`Fixtures changed:`).

## Interfaces

This step is money or secret safety. Its review is by an agent that did not see the work, on `opus` at
`high` where a Fable review would stand (`autobuild/CHAIN.md`, "Fable reviews wait for the owner").
Your report has the line `Fable owed: TADLS04: second look at the address helpers, the credential placeholder and accountOf`; the track session copies it to
`autobuild/FABLE_OWED.md`.

Rule 14: no new search. Use the rows for Rest.li addresses, decimal text and the seeded generator of the table `## What this package reuses` in the
research document, and name the row under `Rule 14:` in your report.

- **Addresses.** `encodeURIComponent` leaves `! ' ( ) *` plain; `value` encodes them too. A `string` in `path` is
  a literal of ours; every id, URN, text and cursor goes through `value`. The address starts with
  `https://api.linkedin.com/rest/`. Address over 8,000 bytes or query over 4,000: `TypeError`. A body over
  262,144 bytes: `TypeError`. Headers: `Authorization: Bearer {{secret:oauthAccessToken}}`,
  `LinkedIn-Version: 202611`, `X-Restli-Protocol-Version: 2.0.0`, with a body
  `Content-Type: application/json`, `X-RestLi-Method` when given. `secrets` `['oauthAccessToken']`. A `{{` in a
  value never stands in the address (it is encoded), and `{{secret:` anywhere in a body text makes
  `restRequest` throw: nothing may read our input as a placeholder.
- **Errors**: the table of Q41.1008, row by row, `BILLING_HOLD` before the status rows. Departs from it in one row
  (question 22): **408 is `transient` with `outcome: 'unknown'`**, because after a timeout the change may have
  happened and the contract allows `not_applied` only "when the platform certainly did nothing"; 412 stays `invalid`.
  The status comes first (contract 14.2): a 4xx or 5xx with an **empty** body keeps its status's class, with the
  status as code and a message of ours; a body that is there but is not JSON stays class `unknown`, as in the spec's
  table. `field` is `inputPath.fieldPath` or `inputPath.parameterPath` of the first entry of
  `errorDetails.inputErrors`, else of `conditionalInputErrors`; many answers have neither `code` nor `errorDetails`.
  The 401 texts that mean `permission`: "Member is not authorized to …" and "The member doesn't have lead access
  permission.". `code` is the answer's `code`, else `serviceErrorCode`, else the status, as text, at most 100
  characters. `message` without control characters, at most 1,000 characters, never cut inside a surrogate pair.
  `retry-after` in seconds or as a date (against `ctx.now`; no page names this header, so nothing depends on it); for
  `quota` the time from `ctx.now` to the next midnight UTC; else null. `outcome` is `unknown` for `transient` and
  `unknown`, else `not_applied`. An answer of 1xx, 3xx or an unexpected 2xx is class `unknown`, code `unreadable`.
  `createdId`: 2xx without `x-restli-id`, or with one of another form, is class `unknown`. Messages of `unreadable`
  are literals of ours: a `JSON.parse` exception quotes its input, so its text is never used (a test puts an address
  into a broken body and finds it in no error). The id may come plain or encoded, as a number or as a URN.
- **`accountOf`** reads only the request: the path `/rest/adAccounts/<id>`; the query members `accounts`,
  `account`, `owner` (plain and encoded, inside `List(…)` and `(sponsoredAccount:…)`); in a JSON body
  `account`, `owner`, `dscAdAccount`, `associatedAccount` at any depth. An `owner` or `account` that is an
  organization is no account. Several mentions of one id are fine; two different ids throw. A request to
  `www.linkedin.com` gives null. A body that is not JSON gives what the address says.
  Do not use the input or `ctx`: the function has neither.
- **`test/account-of.test.ts`** walks every request fixture on disk, now and later: the account is
  `ctx.accountId`, `input.accountId` for `manager.closeAccount`, null for the nine operations Q41.1009 names, whatever fixtures come later. It
  also changes each request to name a second account (path against body, query, a nested body member) and
  expects an exception.
- **`nextStart`** (contract, section 4): a table test with a full page, a short one, an empty one, a server that
  allows less than we asked (50 rows, `paging.count` 50), a `next` link on a short page, a `total` above the rows
  read, and no `paging`.
- **Amounts**: whole minor units inside the safe range; `decimalText(1250, 2)` is `12.50`, `(1250, 0)` is
  `1250`, `(5, 3)` is `0.005`. Reading takes the source text; `minorExact('12.505', 2)` is null, `minorUp` gives
  1251. Exponents, signs where none may be and more than 30 digits are refused; no floating arithmetic.
- **Names**: at most 200 bytes of UTF-8 with the marker; cut before ` [<marker>]`, never inside a character
  (also not inside a surrogate pair); a name that does not end with its marker throws.

## Done when

- `node autobuild/steps/tadl-checks.mjs tests restli.test.ts errors.test.ts account-of.test.ts amounts.test.ts names.test.ts` passes
- a table test holds every status row of the errors, also 408, 412, 413 and 503 with an empty body, and a 400 whose
  body is not JSON
- a table test shows that ids, URNs, texts and cursors holding `/`, `?`, `#`, `&`, `,`, `)`, `%`, `..`, a line
  break, `{{secret:x}}` and non-Latin letters stay inside their value
- `node autobuild/steps/tadl-checks.mjs scope` and `contract` pass
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report has the `Fable owed:` and `Rule 14:` lines
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS04` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- Any operation; the 5,000 generated answers (TADLS14), although `parsing` must already hold them.
