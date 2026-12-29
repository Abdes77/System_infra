# TADGS03c · The fixtures of creating and changing

## Outcome

Every request that creates or changes something at Google stands as a fixture written from Google's pages, before the
code. TADGS07 to TADGS10 must build exactly these requests. A wrong amount or a missing exclusion here
would later spend a customer's money, so compare each with the spec twice.

## Read

- autobuild/SPEC.md: "Words", Q41.604 to Q41.606, Q41.613 to Q41.617, "Decisions taken by default"
- docs/research/advertising-wire-google.md: section 6 (it wins over the spec), section 3 (the operations below), 5 (OP1 to OP6, OP8, OP9, OP12, OP14, OP15, OP17 to OP19)
- packages/ads-wire-google/src/wire.ts; test/fixtures.ts, test/fields.ts and one folder of test/fixtures as the form

## Owns

- packages/ads-wire-google/test/fixtures/{createCampaign,createAdGroup,createAd,googleAds.createAssetGroup,
  googleAds.linkCampaignAssets,uploadImage,createKeywords,addNegativeKeywords,setStatus,setBudget,setEndDay,setBid}/
- test/fixtures.ts, fields.ts, fixtures.test.ts, extract-fields.mjs, v26-fields.json: corrections only, never to compare less, each named in the report

## Shapes that fixtures and code share

- One request is `{ mutateOperations: [ … ], partialFailure? }`; `partialFailure` only where said. Temporary ids are
  resource names with a negative number, counted from `-1` in the order the objects are created.
- `createCampaign`: `campaignBudgetOperation.create` (`…/campaignBudgets/-1`, name = the campaign's name, `amountMicros` as
  text, `period: 'DAILY'`, `deliveryMethod: 'STANDARD'`, `explicitlyShared: false`); `campaignOperation.create`
  (`…/campaigns/-2`, `name`, `status: 'PAUSED'`, `advertisingChannelType`, `campaignBudget`, `startDateTime`, `endDateTime`,
  `containsEuPoliticalAdvertising`, `geoTargetTypeSetting` both `PRESENCE`, the bid, the settings of the kind); then
  `campaignCriterionOperation.create` in the order places, excluded places, languages, ages, gender, negative keywords.
  An exclusion has `negative: true`; otherwise the member is left out.
- Demand Gen: `createCampaign` sends `demandGenCampaignSettings.upgradedTargeting: false`, so that places and languages hold on the campaign (OP17).
- `createAdGroup`: `adGroupOperation.create` (`…/adGroups/-1`, `campaign`, `name`, `status`; on search `type: 'SEARCH_STANDARD'`; on Demand Gen always
  `optimizedTargetingEnabled: false` (OP18), and `audienceSetting` as OP6 says), on Demand Gen then `adGroupCriterionOperation.create` for interests, ages, gender.
- `createAd`: `adGroupAdOperation.create` first; then, with `leadFormId`, `campaignAssetOperation.create` (`fieldType: 'LEAD_FORM'`); then,
  with `phone`, `assetOperation.create` (`…/assets/-1`, `callAsset` with `countryCode`, `phoneNumber` in E.164) and
  `adGroupAssetOperation.create` (`fieldType: 'CALL'`). `partialFailure: true` only when a link is in it.
- `googleAds.createAssetGroup`: one `assetOperation.create` per distinct text (`-2` and on, in the order headlines, long headlines,
  descriptions, business name), the `assetGroupOperation.create` (`…/assetGroups/-1`) before the links, then one
  `assetGroupAssetOperation.create` per use, texts first, then images, then logos. Image ratios: `1.91:1` `MARKETING_IMAGE`,
  `1:1` `SQUARE_MARKETING_IMAGE`, `4:5` `PORTRAIT_MARKETING_IMAGE`, `9:16` `TALL_PORTRAIT_MARKETING_IMAGE`; logos `1:1` `LOGO`. If Google's page
  demands another order, follow the page and say so in `note`. Status `ENABLED` only when group and ad are both `active`.
- `googleAds.linkCampaignAssets`: `campaignAssetOperation` for the form, a call asset with its `campaignAssetOperation`.
- `setStatus`, `setBudget`, `setEndDay`, `setBid`: `googleAds:mutate` with `update` and `updateMask` (its form: OP12), or `remove` with the
  resource name. `setBudget` has two operations: the budget's amount, then the campaign's `campaignBudget` (OP3 decides:
  if Google refuses the second, only the first; say so in `note`).
