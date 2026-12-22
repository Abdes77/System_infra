STATUS: DONE

`docs/research/advertising-wire-meta.md` is complete: `## Changing` with the 16 operations, `## Open points`, and the switches and European places in `## Tables`.
Pages opened on 2026-12-22; their text is in `.tmp/meta-pages/` (about 290 files with those of TADFS01a). No request was sent to Meta's API.

## Done when

- `node autobuild/steps/tadf-checks.mjs research b` passes: printed `tadf-checks research b: ok` (31 operations and all sections). `research a` still prints `ok`.
- Each open point has its own entry in `## Open points`: spend_cap and amount_spent; smallest cap; host of `/advideos`; `UNFOUND`; payor and beneficiary; answers on success (a table); partly taken results; greatest age; value of 0; special categories; names of the switches (pointing to `## Tables`); the Page's token. "Found nowhere" stands at two of them: the smallest cap and the value of 0. One more entry was added: the like of the European rule in Singapore, Taiwan, Thailand and others.
- The report has the lines `Not confirmed:` and `Plan changes needed:` (below, with what TADFS01a listed and is still open).

Also run: `tadf-checks.mjs scope TADFS01b`: ok; every `.txt` named in the document exists in `.tmp/meta-pages/` (loop over the names, none missing).

Checks:
- `node tools/verify.mjs --only check`: exit 0 (`verify: ok in 91.3 s`). `node tools/verify.mjs --only lint`: exit 0.
- `node autobuild/steps/tadf-checks.mjs report TADFS01b`: ok.
- No full `pnpm verify`: the brief does not ask for it and only documents changed.

Corrections of the first part (TADFS01a):
- getAccount: the open question on `amount_spent` now says what is settled (changing a cap) and what is not (the first cap).
- `## Error codes`: five rows added from pages read now: 351, 352, 382, 389, 6000 and 6001 (uploading a video), 1870199 and 1885204, 100/1815946, 4834002 to 4834011. No row was changed or removed.
- The head of the document names both steps.

Rule 14: nothing generic in this step; design 13.2 holds the search. Nothing was copied from Meta's SDK.

