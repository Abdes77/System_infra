# TADF2S08 · [after TADR] Registration, `live.json`, `raising.ts`, `onError`, readiness

Brief to be corrected from TADF2S05a.

## Outcome

Meta is a registered binding in local environments, and in no other: `everPassed` is false. It is registered through the shared list, whose wrapper holds the rule that a managed row names places in the United States only, never past it. Staff code can ask how ready it is. Every operation is listed as raising or not.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1501 Q41.1502 Q41.1508.2 Q41.1512 Q41.1549 Q41.1553.4 Q41.1556.2 Q41.1557`
- `packages/server/src/advertising/binding.ts`, `platforms/{index,live-file,managed-places}.ts` and the wrapper beside it, `platforms/meta/*.ts`
- `packages/server/test/advertising/platforms/meta/cases/`: `raising.json`, `errors.json` and their readers

## Owns

- `P/index.ts`, `P/raising.ts`, `P/errors.ts`, `P/live.json`, `P/lead-subscription.ts`, `P/steps.ts` (only `nextStep` as `defaultStep`, so that the binding can be registered; S09a fills it)
- `packages/server/src/advertising/platforms/index.ts` (one line in the list, the readiness of this platform); `.env.example` (`META_APP_ID` and `OAUTH_META_ADS_ID`, each only when it is not there yet: `pnpm check` wants every variable that code reads)
- `PT/index.test.ts`, `PT/raising.test.ts`, `PT/errors.test.ts`, `PT/live.test.ts`, `PT/lead-subscription.test.ts`, `PT/kit.ts` (hands over the real `entry`)

## Do not change

- `PT/cases/**`, `P/cap.ts`, `P/countries.ts`, `P/names.ts`, `P/fresh.ts`, `P/person.ts`, `P/pages.ts`, `P/texts.ts`; `packages/server/src/advertising/platforms/managed-places.ts` and its wrapper.

## Settled

- **No wire without the rule of the United States, and no copy of it** (order 616). `P/index.ts` exports our entry for the list in `platforms/index.ts`: `{ binding, live, raising, isUsPlace, start? }` (no `hardLimit`: Meta's limit is the account cap). `isUsPlace` is that of `P/countries.ts`; the shared start wraps our `nextStep`. Nothing in `P` calls `registerAdsBinding` itself, judges a circle or asks whether a change raises.
- `binding` is frozen; `connectorKey` `meta_ads`, `feature` `advertising.meta`, `leads.pollMinutes` 5, `results.waitMinutesAfterClick` 0, `figureDays` 30; `joins`, `sameId`, `prepare` left out; `namesAlways` false; `capAvailable` true.
- `live.json`: `apiVersion` of the wire, `checkedOn` null, `everPassed` false; all points of Q41.1549 and Q41.1557 `open`, and `country_served` and `us_zip_abroad`, `open` too (no money points: no request depends on them); `money` exactly `cap_unit`, `cap_restart`, `cap_smallest`, `cap_text`, `budget_unit`.
- `capAvailable` true needs `capCounter`, or the start throws: a read `metaAds.readAccountCounter` whose `keep` gives `{ counterMinor, limitMinor, counterId }`; `counterId` is the account's own id, because Meta has one count for good. `build` throws for a currency we do not know or wrong digits, `parse` gives `bad_currency` (report of TADF2S04h): neither ever becomes a count.
- **What "no limit" means at Meta:** spending without end. The binding says so, and that a first limit works only after 15 minutes, in the member S05a names (ask 27); the core then lets no managed start out before.
- `countrySpend` of the binding: `metaAds.readSpendByCountry`, 30 days; the rows go through as they are, `known` false in each while `COUNTRY_IS_SERVED` is false; no sum is given.
- **The bell for leads** (`P/lead-subscription.ts`, TADF2S04h). For a Page it gives the reading (`readPageFields` with our app's id from `OAUTH_META_ADS_ID`) and, for what was read, one of: nothing to do; `subscribeLeads` with `seen`; the need `lead_subscription`. After an unclear reading there is no request to give. It becomes the optional member `leads.subscription` of `AdsBinding` (with TADS for its TADSS07b; S05a, point 17); without that member it stands alone. The lock for each Page is TADI's helper: whoever calls holds it from the reading to the write, nothing of it is in `P`. Without `OAUTH_META_ADS_ID` it gives nothing, and polling goes on.
- `OAUTH_META_ADS_ID` equal to `META_APP_ID` (both set): the wire is registered without `subscribeLeads`, `P/lead-subscription.ts` gives nothing, and `openPoints` holds `one_app_for_both`. The variables are read when the binding registers, in `P/index.ts` alone. A missing `ourLegalName`
  adds `our_name_missing`, one of more than 512 characters `our_name_too_long`. Nothing here may stop a server from starting when a variable is missing.
- `onError` is asked by the core only for `invalid`, `permission`, `policy` and `notFound` (Q41.1519.3); it calls `personFor` and adds `kind: 'person'`, `holds: 'change'`; null for all else. `bad_currency` is our own code for a pair of currency and digits that is wrong (TADF2S04e): null too, it is nobody's to settle but ours.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S08.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S08 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Provides:`
- through the **registered** binding, with the cases of `order.json`: a managed campaign, ad set and start for CH, for DE, for a circle around Basel written as US and for one of 81 km send nothing and end `place_not_allowed`; a higher budget and a later end day abroad too; `places: null` refuses all of these. A pause, a removal, a lower budget, an earlier and a first end day of a managed campaign in DE, and each with no plan in `facts`, **are sent**. The same connected go on. What the shared rule does otherwise is `STATUS: BLOCKED` with the case: it is not repaired here
- `live.test.ts`: `COUNTRY_IS_SERVED` of the wire is false while `country_served` is not `confirmed`; a planted `true` fails. Registration: the values of Q41.1501; local yes, `production` no; twice does nothing; with `everPassed` true and one money point open nothing raises (TADR's `moneyFactsHold`)
- `raising.ts` equals `raising.json` (40 operations), with a reason for each; an operation of the wire or an extra without a line fails
- `errors.test.ts`: every row of `errors.json`; the platform's text reaches no result
- one app for both, two apps, one variable missing; the bell: every row of the table of TADF2S04h through `P/lead-subscription.ts`, and after an unclear one no request that writes exists
- the import rule of Q41.1508, 1 holds for `P` (TADR's test); `node autobuild/steps/tadf2-checks.mjs tests` with the test files of this step and `T` pass
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S08` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- The order of requests (S09a, S09b), the row in `capacity/defaults.ts` (S21).