- `createKeywords` goes to `adGroupCriteria:mutate`, `addNegativeKeywords` to `campaignCriteria:mutate`, `uploadImage` to
  `assets:mutate`; their body is `{ operations, partialFailure }` (the image without `partialFailure`).
- Where an open point is answered no or not at all, write the safe branch the briefs of TADGS07 and TADGS08 name. OP5: `PRESENCE` is sent for every kind (refused by
  Google, the whole request fails and nothing runs); only when a page says that a kind cannot take it: `kind_not_supported`. OP6 no: `target_not_supported`; OP9 no: `age_not_supported` or `gender_not_supported`; OP19 no: `keyword_not_supported` for negative keywords on Demand Gen.
- A refusal is a build fixture too: the read of Q41.606. Its answer fixture is an `error-<code>.json` with `status: 200`.

At least, beside one build, answer and error fixture per operation: `createCampaign` for the three kinds, each bid
strategy, a radius, an age limit, a gender, a currency without decimals (JPY) and one refusal of each code of Q41.613;
`createAd` search and Demand Gen, with form, with phone, with a link that is there already, with a link that failed;
every kind in `setStatus` with all three statuses once; keyword answers where the second of three failed.

## Rules of this track

- No call to an advertising platform, no account, no key. Allowed is reading documentation:
  `developers.google.com`, `support.google.com`, Google's proto files on GitHub and the two public definition documents
  `https://googleads.googleapis.com/$discovery/rest?version=v26` and
  `https://datamanager.googleapis.com/$discovery/rest?version=v1` (curl; keep downloads in `.tmp/tadg/`).
- Every value in code, tests and fixtures is invented: accounts `1234567890` and `9876543210`, addresses
  at `example.com`, phones `+1 …555-01xx`. Never quote a value of an input in an error message.
- `src/wire.ts` is a fixed copy (`autobuild/CHAIN_E.md` difference 9). A mistake in the contract is no
  reason to change it: report `STATUS: BLOCKED` with the member and what is wrong.
- Change only what "Owns" names. Not `packages/ads`, another `packages/ads-*`, `packages/egress`,
  `packages/server`, `autobuild/**` (but your report), `docs/design/**`.
- The words deal, contact, company, companies (any case, as whole words) fail `pnpm check` in `src/**/*.ts`;
  such a vendor word stands in `src/vendor/words.json` and is read from there.
- Existing code first (builder rule 14). For anything generic (hash, phone number, time zone, base64) use the two
  dependencies or the language itself. For a request shape Google's page leaves open, look once at `google-ads-api` (MIT) or
  `@google-ads/datamanager` (Apache-2.0) for names; copy nothing, nothing from n8n, add no dependency. Say in the report
  what you looked at and used.
- A choice you had to make gets one line at the end of `docs/DECISIONS.md` under
  `## Final build, track TADG` (add the heading at the end if it is missing): `- <step id>: …`.

## How to prove it

- First: `pg_ctlcluster 16 main start` (safe to repeat). `node_modules` and the databases are there; if not:
  `pnpm install --frozen-lockfile`, `pnpm db:setup`.
- While you work run only `pnpm test packages/ads-wire-google` and `pnpm exec biome check --write packages/ads-wire-google`.
- Known failure on a fresh or rebuilt test database: `packages/server/test/limits/import-start.test.ts`. Run it alone before
  verify; if it fails, run `pnpm test tools/seed/platform.test.ts` once, then verify. Never touch those files.
- Last, when no file will change any more, run the full verify in the background:
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS03c.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS03c.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## Done when

- The twelve folders each have a `build`, an `answer` and an `error` fixture with page and date, and the cases above
- `pnpm test packages/ads-wire-google` passes (`fixtures.test.ts` reads the new folders; no unknown name)
- The report lists each shape marked `confirmed: false` and why
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Anything under `src/`; `setAccountCap`, the manager, figures, leads and results (TADGS11).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Open Google's pages and compare. Work out every `amountMicros` again by hand. Check that every created campaign is
`PAUSED`, has an end, an own budget with `explicitlyShared: false`, the political declaration, `PRESENCE`, and no
`paymentMode`; that every kind has its automatic texts switched off as OP4 says; that Demand Gen sends `upgradedTargeting: false` and `optimizedTargetingEnabled: false`.