Not confirmed:
- requestIdentity as a whole says `Confirmed: no`: the reference says the path cannot create, the guide shows the request; the member `access_status` is named for owned Pages only. The other 15 say yes for path and fields.
- **How `amount_spent` counts after the FIRST cap of an account.** After a change of a cap it goes on counting (Meta's help page).
- The smallest `spend_cap` (found nowhere), the code for a cap below the spending, and `"23.50"` as text in JSON.
- That one space as description keeps Meta from taking a text from the website: on no page.
- `destination_spec` inside `POST /ads`, and the 19 switches that are only names in the reference.
- `name` of uploadImage (not in the list of fields) and JSON as its body; an example of `/advideos` with `file_url`.
- The answer of a change for ad sets and ads; an example of taking a cap away from a campaign and what becomes of the ad sets' `bid_amount`.
- A city without `radius`; the shortest run of an ad set with the budget on the campaign; whether interests are widened for link clicks.
- That a dataset made by `/adspixels` uses the events of leads (Meta has a kind of its own for CRM events).
- A value of 0; a smaller `events_received`; the contents of `messages`; `lead_id` as text; the largest body of results.
- createLeadForm: whether `privacy_policy` is required, the lengths, `POST_CODE` against `ZIP`.
- Whether the Page's token is needed for the ads of leads and calls: Meta's two guides use it, the references do not ask for it.
- From TADFS01a, still open: units of `amount_spent` and of budgets when read; 803 and 100/33; `is_transient` on rate codes; the filter names at campaign and ad set level; `value` with named windows; `stop_time`; the largest `limit`; test leads; `status` of forms; both lists of identityState in one request and the fields of a pending one; `tasks` of newer Pages.

Plan changes needed:

New, from this step (money and law first):
- **TADFS03d, TADFS08, TADFS16 (and the decision "The cap"):**
  - no smallest cap was found, so the brief's own fallback holds: 0.01, or 1 in a currency without decimals;
  - Meta's help pages add a rule from below: a cap less than what is already spent is refused. The sum keeps it as long as `spentMinor` is fresh; `WIRE_NOTES` says that a small `moreMinor` after an old reading can be refused, and that TADF2 then reads again;
  - `amount_spent` does **not** start again when a cap is changed, only by a reset. The one open case is the first cap. TADF2 keeps reading the account back, and waits about 15 minutes until a cap works. An account with prepaid "available funds" cannot have a cap; an account may reset its spending on the 1st of each month if someone switched that on. These points go into `WIRE_NOTES` (TADFS12) and the documents (TADFS16).
- **TADFS03c, TADFS06 (tag `adset-eu:`), TADFS12, TADFS16: European places.** The account's defaults are enough, so by the brief's rule the request goes out without `dsa_payor` and `dsa_beneficiary`, and Meta refuses it with 100/3858079 or 100/3858081 if the defaults are missing. The 34 country codes are in "Open points". `WIRE_NOTES`: before the first European ad set TADF2 has both defaults set, always both; there is no wire operation for it (`POST /act_<id>`, or by hand in the advertising settings). Beneficiary is the customer, payor is us for managed accounts. The same note names Singapore, Taiwan, Thailand, Australia, Malaysia and Brazil, where Meta first verifies the persons by hand (3858634, 3858636).
- **TADFS03c, TADFS06 (tags `category-net:`, `adset-places:`): a city under a special category.** Meta wants 25 km around any selected **city** too. `WirePlace` has no radius for a city. Correction: with a category, a place of kind city throws like a zip; the caller uses a radius place of 25 km or more. The tag names it.
- **TADFS06, TADFS07, TADFS03c (and Q41.718): the shop is opted out on the creative, not on the ad set.** `adset-advantage:` loses "the shop is opted out"; `ad-no-changes:` gets `creative.destination_spec` `{"destination_type":"WEBSITE_AND_SHOP_OPT_OUT"}`, and the fixtures of createAdGroup do not hold it.
- **TADFS03c, TADFS07 (tag `ad-no-changes:`): the switches** are groups 1 and 2 of "Tables" (25 and 19 names) and, outside that list, `contextual_multi_ads` `{"enroll_status":"OPT_OUT"}`, without which every ad is shown beside other advertisers' ads. Group 3 is not sent. Music has a switch of its own (`asset_feed_spec.audios` empty); its form is not shown, so it is not sent, and `WIRE_NOTES` says so.
- **TADFS03c, TADFS03d, TADFS06, TADFS08 (tags `bid-create:`, `bid-change:`), TADFS12: what a bid counts** (added by the review). `bid_amount` is the amount for one click or one result, in the smallest unit, and goes out unchanged: `maxClickMinor` 300 is `300`, never times 1,000. The reference also says "per 1,000 occurrences" for our billing event; the guide on our case calls it the value of one goal (createAdGroup, "Page differs"). Settled by choice, not proven. The note of the bid fixtures and `WIRE_NOTES` name the contradiction, and the live check compares the price of a click with the cap before a bid is used for a customer.
- **TADFS03d, TADFS12 (tag `manager-no-success:`) and TADF-common point 4: requestIdentity** is proven by `access_status` `PENDING` or `CONFIRMED`; the answer has no id and no `success`. Its fixtures are `confirmed: false`. `WIRE_NOTES`: the Page must belong to a business; the token needs `pages_manage_metadata` and `pages_show_list`. No fixture for "asked already": 3936 is documented for ad accounts only.
- **TADFS03c, TADFS06: targeting.** `distance_unit` `kilometer` is always sent, because Meta counts in miles without it; `location_types` is never sent (1870199); `user_age_unknown` false is sent when an age limit is set, because left out it counts as true. A radius place together with other places can be refused with 100/1815946: `WIRE_NOTES`.
- **TADFS03c, TADFS06: `bid_strategy` is always sent**, also `LOWEST_COST_WITHOUT_CAP`: the page calls the one with a bid cap the default when none is named.
- **TADFS03d, TADFS10: createLeadForm.** The thank-you page needs a `title` (use `headline`) and `button_type` `VIEW_WEBSITE`. The open question needs a `label`, the text people read, and the contract gives none: the orchestrator decides which text the wire sends (proposal: one constant in English, named in `WIRE_NOTES`, until the contract has a field). `POST_CODE` for `postal_code`.
- **TADFS03d, TADFS11: sendResults.** `fbc` wants the instant when the `fbclid` was first seen; the contract has only `at`. Keep `at`, and `WIRE_NOTES` says that TADC should hand over a ready `fb.1.<milliseconds>.<fbclid>`. After an error every sent result stays `unknown` (as planned): Meta may have taken the valid ones, or thrown all away; its pages contradict each other. `lead_id` is sent as a bare number with every digit: Meta's examples show no text form, and 17 digits do not fit a JavaScript number, so the builder must write the digits into the body as they are.
- **TADFS11, TADFS12, TADFS16: datasets for leads.** `/adspixels` makes no CRM dataset; Meta's path for that is `/{business}/ads_dataset` with `is_crm`, which needs the business's id **and an app on Meta's allowlist**, asked for through a Meta representative. The operation stays as it is; `WIRE_NOTES` and the live check say that results of leads may need a dataset converted by hand in Events Manager.
- **TADFS03c, TADFS07: media.** An upload answer may hold `video_id` instead of `id`: read both. `HOSTS` stays `graph.facebook.com`. The fixtures of uploadImage are `confirmed: false` for `name`.
- **TADFS04a:** the five new rows of the error table; 6001 is `transient`.
- **TADFS07, TADFS12:** `WIRE_NOTES` for calls: the number must be of the country the ad is shown in.
- **TADFS16 (live check)** also gets: the first cap; the smallest cap; the 19 names of group 2; `destination_spec` in `POST /ads`; whether `bid_amount` counts one click or 1,000 impressions; whether music is added without being asked for; a description of one space in `link_data`; a city without radius; whether ads of leads and calls need the Page's token (then `PAGE_TOKEN_OPERATIONS` grows).

Listed by TADFS01a and still open:
- **TADF-common section 2, TADFS03a, 03c, 04a, 06, 07: Meta has a key against repeats**, `X-Client-Idempotent-Key`. TADFS01b has now recorded it at createCampaign, createAdGroup and createAd. An error on a repeat does not prove that nothing was made: if the first request failed for good but left an object, the repeat gives the same error, so `findByMarker` stays necessary (`WIRE_NOTES`). Still to do: TADFS03c puts `x-client-idempotent-key` with `requestId` into the `headers` of their `build` fixtures; TADFS03a lets the runner compare `request.headers`; TADFS04a lets `postRequest` take the header; TADFS06 and TADFS07 send it, each with a tag, and throw on a `requestId` outside `[A-Za-z0-9_-]{1,128}`. A campaign, its ad sets and its ads each need their own `requestId`: the key counts in the whole account.
- **TADFS04a (and TADF-common point 2):**
  - 100/3191001 is `permission`; 1/99, 2/1504041 and 2/1504042 are `invalid` and must be tested before 1 and 2 as `transient`; all numbers below 0 are `transient`, not only -1; 1150, 5000 and 3910001 are `unknown`;
  - `error_data` comes as an object or as text holding JSON; both give `field`;
  - numbers like 1487901 or 1885650 are compared with `code` and with `error_subcode`;
  - class `billing` gets one code, 23007; 457 is `auth`, 500 `policy`, 3902 `transient`, 300 `unknown`; 4, 17, 613, 1 and 2 with no or an unlisted subcode keep the class of their code; `reset_time_duration` of `x-ad-account-usage` is in seconds and must not be read as minutes.
- **TADFS04a (and TADF-common point 4), TADFS03d, TADFS10:** `needSuccess` accepts `true` and `"true"`, nothing else; subscribeLeads needs a fixture with the text form.
- **TADFS03b, TADFS07 (and Q41.720):** `video_status` `expired` is `failed`. Fixture `videoState/answer-expired.json` and the case in the tag `video-state:`.
- **TADFS03b, TADFS05:** fixtures of `listObjects`, `getObject` and `findByMarker` do not ask for `creative.link_url`; `WITH_ISSUES` on an ad can come from its campaign, `issues_info[].level` says whose it is.
- **TADFS03b, TADFS06:** `findTargets` leaves out every type but country, region, city and zip (`subcity` comes too); one such entry in the answer fixture and in `targets-facet:`. The key of a zip already holds the country (`US:94304`).
- **TADFS03b, TADFS05:** the purchase value is the action `omni_purchase`, never a sum; `lead` likewise. The filters of `findByMarker` and `readFigures` never hold `DELETED`. Fixtures of level campaign and ad set are `confirmed: false` for the filter name.
- **TADFS03b, TADFS12:** all fixtures of identityState are `confirmed: false`. An entry of `pending_client_pages` whose Page cannot be told is class `unknown`, never `none`; an absent list counts as empty. `WIRE_NOTES` says that one request with both lists is unproven.
- **TADFS03b, TADFS10:** fixtures of listLeadForms are `confirmed: false` for `status`; an absent or unknown `status` is not active.
- **TADFS03a:** languages with a number on a page are only `en` (6 US, 24 UK), `de` (5) and, as a pair, `fr` (9, 44); 51 and `FBZ` are left out. 433 of the 480 zones are places; nine are old names missing in `/usr/share/zoneinfo` of this machine (`EUROPE_KIEV`, `AMERICA_GODTHAB`, `AMERICA_INDIANAPOLIS`, `EUROPE_UZHGOROD`, `EUROPE_ZAPOROZHYE`, `PACIFIC_ENDERBURY`, `ASIA_CALCUTTA`, `ASIA_KATMANDU`, `AMERICA_BUENOS_AIRES`) and need a mapping by hand. Meta has no `America/Ciudad_Juarez` and no `America/Coyhaique`.
- **TADFS16 (live check):** its list also holds the units of `amount_spent` and of budgets when read, the filter names at campaign and ad set level, `value` with named windows, `stop_time`, both lists of identityState in one request, a pending request's fields, a test lead, `status` of forms, and `tasks` of a newer Page.

Settled of TADFS01a's list: the two pages on `end_advertiser` differ (Page or app on one, Business ID on the other), but both allow `UNFOUND`; the limit of 5 accounts by API is recorded at createAccount.

Deviations:
- Nine help pages of Meta on www.facebook.com/business/help were read besides developers.facebook.com, because the developer pages do not hold the list of European places or how a changed cap counts. The document marks them.
- `WebSearch` was used to find addresses. Its summaries were not used as a source; every statement was read on the page itself.
- Three lines in `docs/DECISIONS.md`, under a new heading for this track at its end.

Skipped:
- No live check belongs to this step and no `docs/HUMAN_TODO.md` line was added (TADFS16 writes them).
