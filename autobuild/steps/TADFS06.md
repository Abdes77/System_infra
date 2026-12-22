# TADFS06 · Targets, campaign, ad set, categories

## Outcome

The wire writes a campaign and its ad sets: always paused as a campaign, always with an end, with the places and
people asked for, and with Meta's special categories obeyed. What it cannot express it refuses; only a language
limit without a known number is dropped.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 714 716 717 718 723 findTargets createCampaign createAdGroup "Open points"`
- packages/ads-wire-meta/src/wire.ts (the types of these operations); the exported signatures of src/{request,errors,money,time,json,tables}.ts
- test/fixtures/ of findTargets, createCampaign, createAdGroup

## Owns

- src/{targeting,campaign,ad-group,bid}.ts and their tests
- src/registry.ts (own entries), test/conformance/open.json (own names leave `code`), test/fixtures/ (own operations: adding, correcting by the common file's section 4)
- test/conformance.test.ts, test/conformance/{run,context}.ts: only to repair a mistake in the runner; the report says which

## Do not change

- `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Rules

Rule 14: no search (the fixed line of the common file).

- `src/bid.ts` maps `WireBid` to strategy (campaign) and amount (ad set); TADFS08 uses it.
- Place ids are of our own form (`country:US`, `region:US:3847`, `city:US:2430536`, `zip:US:94304`); one function takes
  them apart, any other form throws. The country is always in them.
- **European places** (common file 2.13): the request goes out without payor and beneficiary, because the account's
  defaults are enough.
- **A category and a city:** Meta wants 25 km around a city too, and a city place has no radius. So with a category a city
  throws like a zip; the caller uses a radius place of 25 km or more.
- `distance_unit` `kilometer` is sent with every radius (Meta counts in miles without it); `location_types` never;
  `user_age_unknown` false whenever an age limit is set. An ad set's name has at most 400 characters, else it throws.
- `bid_strategy` is **always** sent: Meta's default without it is the one with a cap.
- `bid_amount` is the amount for one click or one result in Meta's smallest unit, never times 1,000. Meta's pages
  contradict each other here; a comment says so.
- createCampaign and createAdGroup send `requestId` as `repeatKey`.
- findTargets leaves out every type but country, region, city and zip.

## Tags

- `targets-facet:` places and interests work, every other facet throws; labels name region and country; a `subcity` is left out; the key of a zip is not doubled
- `campaign-paused:` PAUSED, AUCTION and budget sharing 0, whatever else the input holds
- `campaign-throws:` each case Q41.716 names, and a name that does not end with the marker
- `category-net:` with a category: age, gender, excluded place, zip, city and a radius under 25 km throw in campaign and ad set; `political` throws; radius places use the zone's country
- `category-none:` without a category Meta's value for none is sent
- `adset-end:` `end_time` always; a start of today or before is left out
- `adset-bad-end:` an end that is empty, impossible, before the start or past throws; no body holds an empty, 0 or past `end_time`
- `adset-advantage:` `advantage_audience` 0 for every goal; no switch for the shop here
- `adset-places:` no place throws; radius 1 to 80 km, always with `kilometer`; ages 18 to 65 with `user_age_unknown` false; each kind of place; `location_types` never
- `adset-throws:` `dailyMinor`, a facet other than interest, a name without the marker, leads or calls without the Page
- `adset-eu:` a German place builds, and no body holds `dsa_payor` or `dsa_beneficiary`
- `adset-language:` one language without a number drops the whole limit
- `bid-create:` each strategy and amount of Q41.723; `maxClickMinor` with leads or calls throws; the strategy is always sent; `maxClickMinor` 300 is `300`
- `create-repeat-key:` both creates send `requestId` in the header; a bad one throws
- `create-no-id:` a 200 without an id is `unknown`, `unknown`

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s06`, `node autobuild/steps/tadf-checks.mjs open s06` and `node autobuild/steps/tadf-checks.mjs fixtures all` pass: findTargets, createCampaign, createAdGroup are built and all their fixtures pass
- the report has the line `Verify: exit 0` and the lines `Rule 14:`, `Copied files:`, `Fixture corrections:`, `Shared ground changed:`

## Out of scope

- Ads and media (TADFS07); changing a bid (TADFS08).

## For the reviewer

- Could any input give a campaign that starts at once, has no end, or shows to people or places nobody asked for?
- Compare the special-category and European rules with the research and its page; both are law, not taste. A city, a zip or a small radius with a category must never go out.
