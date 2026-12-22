STATUS: DONE

# TADLS14 · Harden

Verify: exit 0 in 1760 s (1521 test files, 57264 tests)

First full run, no test failed. It skips 48 tests, all in other packages. Nothing but this report changed after it.

## Defects found and repaired

Each has a test that fails without the repair, unless said otherwise.

1. **A result with an unknown `kind` was sent to LinkedIn as a conversion.** Only `lost` was held back. It throws now, and so does an unknown `consent`. Found by `injection.test.ts`.
2. **An unknown category of an ad group became `NOT_POLITICAL`**, without the protection of housing, employment and credit. It throws now.
3. **An answer about something else passed as a success.** `getObject` and `getAccount` did not compare the id. Another id is class `unknown` now.
4. **A list could go on for ever.** A page whose `nextPageToken` is its own token was a success; it is class `unknown` now. An empty cursor asked for the first page again; it throws now, like any empty value in an address.
5. **A 408 that names `BILLING_HOLD` said `not_applied`.** It is `transient` with `outcome: 'unknown'` now.
6. **A line break inside LinkedIn's words changed the class** ("not\nauthorized" was `auth`, not `permission`; "daily\nlimit" was `rate`, not `quota`).
7. **`accountOf` gave "no account"** for an organization in the place of the account, for the path in another case, and for the host with a dot at its end. The first throws, the other two are read.
8. **`setEndDay.parse` threw** when the response itself was missing. It is an error answer now.

The size of a list answer is under "Fixtures changed". The decisions are six lines in `docs/DECISIONS.md`.

## Done when

- `node autobuild/steps/tadl-checks.mjs kad14`: `tadl kad14 ok`; `words`: `tadl words ok`; `contract`: `tadl contract ok`; `scope`: `tadl scope ok`
- `node autobuild/steps/tadl-checks.mjs tests parse-never-throws.test.ts injection.test.ts conformance.test.ts surface.test.ts account-of.test.ts`: `Exceptions of parse: 0 of 5000`, `KAD14 28 of 28`, `1632 tests passed`, `tadl tests ok`
- `Open points:` and `Unconfirmed shapes:` are below.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, run again after the full run
- `node autobuild/steps/tadl-checks.mjs save TADLS14`: the `Verify:` line above, `tadl save ok`

## The new and stricter tests

- `parse-never-throws.test.ts`: 5,000 cases, split by operation, every status from 100 to 599. A temporary copy with other seeds ran 150,000 cases without a finding. That was before repairs 1 (`consent`) and 2 and before the marker was also put inside a named batch entry.
- `injection.test.ts`: every text and every null of the context and the input of all build fixtures, one at a time. The slowest test took 0.6 s alone.
  - A blank or typed `query` of `findTargets` is compared with a harmless one of the same sort, because nothing typed asks for the whole facet.
  - For `uploadUrl` the names in the query are not compared: it is LinkedIn's own address, and `images.test.ts` holds what it may be.
- `conformance.test.ts`: any missing or unknown operation, fixture, page, day or note fails; the test removes each one and looks. A rounded number in an `input` fails too.
- `surface.test.ts`: exactly the 23 and the 5 names, exactly 29 notes.
- `imports.test.ts`: stricter, see the open point of TADLS02.
- Changed helpers in older tests: `objects.test.ts` and `accounts.test.ts` now ask for the id of their sample, because of repair 3. No assertion was removed.

48 deliberate breaks of `src`, one at a time, each made at least one test fail. The table names the test for each settled question:

| Question | Test that fails when the code does otherwise |
| --- | --- |
| 3 `distribution` | `ads.test.ts` "is never distributed" |
| 4 facets, the four refused place forms | `targeting.test.ts` "refuses a country group / a country / a state / a region as a place", "refuses the target job_function …", "age and gender" |
| 7 the 204 to a batch | `changes.test.ts` "is ok only as a 200 …", "that names no ad group …"; fixture `setEndDay/error-several-no-content.json` |
| 12 the image's id | `images.test.ts` "gives the id … from the address"; `restli.test.ts` "there and back" |
| 13 question fields | `leads.test.ts` "asks with LinkedIn's own words …" (new; only fixtures held it before) |
| 14 URN of a form, `lla` in the conversion's URN | `ads.test.ts` "labels …"; `leads.test.ts` "walks every page once …"; `restli.test.ts` "llaPartnerConversion: there and back"; fixture `sendResults/build.json` |
| 17 a draft ad group | `create.test.ts` "sends paused as DRAFT", "sends a draft with its start …" |
| 18 no typeahead for three facets | `targeting.test.ts` "asks for … by adTargetingFacet", "filters, then cuts" |
| 20 `CANCELLED`, reviews, hold reasons | `objects.test.ts` "a status", "a review" |
| 22 408 and 412 | `errors.test.ts` "a status"; `changes.test.ts` "only 204 is ok" |
| 23 a disabled rule | `results.test.ts` "leaves out other methods and disabled rules …" |

