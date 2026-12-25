STATUS: DONE

# TADBS01b: Read Microsoft's pages (creating, changing, places, figures, results)

Written: `docs/research/advertising-wire-microsoft.md` (the other 23 operations, ten open points, "Sensitive
categories", nine rows in "Corrections to the spec", the third list of time zone names, small updates in "Common") and
seven lines at the end of `docs/DECISIONS.md`. `autobuild/state.json` was already changed before the step began.

## Done when

- `node autobuild/checks/tadb-checks.mjs research all` passes. Output: `tadb research ok`.
- `pnpm check` exits 0. Output: `check ok: layout, pins, licences, …, ai-tasks, selftest`. Only documents changed, so no
  `pnpm verify` was run, as the brief says.
- Extra: `node autobuild/checks/tadb-checks.mjs scope` answers `tadb scope ok`. By script: every JSON example parses,
  and every numeric error code with a name in an example stands so on Microsoft's error page.
- The line `Unconfirmed:` is below.

Unconfirmed: operations `downloadReport`, `createCampaign`, `setStatus`, `setBudget`, `setEndDay`, `setBid`, `uploadImage`, `sendResults`, `setTargets`, `readTargets`, `setIntent`, `placesFile`, `createPhone`, `attachPhone`, and from TADBS01a `listObjects`, `getObject`, `findByMarker`, `createAccount`, `findAccounts`; open points `answer of a change`, `location intent`, `report time zone`, `leads column`, `e-mail normalisation`, `duplicate results`, `image size`, `places file`, and from TADBS01a `fault body`, `partial errors`, `status of refusals`

What is open in the new ones:

- `answer of a change` (so also `setStatus`, `setBudget`, `setEndDay`, `setBid`, `setIntent`, `attachPhone`, `sendResults`): the pages say the
  list of errors can be empty, and one real JSON answer shows `"PartialErrors": []`, but for a read, not for a change.
- `createCampaign`, `setBid`: the bid strategy's `Type` is `MaxClicks` in the JSON tab and `MaxClicksBiddingScheme` in the text of
  the same page (the same for `MaxConversions`). `setBid`: also what becomes of a `TargetCpa` that is left out.
- `setStatus`: whether an ad's `Type` is needed. It is sent.
- `downloadReport`, `placesFile`, `places file`: no page names a host; `*.blob.core.windows.net` stands on none. No page gives the size of the places file.
- `location intent`: whether an explicit intent in the first call is kept. The order of Q41.814 is right either way.
- `report time zone`: the reports guide says a row is always relative to UTC; other pages point to the campaign's zone.
- `leads column`: what an account without `ConversionsQualified` gets.
- `e-mail normalisation`: the rules stand on the page of another interface (website events). The page's example hashes were recomputed and match.
- `duplicate results`: nothing is said about a repeat that has only hashes.
- `uploadImage`, `image size`: 102,400 base64 characters on one page, 5 MB on another.
- `setTargets`: the code for a row that exists already. `readTargets`: the answer when there is no row.
- `createPhone`: the form of the number, and what stands for a refused item. `attachPhone`: what happens when the campaign has a number already.

Confirmed: `submitReport`, `pollReport`, `createAdGroup`, `createAd`, `createKeywords`, `addNegativeKeywords`, `listConversions`, `createConversion`,
`placesFileUrl`; open points `campaign time zone`, `click id tagging`.

Pages that could not be read:

- `github.com/BingAds/BingAds-Python-SDK` (`msads`): refused, the session has no access. It was not fetched from another place. It could settle the names in `BiddingScheme.Type`.
- `github.com/MicrosoftDocs/Advertising`: not reachable for the same reason; not needed, every reference page the brief asks for opened on learn.microsoft.com.
- Tried and not there (404; names we guessed, no page links to them): `guides/enhanced-conversions`, `guides/offline-conversions`, `guides/conversions-api`,
  `guides/conversion-api`, `guides/uet-conversions-api`, `guides/capi`, `guides/customer-match`, `guides/audiences`, `guides/audience-targeting`, `guides/remarketing`,
  `guides/in-market-audiences`, `guides/personalized-offers`, `guides/ad-policies`, `guides/editorial-guidelines`, `guides/image-ad-extensions`, `guides/media`,
  `guides/responsive-ads`, `campaign-management-service/imagead`.
- Not opened, outside the documentation the brief allows: `help.ads.microsoft.com` (enhanced conversions, 60178) and the policy pages on `about.ads.microsoft.com`.

## What later steps should know first

- The column `Conversions` has returned 0 since 2022 (at the campaign level an inaccurate number). Q41.818's fallback to it would show "no leads". `ConversionsQualified` exists at all five levels.
- The places file has no country column; Q41.814 promises a `country`. The document says how to derive it.
- `sendResults`: Microsoft's e-mail rule removes dots and the `+` part for every domain; the telephone number is hashed with its `+`.
- The picture limit under both pages is 76,800 bytes.
- Five names of `ReportTimeZone` are spelled differently from the campaign's, so three lists are needed.
- A goal's name must be unique in the whole customer, not only in the account.
- The rule on sensitive categories also names insurance and education, and gives no exception for the size of a place.

Rule 14: nothing was copied and no package added; the step writes a document. No vendor SDK was used. The packages for the
later steps are those in "What this track uses", unchanged.

Deviations:

- One general web search was made for Microsoft's e-mail hashing rule, with no detail of the project in it. It only led to the page `guides/uet-conversion-api-integration`
  on learn.microsoft.com, which was then read there; no fact in the document comes from the search itself.
- The sections were read and written in groups of related pages, not one page at a time, because the operations share their object pages.

Skipped: no live check belongs to this step. The live check of the unconfirmed shapes is `TADB-1`, which TADBS15 writes into `docs/HUMAN_TODO.md`.
