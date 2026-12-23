# TADLS01: review

Every page the document names was fetched again on 22 December 2026 (UTC) and compared with it: method, address, field names, enum words, success status, quoted sentences. All words written in capitals with an underscore were also looked up by script in the pages; only `POSTAL_CODE` (named as the wrong word) and our own `WIRE_NOTES` are not there.

## Found and changed

All changes are in `docs/research/advertising-wire-linkedin.md`, plus one line in `docs/DECISIONS.md`.

1. **Serious: refused location forms.** The facet table listed `urn:li:countryGroup`, `country`, `state` and `region` without saying that LinkedIn refuses them. The recent changes (August 2026) say that since 31 August 2026 creating a campaign with legacy geo is a 400 `INVALID_VALUE_FOR_FIELD`. The brief of TADLS07 says "each form `locations` allows", so the builder would have accepted them. Now: only `urn:li:geo:<id>`, any other form is a `TypeError` (question 4, "Read first" 6, DECISIONS).
2. **Medium: wrong statement on the nested patch (question 8).** It said the form is shown for images only. The page of LinkedIn campaigns shows it on the same endpoint for `offsitePreferences`. This supports the spec. `runSchedule` itself is still not shown, so `setEndDay` stays `confirmed: no`.
3. **Medium: missing limit on `createConversion`.** A note on the schema page, under the table for `OBJECTIVE_BASED`, ties `QUALIFIED_LEAD` rules only to LinkedIn campaigns optimised for `MAX_QUALIFIED_LEAD`; ours use `MAX_LEAD`. The page does not say whether this also limits `ALL_CAMPAIGNS`. Added there and under "Not confirmed".
4. **Medium: `uploadImage` said that no error is named.** The page has an error table (400 to 503, with 413 and 415). Added.
5. **Small: contradiction not written down.** The objectives page gives another `format` for lead ads (`LEAD_GENERATION_FORM_SPONSORED_CONTENT`) than the campaigns page (`STANDARD_UPDATE`). Added; the spec's `STANDARD_UPDATE` stands. The sentence above the bid table claimed that both pages allow all six rows; corrected.
6. **Small: deleting an ad.** The page also asks for `DELETE` when the ad's LinkedIn campaign is a draft, which is the normal state of ours before the start. Added to `setStatus` and "Not confirmed".
7. **Small: sources without an address.** Questions 1, 4, 7 and 19 used pages the document did not name; question 7 pointed to the wrong one ("the conversion page"). Addresses added. `requestIdentity` now says that the page asks for encoding of the organization only.

No test was added: the step has no code.

## Left as it is

- The builder's report says "37 pages used". It leaves out five that the document relied on: `urns`, `create-and-manage-account-users`, `conversion-tracking`, `ad-budget-pricing`, `targeting-criteria`. A reviewer may not edit that report; all five answered 200 and are listed below.
- Briefs that no longer match, for the orchestrator: TADLS07 ("each form `locations` allows": only `urn:li:geo`; and typeahead for three facets, question 18) and TADLS07b (`PAUSED`: send `DRAFT`, question 17).
- The decisions on `PUBLISHED` forms, `distribution` `NONE`, the batch 204, HTTP 408 and disabled conversion rules fit the pages and the contract.

## Checks

- `node autobuild/steps/tadl-checks.mjs research`, `scope`, and `report TADLS01` with its three labels: ok.
- `node tools/verify.mjs --only check`: exit 0. No full `pnpm verify`: the brief and the track's contract exclude it for this step and for reviewers.
- No frozen contract file changed. No file was copied, so `THIRD_PARTY.md` needs no row. No address of `api.linkedin.com` was called.

Pages opened:

All answered 200.

- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/post-api-schema?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/vector-asset-api?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing-type-combinations?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting-schema?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api-schema?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/campaign-objectives?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/event-ads-integrations?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/image-ads-integrations?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/marketing-tiers?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/migrations?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/recent-changes?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/lead-sync-api-migration-guide?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/lead-sync-schema?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/versioning?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/error-handling?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/methods?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/pagination?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/protocol-version?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/query-tunneling?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/rate-limits?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/api-guide/webhook-validation?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/references/reference-tables/language-codes?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/supported-currencies?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria-facet-urns?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/urns?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-account-users?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/campaign-formats?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/references/v2/standardized-data/locations/geo?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/create-and-manage-video?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/article-ads-integrations?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/carousel-ads-integrations?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/document-ads?view=li-lms-2026-11
