STATUS: DONE

# TADFS03b: Fixtures: reading

97 fixtures for the 15 reading operations are in `packages/ads-wire-meta/test/fixtures/`. The 15 names left `fixtures` in
`test/conformance/open.json` and stay in `code`. No operation is built, so no fixture has run against code yet: the runner
only proves that each file can be read. The values were typed by hand from the research document, the spec and the common
file; a throwaway script wrote the files and percent-encoded the addresses.

## Done when

- `node autobuild/steps/tadf-checks.mjs fixtures reads` -> `tadf-checks fixtures reads: ok`
- `pnpm test packages/ads-wire-meta` -> `Test Files 6 passed (6)`, `Tests 180 passed (180)`
- `node tools/verify.mjs --only lint` -> `verify: pnpm lint ok in 5.2 s`, `verify: ok`
- The line `Not confirmed:` is below.
- Also run: `node tools/verify.mjs --only check` -> `verify: ok`; `tadf-checks.mjs scope TADFS03b` -> ok. No full
  `pnpm verify`, as the brief says.

Not confirmed: 34 files have `confirmed: false`; the `note` of each says what no page shows.
- listAccounts: `answer-tasks` (the values of `user_tasks`)
- getAccount: `answer-cap-set`, `answer-cap-whole-unit` (the unit of `amount_spent`; the unit of whole-unit currencies)
- listObjects: `answer-campaign`, `answer-budget-whole-unit` (the unit of a budget when read), `answer-no-budget` (how a missing
  budget reads), `answer-campaign-end` (what `stop_time` means)
- getObject: `answer-bare-id` (made up), `error-absent` (803 is shown for an order only)
- findTargets: `answer-interest` (no example answer)
- readFigures: `build-campaign`, `build-ad-group`, `answer-campaign`, `answer-ad-group` (the filter's name), `answer-jpy`
  (decimals of yen), `error-missing-day`, `error-missing-spend` (made up)
- listLeadForms: `build`, `build-cursor`, `answer`, `answer-no-status`, `error` (`status`)
- listLeads: `build`, `build-day`, `answer-more-ids` (the filter on a form; `adset_id`, `campaign_id`, `is_organic`)
- getLead: `build` (the same three fields), `answer-bare-id` (made up), `error-absent` (803)
- identityState: `build`, `answer-granted`, `answer-pending`, `answer-none`, `error-truncated`, `error-unreadable`

Rule 14: nothing generic in this step; design 13.2 holds the search

Copied files: none

Deviations: none from the brief. Where the documents are silent, a choice had to be made because a fixture holds whole
values. The first eight are in `docs/DECISIONS.md`:
- Answers we cannot read: code `unreadable`, message `Meta's answer cannot be read: <member> is missing`, `field` null,
  outcome `unknown`. TADFS03c and TADFS03d should use the same for `error-no-id`, `error-no-success` and like.
- `message` is Meta's `error.message` alone.
- `reviewReasons`: `<reason>: <text>`, then `<level>: <error_summary>: <error_message>`.
- Place labels: name, region, country.
- `findAccounts` does not send `search_query`.
- Several values of one lead field are joined with a comma and a space.
- `limit`: 25 for findTargets; 100 for accounts, Pages and datasets.
- `confirmed` is false also where the shape is on a page but the meaning of the value is not (units, 803).
- No page names the HTTP status of an error. The error fixtures use 400, and 500 for code 2. The text of some error
  messages is invented too; the notes say so where it is.

For the build steps:
- `placement_specific` of `ad_review_feedback` is in no fixture: its keys stand on no page.
- identityState asks for `pending_client_pages` without naming members, as the research has it. If Meta does not send `page`
  by default, every waiting request reads as `unknown`. That is for the live check.

Skipped: none