All but 13 had their test already.

## The four requests that cost money, read again

I read `createAdGroup`, `setBudget`, `setBid` and `setEndDay` once more against LinkedIn's page of LinkedIn campaigns, with the pages of bid combinations, error responses and campaign groups (22 December 2026, version 202611). All four match what the pages show; nothing was changed.

- `createAdGroup`: every required field is sent, the daily budget is per day in UTC, the end is exclusive. Each bid uses the cost type of the page.
- `setBudget`: the form of the sample; 204 is the success.
- `setBid`: `unitCost` and `optimizationTargetType` always go together, as the page recommends. A patch of `costType` is still not shown.
- `setEndDay`: the nested patch is still shown only for `offsitePreferences`. The page restarts a `COMPLETED` LinkedIn campaign only with `status`, end and start together, which this wire does not do; the note says so.

Fixtures changed: 13 build fixtures, only the added member `maxResponseBytes` 8,388,608. It is a limit of ours, so there is no sentence of the vendor.

- `listObjects`: `build-ad.json`, `build-ad-group.json`, `build-ad-whole-account.json`, `build-campaign.json`
- `getObject`: `build.json`, `build-ad-group.json`, `build-campaign.json`
- `findByMarker`: `build.json`, `build-ad.json`
- `findTargets`: `build-audience.json`, `build-facet.json`, `build-facet-query.json`, `build-typeahead.json`

How the lists were worked out, against 1,048,576 bytes:

- `findTargets` is added beyond the brief's three: the facet finder has no pages, LinkedIn's sample shows `count` 2147483647, and no greatest number of rows is named.
- `listAccounts`, `manager.findAccounts`: 100 rows leave 10,485 bytes each; LinkedIn's sample has about 500. Unchanged.
- `listIdentities`: 100 rows of about 150 bytes. `manager.identityState`: 500 rows leave 2,097 bytes each, for about 150. Unchanged.
- `readFigures`, `listLeadForms`, `listLeads`, `listConversions` had the limit already.

These are estimates from the samples of the pages; no real answer was measured.

## Written twice, or used by nobody

Merged: the path of an ad account (6 places), the old and the new paging, reading an id that is a number or a text (4), the check for an empty text (3), the length of a day (3), the most decimals of a currency (2), the reading of `ctx.now`, the percent-decoding. No longer exported: `readAccount`, `TargetingCriteria`. `RestRequest` stays exported, a test uses it.

Rule 14: no search; this step implements nothing generic. Nothing copied, no package added.

Open points:

Closed here:

- TADLS02: aliases (`const f = fetch`, `Date['now']()` and the like) are refused by `imports.test.ts`.
- TADLS03: gaps fail now; a number above the safe range in `input` is refused; wrong words in a fixture are caught because every operation has code; `RUNNABLE` has its test.
- TADLS04: 408 with `BILLING_HOLD`, words broken by control characters, an organization in the account's path, the host with a dot, the path in another case, an empty value in a list.
- TADLS05: `WIRE_NOTES.listIdentities` says that a 401 there can mean wrong fields.
- TADLS06: the size of a list answer; `getObject` compares the id.
- TADLS07: `WIRE_NOTES.createAdGroup` says that ages are widened and that `en-GB` throws.

Decided, stays as it is:

- TADLS01: the two briefs that did not match were settled in TADLS07 and TADLS07b; its report names five pages too few.
- TADLS04: a JSON body that names one member twice, and an account under another query name. No request of this wire has either: `JSON.stringify` writes a member once, and `injection.test.ts` holds the query names.
- TADLS04: a name whose first visible character is longer than the room is cut to its marker.
- TADLS05: an empty page ends the old paging even with a `next` link (contract, section 4).
- TADLS06: an end that cannot be read looks like no end, the careful side.
- TADLS07: a firm size that is none of the nine is left to LinkedIn; a refusal creates nothing.
- TADLS10: a negative amount makes the figures unreadable.
- TADLS11: a person's name in an error text would not be masked; no page shows one.

