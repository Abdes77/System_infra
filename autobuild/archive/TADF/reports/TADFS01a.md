STATUS: DONE

`docs/research/advertising-wire-meta.md` is written for the 15 reading operations, the error codes, the tables and the lead notification.
Pages opened on 2026-12-22; their text is in `.tmp/meta-pages/` (173 files).

## Done when

- `node autobuild/steps/tadf-checks.mjs research a` passes: printed `tadf-checks research a: ok`.
- Every `- Confirmed: yes` rests on a page opened in this step: 13 operations and the lead notification say yes. listLeadForms and identityState say no. Every `.txt` named in the document exists in `.tmp/meta-pages/` (checked by a loop over the names: none missing). "Yes" covers path and fields; what the page does not show stands under `Not confirmed:` of the same operation.
- Each named question has an answer with its page or stands under `Not confirmed:`: errors under "Named questions" of `## Error codes`; `/me/adaccounts` in listAccounts; `/{business}/owned_ad_accounts` in findAccounts (can be read); children, filter names and `DELETED` in readFigures; `limit` at the top of `## Reading`; `stop_time` and the missing budget in listObjects; test lead in listLeads; `spend_cap` and `amount_spent` in getAccount; language numbers in `## Tables`.
- The report has the lines `Existing code:`, `Not confirmed:` and `Plan changes needed:` (below).

Also run: `node autobuild/steps/tadf-checks.mjs scope TADFS01a`: ok. `node tools/verify.mjs --only check`: exit 0. `node tools/verify.mjs --only lint`: exit 0. No full `pnpm verify`: the brief does not ask for it and no code changed.

Existing code:
- The table of the brief is copied unchanged as the first section. Each path in it was looked at and exists; `@noble/hashes` 2.4.0 is in the catalog; `DIGITS_NOT_TWO` and the JSON import are where the table says. No row turned out wrong.
- Rule 14: no generic code in this step; design 13.2 holds the search. Nothing was copied from Meta's SDK.

Not confirmed:
- `amount_spent`: the reference names no unit. Only an answer by a user in Meta's forum shows it in cents, like `spend_cap`.
- 803 stands on one page only (an order interface), without an explanation. That it certainly means absence is the plan's reading.
- 100/33 can mean absent, no right, or an operation that is not possible; the same text also comes when our business is not verified as Tech Provider.
- Whether rate codes carry `is_transient` true: no page says yes or no. The settled order holds in both cases.
- Payment subcodes: none on any page of the Marketing API, so class `billing` has no confirmed code.
- `campaign.effective_status` and `adset.effective_status` as filters of `insights`: only `ad.effective_status` stands on such a page.
- What `value` of an action holds when windows are named; decimals of `spend` in currencies of whole units; whether a day without delivery has a row.
- Which end `stop_time` of a campaign shows when its ad sets differ; how a missing budget and a missing end read.
- The largest `limit` of every list used here.
- The mark and the text of a test lead; `adset_id` and `is_organic` as fields of a lead; the time filter on `/<form>/leads` (shown on `/<ad>/leads`).
- `status` when reading lead forms. The reference of that edge even says that it cannot be read; the current guide shows the request.
- identityState: whether both lists can be read in one request, and the fields of a pending request (`BusinessPageRequest`): no page shows them.
- Whether newer Pages give `PROFILE_PLUS_ADVERTISE` instead of `ADVERTISE` in `tasks`.
- The HTTP status of each code, and the code for a wrong `appsecret_proof`.

Plan changes needed:
- **TADFS01b, TADF-common section 2, TADFS03a, 03c, 04a, 06, 07: Meta has a key against repeats.** The page https://developers.facebook.com/documentation/ads-commerce/marketing-api/idempotent-requests (updated 28 October 2026, `.tmp/meta-pages/idempotent.txt`) gives the header `X-Client-Idempotent-Key` for `POST /act_<id>/campaigns`, `/adsets`, `/ads`, `/adcreatives`: 1 to 128 characters of `a-z A-Z 0-9 - _`, kept 7 days, one key per request in the whole account; other changes ignore it. The contract says `requestId` is "the platform's own field against repeats, where it has one", and no brief names it. Correction:
  - TADFS01b records it at createCampaign, createAdGroup and createAd;
  - TADFS03c puts `x-client-idempotent-key` with `requestId` into the `headers` of their `build` fixtures;
  - TADFS03a lets the runner compare `request.headers`, which its brief leaves out, or a missing key would pass;
  - TADFS04a lets `postRequest` take the header; TADFS06 and TADFS07 send it, each with a tag, and throw on a `requestId` outside those characters.
