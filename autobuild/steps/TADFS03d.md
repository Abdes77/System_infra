# TADFS03d · Fixtures: changes, lead forms, results, manager

## Outcome

Each operation below has fixtures written from the research document before any code exists. They are the
specification of the build steps, so every expected value is worked out by hand.
Operations: setStatus, setBudget, setEndDay, setBid, setAccountCap, createLeadForm, subscribeLeads, createConversion, sendResults, createAccount, requestIdentity.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show` with the operations above, "Error codes", "Open points", and requirements 707, 709, 710, 721 to 727
- packages/ads-wire-meta/src/wire.ts (the types of these operations), test/conformance/{run,context}.ts

## Owns

- test/fixtures/<the operations above>/**
- test/conformance/open.json: these names leave `fixtures` (they stay in `code`)
- test/conformance.test.ts, test/conformance/{run,context}.ts: only to repair a mistake in the runner; the report says which

## Do not change

- `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Rules

- One `build`, `answer` and `error` at least for each operation, and these files under exactly these names:
  - setStatus `build-removed`; setBudget `build-usd`, `build-jpy`; setBid `build-campaign`, `build-ad-group`;
    setAccountCap `build-usd` (spent 1000 and more 1350 give `"23.50"`), `build-jpy`, `build-zero` (0 and 0 give
    `"0.01"`; no smallest cap was found), `error-too-often` (17/1885172, `quota`); `error-no-success` for setStatus,
    setBudget, setEndDay, setBid, setAccountCap, subscribeLeads, requestIdentity;
  - subscribeLeads `answer-text` (`{"success":"true"}`); requestIdentity `answer-confirmed` beside the pending `answer`: the
    proof is `access_status` `PENDING` or `CONFIRMED`;
  - createLeadForm `error-no-id`; createConversion `error-exists` (6200, `conflict`), `error-no-id`;
  - sendResults `build-lead-id`, `build-qualified`, `build-won`, `build-won-no-value`, `answer-refused` (good and refused
    ones mixed), `error-whole`, `error-count` (`events_received` differs). An error that concerns single results stands
    in the output `value`;
  - createAccount `build-billing-none`, `build-billing-group`, `build-billing-text`, `error-limit` (3979, code
    `account_limit`), `error-standing` (3980), `error-no-id`.
- The request: `https://graph.facebook.com/v27.0/...`, header `authorization` `Bearer
  {{secret:oauthAccessToken}}`, query part `appsecret_proof={{secret:appSecretProof}}` never percent-encoded, both
  secrets named; a JSON body with header `content-type` `application/json`. `headers` holds all of them, names in lower case.
- `error` holds the whole `WireError` by points 2 to 5 of the common file's section 2.
- `confirmed` is true only when the page itself shows the shape; `note` says what does not stand there. An answer
  made up to test us (no `success`, no id) is `confirmed` false with that note.
- createLeadForm: `thank_you_page` holds `title` (the input's `headline`), `button_type` `VIEW_WEBSITE` and `website_url`;
  `postal_code` is `POST_CODE`; `message` is `{"type":"CUSTOM","key":"message","label":"Message"}`.
- sendResults: `lead_id` is a bare number with 17 digits, written `{ "$int": "..." }` in the fixture.
- setBid: the note names the contradiction on what a bid counts (createAdGroup, "Page differs").
- All files of requestIdentity are `confirmed` false.

## Done when

- `node autobuild/steps/tadf-checks.mjs fixtures all` passes
- `pnpm test packages/ads-wire-meta` and `node tools/verify.mjs --only lint` pass
- the report has the line `Not confirmed:` naming every fixture with `confirmed: false`

## Out of scope

- Code of any operation. Inputs that throw are unit tests of the build steps. No full `pnpm verify`: only JSON is added.

## For the reviewer

- Work out every amount and unit again by hand, and open Meta's page for the cap, the budget, the account's permanent fields and the results.
- Hash the invented e-mails and phones yourself (`node:crypto`) and compare; check that no file holds a real person or token.
