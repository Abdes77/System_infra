STATUS: DONE

# TADLS01: Read the vendor's pages

`docs/research/advertising-wire-linkedin.md` has a section for each of the 28 operations and for `leadHook`, and the six second-level headings the brief asks for.

This is attempt 2. The document of attempt 1 was kept. Its report failed the gate because the lines "Addresses:" and "Not confirmed:" were missing, and that file was no longer in the tree, so this report is new. In attempt 2 every address was fetched again and the document compared with the fresh text:

- A script looked up 343 field names and enum words of the document in the text of the pages. The ones not found are our own operation names, `WIRE_NOTES`, `nextCursor`, and `POSTAL_CODE`, which the document names as the wrong word.
- The same script looked up the quoted sentences. Those it did not find were cut badly by the script, shortened with "…", or a sentence of our contract; one stands on a page the document did not name (corrected below).
- Read by eye: the passages behind the draft rule, the three facets without typeahead, `postSubmissionInfo`, the batch answer, `distribution`, the image upload, the cost cap and the success statuses. The other statements were not all read again by eye.

Corrected in attempt 2:

- `manager.createAccount`: the page does show `"status": 201`, for the entries of a batch. The status of a single create stays unconfirmed.
- `uploadImage` is now `confirmed: no`: no page shows `Content-Type` for an image. It was marked `yes` while "Not confirmed" listed it.
- Question 3 now gives the addresses of the posts page and of the image ads page, which it quoted without an address.

## Done when

1. `node autobuild/steps/tadl-checks.mjs research` and `scope`: `tadl research ok`, `tadl scope ok`.
2. Every address fetched today (22 December 2026, UTC) with its HTTP status: "Addresses:" below. 37 pages used, all 200.
3. The lines "Spec differs:" and "Not confirmed:" are below.
4. `node tools/verify.mjs --only check`: exit 0, `verify: pnpm check ok in 78.5 s`. No full `pnpm verify`, as the brief says (documents only).

Addresses:

All were requested with `curl -L` and were not redirected elsewhere.

- 200 https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/post-api-schema?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/vector-asset-api?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing-type-combinations?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting-schema?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api-schema?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/campaign-objectives?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/event-ads-integrations?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/image-ads-integrations?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/marketing-tiers?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/migrations?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/recent-changes?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/lead-sync-api-migration-guide?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/lead-sync-schema?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/marketing/versioning?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/error-handling?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/methods?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/pagination?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/protocol-version?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/query-tunneling?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/rate-limits?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/shared/api-guide/webhook-validation?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/shared/references/reference-tables/language-codes?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/supported-currencies?view=li-lms-2026-11
- 200 https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria-facet-urns?view=li-lms-2026-11

Guessed addresses that do not exist; nothing in the document comes from them:

- 404 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/lead-gen-ads?view=li-lms-2026-11
- 404 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/lead-gen-ads-integrations?view=li-lms-2026-11
- 404 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/video-ads-integrations?view=li-lms-2026-11
- 404 https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/campaign-objectives?view=li-lms-2026-11
- 404 https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/adcampaigns?view=li-lms-2026-11
- 404 https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/adforms?view=li-lms-2026-11
- 404 https://learn.microsoft.com/en-us/linkedin/shared/references/v2/standardized-data/locales?view=li-lms-2026-11

Spec differs:

The numbers are those of "Settled questions" in the document.

- **`createAdGroup` with `PAUSED` in a draft campaign group: impossible (17).** LinkedIn answers 400 `ONLY_DRAFT_CAMPAIGNS_ALLOWED_IN_DRAFT_CAMPAIGN_GROUPS`, and `createCampaign` always makes a draft group. `paused` is sent as `DRAFT`. The spec left this open; **the brief of TADLS07b says `PAUSED` and does not match**. The order to start is: group, LinkedIn campaigns, ads.
- **`findTargets` with a query for job function, seniority or firm size: not supported (18).** These three have no typeahead. They always use `q=adTargetingFacet`, and `parse` filters by the query.
- **`createLeadForm` needs `postSubmissionInfo.message` (13)**, which the spec does not name.
- **`distribution` in the post of `createInline` (3):** the post's schema requires it and the spec does not name it. `feedDistribution: "NONE"` is sent.
- **HTTP 408 (22):** the spec makes it `invalid` with `not_applied`. After a timeout the change may have happened, so it is `transient` with `unknown`.
- **Status `CANCELLED` of a campaign group (20):** the page spells it with two L in one place. By the spec's rule for unknown words it would be read as `active`; it is read as `removed`.
- **`listConversions` (23):** the spec filters by method only. The page also asks for `enabled` true, because events to a disabled rule are refused.
- **`CAP_COST_AND_MAXIMIZE_LEADS` (9):** the page of LinkedIn campaigns lists it; the pages of bid combinations and objectives do not list it for `LEAD_GENERATION`. The spec stands, unconfirmed.
- **Lead form created as `PUBLISHED` (2):** the only samples send `DRAFT`; no page forbids `PUBLISHED` or describes a second request. The spec stands, unconfirmed. If LinkedIn refuses it, publishing a form is a gap in the contract.

`WEBSITE_VISIT` (1) stands as in the spec.

Not confirmed:

These 11 operations are marked `confirmed: no` in the document, each with the part no page shows:

- `findTargets`: a finder for `audienceMatchingSegments`; `locations` without a query
- `createCampaign`: the success status and the header with the id
- `createAdGroup`: `CAP_COST_AND_MAXIMIZE_LEADS` with `LEAD_GENERATION`
- `createAd`: `distribution` and `leadgenCallToAction` together with `createInline`
- `setEndDay`: the nested patch of `runSchedule`; the HTTP status of the batch answer
- `setBid`: a patch that changes `costType`
- `uploadImage`: `Content-Type`; that the path of `uploadUrl` always holds the image's id
- `createLeadForm`: `state` `PUBLISHED` on creation
- `listLeads`: `start` and `count`; the form of `submittedAtTimeRange`
- `manager.createAccount`: the success status of a single create
- `manager.identityState`: the greatest `count`

Four operations are marked `confirmed: yes`, with a smaller open point under "Not confirmed" in the document: `setStatus` (`PENDING_DELETION` on a draft, likely a 400), `sendResults` (the body of the 201), `listIdentities` (the greatest `count`) and `manager.requestIdentity` (the answer to a second request).

Rule 14:

The track's one search was made in attempt 1; attempt 2 only checked its facts with `npm view` and the installed files. Nothing was copied and no package added.

- Rest.li addresses: `restliparams` 1.0.9 (MIT, last release February 2021) is not maintained; `linkedin-api-client` 0.3.0 has a licence outside the list. Own code.
- Decimal text to minor units: `big.js` 7.0.1 (MIT) would be a second dependency. Own code.
- Languages to locales: `Intl.Locale` differs from LinkedIn's list for some languages. Own table.
- Constant-time comparison: `@noble/hashes` 2.4.0 exports none. Own code.

Deviations: none from the brief. Where the document decides against the spec, it is listed under "Spec differs:". `docs/DECISIONS.md` has the lines of TADLS01 under `## Final build, track TADL`.

Skipped: none. No address of `api.linkedin.com` was called. The unconfirmed points need a live check later (`tools/ads/live-linkedin.mjs`, built by TADL2); TADLS15 writes the `docs/HUMAN_TODO.md` lines for it.