For the live check (TADL2):

- TADLS03b, TADLS07b: a campaign that starts today may be refused as `DATE_TOO_EARLY`.
- TADLS05: the page of roles shows no error body, although `listIdentities/error.json` is `confirmed: true`; its note says so.
- TADLS10: an account with more than ten rows in a window against Campaign Manager. The samples for demographic pivots have a `next` link and `readFigures` does not read `paging`, so figures cut short by LinkedIn would go unseen below 15,000 rows. Also what `DAILY` gives for a day older than six months.
- TADLS11: how a question left empty comes back (now in `WIRE_NOTES.listLeads`).
- TADLS12: whether a 201 to results can hold a refusal of one entry.
- TADLS13: whether `identityState` gets rows of other members.

For other tracks and the orchestrator:

- TADI (TADLS11): the key of `tenant.ads_lead_receipts` must hold the time of the lead, else a second form of the same person is lost.
- TADC (TADLS12): never build a key, click id or lead id from a phone number; they leave as they are.
- TADK, TADL2 (TADLS07b): days times the daily budget is not a promised limit; `pacingStrategy` is a decision for the spec. `setEndDay` does not restart a `COMPLETED` ad group (TADLS09).
- `tadl-checks.mjs package` still expects `maxResults` 250 and fails when run by hand; the measured value is 300 (TADLS12).
- Still owed from the reviews: the second looks of TADLS07, TADLS07b, TADLS11 and TADLS12 marked `Fable owed`.

Unconfirmed shapes:

Notes with `confirmed: false` (11): `findTargets`, `createCampaign`, `createAdGroup`, `createAd`, `setBid`, `setEndDay`, `uploadImage`, `createLeadForm`, `listLeads`, `manager.createAccount`, `manager.identityState`.

Fixtures with `confirmed: false` (36):

- `createAd/build.json`, `build-leads.json`: `distribution`; `leadgenCallToAction` in `createInline`. `error.json`: the body
- `createCampaign/answer.json`: the status 201 and `x-restli-id`. `error.json`: the path of the field
- `createLeadForm/build.json`, `build-order.json`: `state` `PUBLISHED` on creation
- `findTargets/build-audience.json`: a finder for audiences
- `getObject/error.json`: the text of an error with `BILLING_HOLD`
- `listIdentities/answer-older-form.json`, `manager.identityState/answer-older-form.json`: the older URN of an organization in a page role
- `listLeads/build.json`, `build-next.json`: `count`, `start`, the form of `submittedAtTimeRange`. `answer-named.json`: `name` in an answer
- `listObjects/error-quota.json`: the text of a day limit
- `manager.createAccount/answer.json`: the status 201
- `manager.identityState/build.json`: `count` 500. `error-truncated.json`: fewer rows than asked for
- `readFigures/answer-number.json`: amounts as JSON numbers. `error.json`, `error-too-early.json`: the body, the path of the field
- `sendResults/build-nothing-to-send.json`, `answer-nothing-sent.json`: an empty `elements`, never sent
- `setBid/build.json`, `build-automatic.json`, `build-leads.json`, `build-target.json`: a patch of `costType`; the last also `CAP_COST_AND_MAXIMIZE_LEADS` with leads
- `setEndDay/build.json`, `build-several.json`: the nested patch. `answer-several.json`, `error.json`: the status 200 of a batch. `error-several-no-content.json`: a 204 to a batch
- `setStatus/error-ad-in-review.json`: the body
- `uploadImage/build.json`: `Content-Type`. `answer.json`: the image's id in the address. `error.json`: the body

Deviations:

- `findTargets` got the larger limit too, and `getObject`, `getAccount`, the page token, `kind`, `consent` and the categories became stricter than the earlier briefs ask. All are in `docs/DECISIONS.md`.
- A 408 that names `BILLING_HOLD` departs from the table of Q41.1008, by settled question 22.
- Older tests of the package were changed where a repair needed it (listed above).

Skipped: none. No request went to `api.linkedin.com`; the live points above belong to TADL2, and TADLS15 writes their `docs/HUMAN_TODO.md` line.