- **TADFS04a (and TADF-common point 2):**
  - 100/3191001 is `permission`; 1/99, 2/1504041 and 2/1504042 are `invalid` and must be tested before 1 and 2 as `transient`; all numbers below 0 are `transient`, not only -1; 1150, 5000 and 3910001 are `unknown`;
  - `error_data` comes as an object or as text holding JSON; both give `field`;
  - numbers like 1487901 or 1885650 are compared with `code` and with `error_subcode`, because Meta's list does not say which they are;
  - class `billing` gets one code, 23007 (creating an account); 457 is `auth`, 500 `policy`, 3902 `transient`, 300 `unknown`; 4, 17, 613, 1 and 2 with no or an unlisted subcode keep the class of their code; `reset_time_duration` of `x-ad-account-usage` is in seconds and must not be read as minutes.
- **TADFS04a (and TADF-common point 4), TADFS03d, TADFS10:** Meta's example answer of `subscribed_apps` is `"success": "true"`, as text. `needSuccess` accepts `true` and `"true"`, nothing else; subscribeLeads needs a fixture with the text form.
- **TADFS03b, TADFS07 (and Q41.720):** `video_status` has a fourth value `expired`. It is `failed`, not "else running", or the caller waits without end. Fixture `videoState/answer-expired.json` and the case in the tag `video-state:`.
- **TADFS03b, TADFS05:** fixtures of `listObjects`, `getObject` and `findByMarker` do not ask for `creative.link_url`: it is a tab of the Page, not the ad's link. `WITH_ISSUES` on an ad can come from its campaign; `issues_info[].level` says whose it is.
- **TADFS03b, TADFS06:** a search for cities also answers other kinds (`subcity`). `findTargets` leaves out every type but country, region, city and zip; one entry of such a type in the answer fixture and in `targets-facet:`. The key of a zip already holds the country (`US:94304`).
- **TADFS03b, TADFS05:** the purchase value is the action `omni_purchase` (a grouped type that already holds the others), never a sum; `lead` likewise. The filters of `findByMarker` and `readFigures` never hold `DELETED`: the lists answer it with an error. Fixtures of level campaign and ad set are `confirmed: false` for the filter name.
- **TADFS03b, TADFS12:** all fixtures of identityState are `confirmed: false`. An entry of `pending_client_pages` whose Page cannot be told is class `unknown`, never `none`; an absent list counts as empty. `WIRE_NOTES` says that one request with both lists is unproven.
- **TADFS03b, TADFS10:** fixtures of listLeadForms are `confirmed: false` for `status`; an absent or unknown `status` is not active.
- **TADFS03a:** languages with a number on a page are only `en` (6 US, 24 UK), `de` (5) and, as a pair, `fr` (9, 44); 51 is a joke language and is left out. `FBZ` is not a currency and is left out. 433 of the 480 zones are places; nine of them are old names missing in `/usr/share/zoneinfo` of this machine (`EUROPE_KIEV`, `AMERICA_GODTHAB`, `AMERICA_INDIANAPOLIS`, `EUROPE_UZHGOROD`, `EUROPE_ZAPOROZHYE`, `PACIFIC_ENDERBURY`, `ASIA_CALCUTTA`, `ASIA_KATMANDU`, `AMERICA_BUENOS_AIRES`) and need a mapping by hand. Meta has no `America/Ciudad_Juarez` and no `America/Coyhaique`.
- **TADFS16 (live check):** its list should hold the units of `amount_spent` and of budgets when read, the filter names at campaign and ad set level, `value` with named windows, `stop_time`, both lists of identityState in one request, a pending request's fields, a test lead, `status` of forms, and `tasks` of a newer Page.
- **TADFS01b, for its own work:** the two pages on `end_advertiser` differ (Page or app id on one, business id on the other); account creation by API is limited to 5 accounts (`bm-adaccounts.txt`).

Deviations:
- Old or missing reference pages (`/user/adaccounts`, the lead, the form, `BusinessPageRequest`: 404) were replaced by current guides, and by one old reference page (v2.8) for the edge `adaccounts`; the document names them.
- The research tool `WebSearch`, limited to developers.facebook.com, was used to find addresses. Its summaries were not used as a source; one point known only from a summary (`adset_id` of a lead) stands as not confirmed.

Skipped:
- No live check belongs to this step and no `docs/HUMAN_TODO.md` line was added (TADFS16 writes them).
