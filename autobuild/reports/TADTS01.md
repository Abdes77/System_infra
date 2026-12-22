STATUS: DONE

`docs/research/advertising-wire-tiktok.md` is written: 28 operations, 4 paths for later tracks, 71 codes
(every one on TikTok's page), the corrections to the spec and what stays unconfirmed. No code, no fixture.
Nothing was tried against TikTok; only `/gateway/api/doc/client/` and public help pages were requested.

## Done when

1. **The document has the sections; every operation has its facts, read on the page itself today
   (22 December 2026).** The plan's first gate command exits 0. Beyond it, three scripts (scratch, not kept)
   compared the document with the fetched pages:
   - every quotation of a page stands on a fetched page, word for word apart from markup. Nine quoted
     phrases did not match: eight are my own words, the spec's or a table cell joined to its heading; the
     ninth, "original CSV file < = 10MB", was lost by the script and checked by eye;
   - every field name in an operation's section stands on a page that section names or on the enumeration
     or code page. The exceptions are our own words, and `web_uri` (uploadImage) and `transaction_infos`
     (transaction list), which stand on the page of the operation the text points to;
   - the 71 codes of doc 1737172488964097 and of the table are the same set (`diff`: same).
2. **Every number of the spec's tables that a page contradicts stands under "Corrections to the spec"**, by
   requirement id. This is my own comparison of Q41.902 to Q41.920 with the pages, not a script's.
3. **`docs/DECISIONS.md` and `docs/HUMAN_TODO.md` end with the two new sections.**
   `git diff --numstat`: `9 0 docs/DECISIONS.md`, `6 0 docs/HUMAN_TODO.md` (no line removed). The plan's
   second gate command exits 0.
4. **`node tools/verify.mjs --only check`**: `verify: pnpm check ok in 87.8 s`, `verify: ok in 88.0 s`. No
   file of the repository except this report changed after it.
5. **This report has the two lines below.**

Rule 14: one search on the npm registry for a CSV reader: `csv-parse` 7.0.3, `papaparse` 5.7.2, `csv-parser` 3.2.1, `fast-csv` 6.2.3, all MIT.
Chosen: `csv-parse` 7 (synchronous, browser build, no dependency, the same as TADB). Already in the catalog
and named: `@noble/hashes`, `libphonenumber-js`, `fflate`. `tiktok-business-api-sdk-official` 1.1.3
(Unlicense) is not used: it opens its own connections and needs `superagent` and `@babel/cli`. Nothing was
copied, so `THIRD_PARTY.md` has no new row.

For the chain session:

1. **The call to action.** Custom identities no longer work on TikTok for any account, so every ad needs a
   linked TikTok account, and with one TikTok requires `call_to_action_id` (websites: stated twice; lead
   forms: the guide knows nothing else). `CreateAdInput` has no field for it. TADT2 needs two extra
   operations (`GET /creative/cta/recommend/`, `POST /creative/portfolio/create/`), one id kept per
   advertising account, and a way to hand it to `createAd`. TikTok then picks the words, not the tenant.
   Until then `createAd` probably fails for every ad we can make.
2. **Approval is per advertising account** ("have your ad account allowlisted"), so in the managed way every
   new customer account needs it from a TikTok representative. TADT-1 and `docs/HUMAN_TODO.md` 41-8 speak of the
   app or of one approval; the managed flow (TADM) needs a waiting state for it.
3. **The lead notification's signature.** The page about leads names `X-Open-Signature` (HMAC of the payload,
   no time in it), not the spec's `tiktok-signature`. It is switched on by `/subscription/subscribe/` with the
   app secret and a token in the body, which the gate cannot do: TADI or TADH needs a way, or a person does it.
4. **The leads' region follows where the ads are shown**, not the account's zone, and a wrong region gives no
   error. The contract's `listLeads` has no field for it.
5. `can_use_custom_identity` in `GET /advertiser/info/` answers TADT2's first question per account without a trial ad.
6. Managed accounts for customers in France, Brazil, Mexico, China and Hong Kong need documents and fields that
   `CreateAccountInput` lacks.
7. The smallest daily campaign budget is 50 US dollars in TikTok's table (500 SEK), 20 on another page: the
   kernel and the planner need the larger one until it is tried.

Later briefs of this track that the pages contradict (the document's corrections say how):

- TADTS05: rows of `/ad/get/` to drop also carry `UPGRADED_SMART_PLUS_CREATIVE`.
- TADTS07: `/tool/targeting/search/` needs `objective_type` and `promotion_type`; a cost target for a lead form is
  allowed; `MANUAL` without an age needs all five adult groups; no Danish or Norwegian.
- TADTS08: `creative_auto_add_toggle` and `auto_add_rule` may not be sent together; `dark_post_status` only with a
  linked account.
- TADTS11: region, and the 10 MB file against the gate's 8 MiB. TADTS11b: the signature header.
- TADTS13: any payment portfolio, not only `SHARED`, makes the balance doubtful.

Deviations:

- About 45 pages beyond the brief's list were fetched where a listed page left a question; the ones used are named at
  their operation.
- `- Limits:` also holds the error behaviour, because the form has no line of its own for it.
- The `Read` day is 22 December 2026 (today), not the planning day.
- The lines TADT-1 and TADT-4 are not in `docs/HUMAN_TODO.md` yet (TADTS15 adds them); their corrections stand in the
  document for that step.

Skipped: the live check against TikTok (no account, and the tool is built by TADT2): `docs/HUMAN_TODO.md`, TADT-5,
`node tools/ads/live-tiktok.mjs`. What it must settle stands under "Not confirmed" in the document.
