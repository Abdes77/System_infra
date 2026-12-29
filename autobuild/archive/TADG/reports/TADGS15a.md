STATUS: DONE

# TADGS15a · The whole package and its conformance test

`@erp/ads-wire-google` exports one finished `wire`, `WIRE_NOTES`, `googleAds` and `IMAGE_LIMITS`. `test/conformance.test.ts` walks over all 33 operations through that entry.

Verify: exit 0 in 1608 s

One full run, the first; no file changed after it but this report. (1,608 s is above the 1,000 to 1,400 s the brief calls normal; nothing failed and no limit was raised.)

## Done when

- **`pnpm test packages/ads-wire-google/test/conformance.test.ts --reporter=default`** passes: `Tests 173 passed (173)`, `Duration 3.08s`, no test over 0.3 s. It prints
  `fixtures: 590 used, 590 on disk`, the table of KAD14 and `KAD14 33 of 33 operations (100 %)`.
- **Exactly four values, no cast.** The plan's `node -e` check of the exports, the 25 + 3 + 4 operations, the notes and the constants exits 0. `export const wire: AdsWire = {…}` has no cast;
  `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` pass.
- **Seams mended.** See "Repairs". Whole package: `Test Files 33 passed (33)`, `Tests 2948 passed (2948)`.
- **Plan changes and other tracks:** below.
- **`pnpm verify` ran to its end:** last line of `.tmp/TADGS15a.log`: `exit 0 in 1608 s`.

The test was broken on purpose and failed each time, then undone: a note taken out (2 tests fail), another account in the names of `change.ts` (`setStatus`, `setBudget`, `setEndDay` and
`setBid` fail), a `parse` that throws in `keywords.ts` (3 fail), a read that builds a `mutate` address (3 fail).

## Found and repaired

`linkCampaignAssets` took an answer for success when the resource name of a link was a number or an object, not a text. The wrong-typed answers of the conformance test found it.
`failureOf` in `src/create/links.ts` now counts only a text; anything else is class `unknown`, outcome `unknown`. Three new cases in `test/create-ad.test.ts` hold it. `createAd` uses the same function.

## Repairs in other files of the package

None of these changes a request or the meaning of an answer; no existing test was changed.

- `figures.ts`, `objects/rows.ts`, `objects/sources.ts`: one `idOfCampaign` and one `CAMPAIGN_FIELDS` (those of `figures.ts`).
- `cursor.ts`: `lastIdOf`, `risen`, `nextPageToken` instead of the same lines in `conversions.ts`, `leads.ts`, `manager.ts`, `objects.ts`, `figures.ts`, `accounts.ts`.
- `accounts.ts`, `manager.ts`, `ids.ts`: one query and one reader for the accounts below a manager (`clientsQuery`, `clientsIn`), one `accountIn` for `customers/<number>`.
- `errors.ts`, `create/links.ts`, `keywords.ts`: one `decidingOf`.
- `create/campaign.ts`: `madeIn` instead of its own `madeId`; `dailyMicros` is now used by `change.ts` too.
- `create/ad.ts`, `create/asset-group.ts`, `create/campaign-links.ts`, `create/links.ts`, `create/settings.ts`: one check of images, one `ad_not_complete`, one refusal of lead form and phone on Demand Gen, one `optedOut`, one `pathFields`.
- `create/criteria.ts`, `create/ad-group.ts`, `keywords.ts`: one refusal each for targets, for a keyword that is not valid and for excluded keywords.
- No longer exported, because nobody imports them: `PostOptions`, `LinkOwner`, `GOOGLE_SEARCH_ONLY`, `MADE_BY_GOOGLE`.

Error codes have one form: the wire's own in small letters with `_`, Google Ads `<group>.<CODE>`, Data Manager its reason in capitals.

These exports are imported by a unit test and by no other file of `src`; they are used inside their own file and stay, so that no test had to go: `accountOfClient`, `OperationParts`, `isLinkThere`,
`Bid`, `languageNumber`, `ERROR_CLASSES`, `cleanText`, `CreateAssetGroupInput`, `LinkCampaignAssetsInput`.

