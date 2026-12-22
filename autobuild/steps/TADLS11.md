# TADLS11 · Lead forms, leads, notification

## Outcome

The wire creates and lists lead forms, reads the leads people sent, and checks and reads LinkedIn's
notification that a lead arrived. A forged notification is refused.

## Read

- autobuild/steps/TADL-contract.md
- autobuild/SPEC.md: Q41.1023 (lines 317 to 336), Q41.1022 (310 to 314), Q41.1006 (119 to 135), "Decisions taken by default" 11
- docs/research/advertising-wire-linkedin.md: `listLeadForms`, `createLeadForm`, `listLeads`, `leadHook`, `## Settled questions`
- packages/ads-wire-linkedin/src: the helpers; `wire.ts` lines 255 to 282 and 442 to 450
- packages/records/src/rollup/match.ts lines 1 to 12 (how `@noble/hashes` is imported)

## Owns

- packages/ads-wire-linkedin/src/leads.ts, src/lead-hook.ts, src/vendor/form-labels.json; additions to
  `adapter.ts`, `notes.ts`, `ids.ts`, `vendor/words.json`
- packages/ads-wire-linkedin/test/fixtures/{listLeadForms,createLeadForm,listLeads}/, test/leads.test.ts, test/lead-hook.test.ts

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
Your report has the line `Fable owed: TADLS11: second look at the signature check of leadHook and the reading of leads (secrets, personal data)`; the track session copies it to
`autobuild/FABLE_OWED.md`.

Rule 14: no new search. Use the rows for HMAC and constant-time comparison of the table `## What this package reuses` in the
research document, and name the row under `Rule 14:` in your report.

- `listLeadForms`: `GET /rest/leadForms?q=owner`, `owner=(sponsoredAccount:<encoded URN>)`, `count=100`, `start` from the
  cursor; `active` is state `PUBLISHED`. A form's `id` is a JSON number that can pass the safe range
  (`6755260984438374400`): it must come out digit for digit; that answer
  fixture uses `bodyText`.
- `createLeadForm`: `POST /rest/leadForms`: `owner` with `sponsoredAccount`, `name` (through
  `fitName`), state `PUBLISHED`, `creationLocale`
  `en_US` (as country and language), `hiddenFields: []`, and in `content` the headline, description, questions,
  `legalInfo.privacyPolicyUrl` and `postSubmissionInfo` with `thankYouUrl` and the label `VISIT_COMPANY_WEBSITE`; texts
  as `localized` with `en_US`. If TADLS01 found that a form cannot be created `PUBLISHED`, send `DRAFT`, say so in
  `WIRE_NOTES.createLeadForm` and in the report as a gap in the contract; that is not BLOCKED.
  `full_name` is `FIRST_NAME` and `LAST_NAME`; `email`, `phone`, `postal_code`, `city` are LinkedIn's own fields;
  `message` is a text question. English labels stand in `src/vendor/form-labels.json`. `notify` not null, no field,
  or a field twice throws. The id comes from `x-restli-id`.
- `listLeads`: `GET /rest/leadFormResponses?q=owner`, the owner as above, `leadType=(leadType:SPONSORED)`,
  `submittedAtTimeRange` from `from` to `ctx.now` in epoch milliseconds, `count=100`, `start` from the cursor. `from` after
  `ctx.now` throws. `formId` is filtered in `parse` (LinkedIn asks for form and version), so a page may be empty and
  still have a `nextCursor`. `formId` from `urn:li:versionedLeadGenForm:(urn:li:leadGenForm:<id>,<version>)`;
  `adGroupId` the LinkedIn campaign of the sponsored metadata; `campaignId` null; `adId` the associated creative;
  `clickId` null; `test` from `testLead`; `at` as ISO text. A field is one of our words where the answer or the
  known question says which, else `question_<id>`; first and last name are joined into `full_name`. A choice
  question gives its option ids as text, joined by a comma.
- A 401 at these endpoints that says the member is not authorized or lacks lead access is `permission` (TADLS04).
- `leadHook.verify`: the header `x-li-signature` equals the lower-case hexadecimal HMAC-SHA256, with the secret, of the
  bytes `hmacsha256=` followed by the raw body. Header names arrive lower-case; accept another case too. Constant
  time; a missing header, a wrong length, characters that are not hexadecimal or an empty secret is false. Never throws.
- `leadHook.read`: `routeKind: 'account'`, `routeId` the number of `owner.sponsoredAccount`, the lead's id. A `DELETED`
  action gives an entry without lead ids. Not JSON, another type, or an owner that is only an organization gives
  null. Never throws.
- Errors and `WIRE_NOTES` never hold a lead's values: a test breaks an answer that holds a marker e-mail and phone
  in several places and finds neither in any error.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures listLeadForms createLeadForm listLeads`, `words` and
  `notes listLeadForms createLeadForm listLeads leadHook` pass
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts leads.test.ts lead-hook.test.ts` passes; the signature vector
  is made with `node:crypto` in the test; one changed byte of body, secret or header is refused
- `node autobuild/steps/tadl-checks.mjs scope` and `contract` pass; `node tools/checks/no-crm-code.mjs` passes
- the report has `Fixtures first:`, `Fable owed:` and `Rule 14:`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS11` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- Registering for notifications and answering LinkedIn's challenge; `getLead` and `subscribeLeads` (absent).
