# TADLS12 · Results with hashing

## Outcome

The wire tells LinkedIn which leads became qualified or won. A person's plain e-mail address or phone number
never stands in a request or an error, and every result gets its own answer, also when LinkedIn refuses the
whole batch for one bad entry.

## Read

- autobuild/steps/TADL-contract.md
- autobuild/SPEC.md: Q41.1024 (lines 337 to 363), "Decisions taken by default" 5, 8, 9 and 10
- docs/research/advertising-wire-linkedin.md: `listConversions`, `createConversion`, `sendResults`, `## Settled questions`
- packages/ads-wire-linkedin/src: the helpers; `wire.ts` lines 283 to 305
- packages/records/src/rollup/match.ts lines 1 to 12 (how `@noble/hashes` is imported)

## Owns

- packages/ads-wire-linkedin/src/results.ts, src/hash.ts; additions to `adapter.ts`, `notes.ts`, `ids.ts`
- packages/ads-wire-linkedin/test/fixtures/{listConversions,createConversion,sendResults}/, test/results.test.ts,
  test/results-generated.test.ts, test/max-results.test.ts; the number in `src/constants.ts` and `test/surface.test.ts`;
  docs/DECISIONS.md (`- TADLS12:` lines)

## Do not change

- `src/wire.ts` (the contract; a mistake in it is a BLOCKED report), files of earlier steps beyond adding
  lines or a small additive change you name in the report, and everything outside contract section 2.
- `test/conformance.test.ts`, `test/fixtures.ts` and `test/operations.ts`: the harness that judges this step.

## Interfaces

Fixtures first for the three operations (contract, section 5).

Review: open the vendor page named in each fixture and compare method, address, field names, enum words and success
status; list the pages opened in the review report under `Pages opened:`.

This step is money or secret safety. Its review is by an agent that did not see the work, on `opus` at
`high` where a Fable review would stand (`autobuild/CHAIN.md`, "Fable reviews wait for the owner").
Your report has the line `Fable owed: TADLS12: second look at hashing and the proof that no plain personal data leaves`; the track session copies it to
`autobuild/FABLE_OWED.md`.

Rule 14: no new search. Use the rows for SHA-256 and the seeded generator of the table `## What this package reuses` in the
research document, and name the row under `Rule 14:` in your report.

- `listConversions`: `GET /rest/conversions?q=account` with the account; only rules whose method is `CONVERSIONS_API`
  (it is missing on rules of the website tag) **and** that are not `enabled: false`: the spec filters by method only,
  but LinkedIn refuses events to a disabled rule (question 23). The page has no paging: one request, `nextCursor`
  null, a cursor that is not null throws. `createConversion`:
  `POST /rest/conversions?autoAssociationType=ALL_CAMPAIGNS`, `account`, `name`, type `QUALIFIED_LEAD` (`qualified`)
  or `PURCHASE` (`won`), method `CONVERSIONS_API`, `attributionType` `LAST_TOUCH_BY_CAMPAIGN`, both attribution
  windows named (`postClickAttributionWindowSize` 90, `viewThroughAttributionWindowSize` 30; days from LinkedIn's
  list). Success is 201 with `x-restli-id`. `WIRE_NOTES` says that it covers only LinkedIn campaigns that exist at
  that moment (at most 200, active, paused or draft), and that LinkedIn may count `QUALIFIED_LEAD` only for LinkedIn
  campaigns with the optimisation `MAX_QUALIFIED_LEAD`, which ours do not use.
- `sendResults`: `POST /rest/conversionEvents`, `X-RestLi-Method: BATCH_CREATE`, `{"elements":[…]}`. Each element:
  `conversion` (`urn:lla:llaPartnerConversion:<id>`: `lla`, not `li`), `conversionHappenedAt` in epoch milliseconds,
  `eventId` the `key`, `conversionValue` (decimal text and currency) only when value and currency are both there,
  `user` with `userIds` (always there, `[]` when only the lead is known, else a 422) and, for `platformLeadId`, `lead`
  (`urn:li:leadGenFormResponse:<id>`). The value's digits: `ctx.currencyDigits` when the currency is `ctx.currency`;
  for another currency leave the value out and say so in `WIRE_NOTES` and `docs/DECISIONS.md` (the input does not give
  its digits).