Fixture corrections: none.

Existing code: this step joins what is there and is specific to the package, so nothing was searched, no page was opened, nothing was copied and no dependency was added.

Deviations:

- **`confirmed` is false in all 33 notes.** The brief wants false when a fixture's is, and each operation has at least one such fixture, most often the error, because no page of Google shows a whole error as REST
  sends it. The column "confirmed" of the KAD14 table therefore counts fixtures (`34 of 51`), and the notes say in words what else is open.
- **"Throws when one account number in the body is exchanged"** cannot hold for `sendResults`: the one destination is the only thing that names the account, so `accountOf` gives the exchanged account, which the
  server compares with the tenant's. Two different destinations throw. The test holds both. Operations whose body names nothing of the account (queries, `uploadImage`, `createLeadForm`, `createConversion`,
  `manager.createAccount`) are written out in the test, so none is passed over silently; for these the number in the address was exchanged.
- The notes have the refusal codes the fixtures show; the test compares them.
- `src/index.ts` takes `apiVersion` and `hosts` from the constants in `src/request.ts`.

Three lines in `docs/DECISIONS.md`.

Skipped: nothing. The live checks are TADG-1 (`docs/HUMAN_TODO.md`, written by TADGS16b); nothing was sent to Google.

Plan changes needed:

- TADGS15b: one point to add under "Answers". The names of links in an answer (`campaignAssetResult`, `adGroupAssetResult`) are checked to be texts, but not to be of `ctx.accountId`, so `linkCampaignAssets`
  takes a link of another account for done. All other changes compare the account.
- TADGS16a: none.
- TADGS16b: in `docs/HOWTO.md`, `apiVersion` is `API_VERSION` of `src/request.ts` now; only `API_VERSION` there and `apiVersionSunset` in `src/index.ts` are changed. The addresses with `/v26/` in
  `test/fields.ts` and in the fixtures change too.

For other tracks: (everything is in `WIRE_NOTES`; beyond the spec's list)

- **TADS:** an asset group is listed as an ad group and as its one ad: one thing, count its spending once. A page of `listObjects`, `findByMarker` or `readFigures` can be empty and still have a `nextCursor`.
  `getObject` can give a campaign another id than the one asked for: keep the new one. `sharedBudgetId` must be looked at before `setBudget`. Ask for figures of at most 31 days at once, and read earlier days again.
  An age limit with a lowest age of 18, or only a highest age, lets in people of unknown age.
- **TADG2:** `accountCapFor({ billingSetupId, accountBudgetId })` gives the operation, the other three are operations. `spentMinor` comes only from `readAccountBudget`, 0 for a first budget; read the budget again
  after the approval (C14). `linkCampaignAssets` is for Performance Max only. A repeated link of a phone number makes a second one.
- **TADH:** both scopes. `accountOf` gives null only for the first turn of `listAccounts`; compare what it gives with the tenant's account, because for Data Manager it reports another account and does not throw.
  A 409 `ABORTED` of Data Manager is class `conflict`, though Google allows a repeat. Never log the body of `createLeadForm`. Take `maxResponseBytes` (up to 8 MiB) from the request. The Data Manager limits are for our whole project.
- **TADI:** it is **not confirmed** that a notified and a polled lead have the same id (OP21), nor that `routeId` is the form's id. Make leads only from `listLeads`; the notification is a bell. Keep `from` and `now` the same
  through the pages of one list. `createLeadForm` works only after a person has accepted Google's terms in the account.
- **TADC:** `maxResults` is 450. `key` and click ids go out as given: no e-mail address or phone number in them, a key of at most 64 characters. One result with an empty key, unknown kind or negative amount makes `build` throw for
  the whole request. After one wrong result, send the others (`not_processed`) again without it. A new conversion takes results only after about six hours.
- **TADM:** `createAccount` sent twice makes two accounts: after `unknown` look with `findAccounts`, and again some minutes later. The way to pay is not set by it. `closeAccount` is always refused; pause the campaigns first.
