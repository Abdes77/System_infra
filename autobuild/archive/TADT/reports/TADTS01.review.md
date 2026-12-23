# Review of TADTS01

All 76 readable pages the document names were fetched again on 22 December 2026 and are the same as the builder's
copies (doc 1740027843211265 is offline, as the document says). I compared the fields, values and limits by
eye with the page text for: the three create pages, the error codes, `/bc/transfer/`, `/event/track/`, the lead
notification (three pages), the four status and budget paths, the two update paths, the six list paths,
`/advertiser/balance/get/`, `/bc/advertiser/create/`, the lead task and download, reports with their metrics and
filters, both target searches, uploads, identities, event sets, call-to-action pages, currencies and rate limits.
The 71 codes, their words and their classes are right. No wrong field name was found.

## Found and changed (all in `docs/research/advertising-wire-tiktok.md`)

1. **Serious: call to action.** The document said one portfolio per account can serve all its ads, and did not say
   what `/creative/cta/recommend/` needs. The page requires `objective_type` and `promotion_type` (with
   `new_version: true`), and `language` is `en` when left out: a Swedish customer would have got English words.
   Now written: a portfolio per goal and language in each account.
2. **Serious: special categories.** Doc 1739381236849665 wants automatic targeting disabled, "Otherwise, an error
   will occur", and adults only. The spec sends the automatic mode there. The document only mentioned it under
   "Open", without the error; it is now also under "Corrections to the spec", with the safe form (`MANUAL`, five
   adult groups, `GENDER_UNLIMITED`).
3. **Medium: a new account's spending limit.** `/bc/advertiser/create/` says the default is `MONTHLY_BUDGET`, the
   balance page says `UNLIMITED`. Not mentioned before; now under "Open" and "Not confirmed".
4. **Medium: `ad_id` of a lead.** No page says whether it is our ad or one of its creatives; elsewhere `ad_id` is the
   creative for Smart+. Now under "Open" of `listLeads` and `leadHook`, and "Not confirmed".
5. **Medium: rate limits.** The limits per app were missing (Basic: 10 a second, 600 a minute, 864,000 a day; the old
   `/ad/create/` 150 a minute, less than the 4 a second the spec plans for new ads). Added.
6. **Small: types.** The ids in the answer of `/bc/transfer/` are numbers in the table and text in the page's version
   comparison (both now written); `payment_portfolio_id` of a balance row is a number.

## For the chain session

- The builder's report, point 1, says "one id kept per advertising account": read it as one per account, goal and
  language (finding 1).
- The brief of TADTS07 says that a restricted category without age, gender or targets goes out as `AUTOMATIC`; finding 2
  says `MANUAL`. I did not edit the brief.

## Checks

- The gate commands of the plan for this step exit 0; `node tools/verify.mjs --only check` exits 0 (87.3 s). The full
  `pnpm verify` was not run: no code changed, and the brief says so.
- `docs/DECISIONS.md` and `docs/HUMAN_TODO.md` only have added lines. No secret, no copied file, no code, no frozen
  contract file. No test was added, because this step has no behaviour to test.
- Nothing under `/open_api/` was requested. `autobuild/state.json` was already modified when the review began and was
  not touched by it.