- Hashes (`src/hash.ts`, lower-case hexadecimal): `SHA256_EMAIL` of the address in lower case without white space;
  `SHA256_PHONE` of the digits of the E.164 number without `+`. LinkedIn's own value: `16505551212` gives
  `e323ec626319ca94ee8bff2e4c87cf613be6ea19919ed1364124e16807ab3176`. A phone that is not E.164
  (`^\+[1-9][0-9]{6,14}$`) or an address without exactly one `@` is left out as if absent.
  `li_fat_id` is `LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID`. Other click ids are ignored.
- Refused by the wire itself, class `invalid`, `outcome` `not_applied`, not sent: older than 90 days before `ctx.now`
  (`too_old`), after `ctx.now` (`in_future`), no identifier left (`no_identifier`), kind `lost` (`not_supported`), a
  click or lead id outside `^[A-Za-z0-9._:-]{1,100}$` (`bad_identifier`; the pattern of Q41.1024 wins here over the
  general one for a lead's id). A phone alone counts as an identifier (question 21). One function decides this, for
  `build` and `parse`, so both always agree. When all are refused, `elements` is empty, and `parse` with an empty 200
  (or a 201) gives each its reason.
- `parse`: one entry per input, same order, `error` null when accepted. Success is **201**. A 200 with an empty body
  counts only when no entry was sent; any other 2xx with entries sent is class `unknown`: they may have arrived. A 400
  that names `batchIndex` gives that entry its `invalid`, and one message can name several entries (the index counts
  the entries **sent**), every other sent entry class `conflict`, code `batch_rejected`, `outcome: 'not_applied'`. An
  index outside the entries sent, or none (a 422, a disabled or deleted rule): the whole answer is the error. A 408 or
  5xx is one error with `outcome: 'unknown'`. The vendor's message can repeat what we sent: before it goes into an
  error, take out anything that looks like an e-mail address or a run of seven or more digits.
- More than `maxResults` results, or a `key` outside `^[A-Za-z0-9._:-]{1,100}$`, throws; the exception does not hold the value of
  an e-mail, phone or key. Consent has no field at LinkedIn: `WIRE_NOTES` says that TADC decides first.
- `test/results-generated.test.ts`: a seeded generator makes at least 2,000 results with odd addresses and numbers
  (spaces, upper case, plus signs, non-Latin letters). No request holds a plain address or number, in address, headers
  or body, plain, percent-encoded, JSON-escaped or in base64; nor does any error or exception.
- **`maxResults` is measured** (`autobuild/CHAIN_E.md`, difference 11, wins over the spec's 250):
  `test/max-results.test.ts` builds full entries (key, click id and lead id of 100 characters, a rule id of 30 digits,
  the greatest value, e-mail and phone), prints the bytes per entry and how many fit in 262,144 bytes, and holds
  `wire.maxResults` as the largest multiple of 50 that fits. The planner's estimate is 806 to 826 bytes an entry, so
  about 317 to 325 fit and the number becomes **300**; the test decides, not this estimate. Set it in
  `src/constants.ts` and in `test/surface.test.ts`; `WIRE_NOTES.sendResults` names the number and
  `test/max-results.test.ts`; a `- TADLS12:` line in `docs/DECISIONS.md` says why it differs from the spec.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures listConversions createConversion sendResults` and
  `notes listConversions createConversion sendResults` pass
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts results.test.ts results-generated.test.ts max-results.test.ts` passes, and prints
  `Plain personal data in a request: 0 of <n>`
- `node autobuild/steps/tadl-checks.mjs limit` passes
- `node autobuild/steps/tadl-checks.mjs scope` and `contract` pass; the report has `Fixtures first:`, `Fable owed:`, `Rule 14:`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS12` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- Consent and when to send (TADC); tying later LinkedIn campaigns to a rule.
