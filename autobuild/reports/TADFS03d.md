STATUS: DONE

# TADFS03d: Fixtures: changes, lead forms, results, manager

75 fixtures for the 11 operations are in `packages/ads-wire-meta/test/fixtures/`. The 11 names left `fixtures` in
`test/conformance/open.json` (now empty) and stay in `code`. No operation is built, so no fixture has run against code yet:
the runner only proves that each file can be read. The expected values were worked out by hand from the research document, the
spec, the common file and the saved pages; a throwaway script wrote the files and computed the SHA-256 texts. The runner was
not changed.

## Done when

- `node autobuild/steps/tadf-checks.mjs fixtures all` -> `tadf-checks fixtures all: ok`
- `pnpm test packages/ads-wire-meta` -> `Test Files 6 passed (6)`, `Tests 180 passed (180)`
- `node tools/verify.mjs --only lint` -> `verify: pnpm lint ok in 5.3 s`, `verify: ok`
- The line `Not confirmed:` is below.
- Also run: `node tools/verify.mjs --only check` -> `verify: ok`; every hash compared with `sha256sum`, the four event times
  and the two offsets of New York with `date`; by script, that each vendor message in an `error` stands word for word on the
  saved text of the page the file names. No full `pnpm verify`, as the brief says.

Not confirmed: 38 files have `confirmed: false`; the `note` of each says what no page shows.
- setStatus: `answer` (listed member only, no example), `error-no-success` (made up)
- setBudget: `answer` (the same), `error-too-often` (the page names ad sets only), `error-no-success` (made up)
- setEndDay: `answer` (the page shows the request only), `error-no-success` (made up)
- setBid: `build-ad-group`, `build-target-cost`, `build-whole-unit` (what `bid_amount` counts), `build-campaign` (going from a cap
  to none), `answer`, `answer-ad-group` (no example), `error-no-success` (made up)
- setAccountCap: `build-usd`, `build-jpy`, `build-whole-unit`, `build-zero`, `build-zero-jpy` (the number as text in JSON; the
  smallest cap), `answer` (no example), `error-no-success` (made up)
- createLeadForm: `build` (all members in one request; `questions` as a real list), `error-no-id` (made up)
- subscribeLeads: `answer` (no example with `true`), `error-no-success` (made up)
- createConversion: `answer` (no example), `error-no-id` (made up)
- sendResults: `build-lead-id-value` (a value on an event of a lead; the instant in `fbc`), `build-qualified` (the instant in `fbc`),
  `build-all-refused` (an empty `data`), `error-count` (made up)
- createAccount: `build-billing-group` (`invoice` and `invoice_group_id` together), `error-no-id` (made up)
- requestIdentity: all five: `build`, `answer`, `answer-confirmed`, `error`, `error-no-success`

Rule 14: nothing generic in this step; design 13.2 holds the search

Copied files: none

Deviations: none from the brief. Choices where the documents are silent (the first six are in `docs/DECISIONS.md`):
- A value goes out only with a customer won (`Purchase`, or `converted` with a lead id); the value of a qualified one is left out
  (`build-qualified`, second result).
- A result with a lead id also carries hashed e-mail, hashed phone and `fbc` when it has them, each as one text.
- Our own codes `bad_currency`, `bad_value`, `bad_time`, `bad_lead_id` and `count_mismatch` stand beside the four of Q41.726. Their
  messages, and `outcome` `not_applied` for a refused result, are ours.
- A cap in TWD has no decimals and is rounded down (`"1500"`); 0 and 0 give `"1"` in yen.
- `subscribed_fields` is the text `leadgen`.
- createAccount without ids names `account_id` as the missing member.
- `privacy_policy` holds only `url`: the contract has no text for the link.
- No page names the HTTP status of an error; the fixtures use 400. The `type` of most errors is invented and is not read.
- More fixtures than the brief names: the other kinds of object, currencies Meta counts in whole units, a day on which the clock
  changes, a second dataset error, refused results in a request, broken results, a card error and a passing fault of createAccount.

For the build steps:
- Answers have no id for setStatus, setBudget, setEndDay and setBid: the id handed on is the one asked for, in setEndDay that of
  the ad set.
- No fixture has `success` false; TADFS08's tag `change-no-success:` covers it.
- `setBudget/error` has two spaces in its text, as on Meta's page: only control characters are removed from a message.
- `sendResults/error-whole` and `error-count` hold one result we refused ourselves; it keeps its own error, and the count is compared
  with what was sent, not with what came in.

Skipped: none
