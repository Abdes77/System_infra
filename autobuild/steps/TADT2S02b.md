# TADT2S02b · Spending by country

- Mark: after TADM. It must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`).
- Requirements: orders 484, 513, 515, 517 and 529 of the board, in contract 5.26, 5.27 and 5.29. No requirement of the spec names it.

## Outcome

The binding can read what an account spent by country and day, and says plainly what TikTok did not assign to a country.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5` (the contract file: short names, gate, rules, what the plan settled)
- `docs/research/advertising-wire-tiktok.md`, "Spending by country"
- `packages/ads-wire-tiktok/src/{figures,paging,amount,call-to-action,index}.ts`, `packages/ads-wire-tiktok/test/figures.test.ts`
- TikTok's pages 1740302848100353, 1751443956638721 and 1759239462689793 (public documentation; no call to the API)
- `packages/server/test/advertising/platforms/tiktok/{speaker,speaker-types,speaker-read,fixture-check}.ts`

## Owns

- `packages/ads-wire-tiktok/src/countries.ts`; added lines in `packages/ads-wire-tiktok/src/{call-to-action,index,notes}.ts`; in `src/figures.ts` and
  `src/paging.ts` only what must be exported so that nothing is written twice
- `packages/ads-wire-tiktok/test/countries.test.ts`, `packages/ads-wire-tiktok/test/{members,imports,conformance}.test.ts` (added),
  `packages/ads-wire-tiktok/test/fixtures/tiktokAds.readSpendByCountry/`
- `packages/server/test/advertising/platforms/tiktok/speaker-countries.ts`, `speaker-countries.test.ts` beside it, one line in `speaker.ts`
  (`newParts()`)

## Do not change

- `packages/ads-wire-tiktok/src/wire.ts`; `readFigures`, its requests and its fixtures
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- `tiktokAds.readSpendByCountry`, effect `read`, beside the wire: input `{ from, to, cursor }`, at most 30 days; answer pages of
  `{ country: string | null, day, spendMinor, known: boolean }`. The request is that of `readFigures` for the account (`GET /report/integrated/get/`,
  `BASIC`, `AUCTION_ADVERTISER`) with the dimensions `advertiser_id`, `country_code`, `stat_time_day` and the metric `spend`. The same rules hold: the
  whole of every page, a list that was cut short is an error, amounts rounded up, wrong digits refused.
- **`known` is false in every row** until the live check TADT2-8 has shown that TikTok's country is the one where the ad was shown (order 534). One
  constant in the file decides it, `COUNTRY_IS_SERVED = false`, with the page and the live check beside it; a test fails when it is true while the
  point `country_served` of `live.json` is not `confirmed` (the test looks for the file and says so while TADT2S08 has not made it). With it true,
  `known` holds for two capital letters. `country` is given in both cases; `None`, empty or anything else gives `country` null and `known` false. The
  amount always stays. A row of another account
  is an error. Two rows for one country and day: an error.
- **`country` is TikTok's "Audience country or region code".** No page says that it is the country where the ad was shown. The notes say so,
  `confirmed: false`, and the operation's comment too.
- `splitByCountry(rows, accountSpend)`, pure, in the same file: per day the known countries, and `unassignedMinor` = every row that is not `known` plus what the
  account's own figure of that day has more than all rows. The rows together have more than the account: `differs` true, and nothing is taken off.
  Whoever sets a price counts `unassignedMinor` at the dearest rate: that is TADS's, not ours.
- Nothing calls it yet. It opens no request by itself, and no campaign is allowed or refused because of it: contract 5.27 stays.

## Done when

- fixtures first, with `source` and `confirmed: false`: one page, two pages, an unknown country, an empty report, a cut list, an error
- `countries.test.ts`: each rule above; 31 days refused; 1,000 generated reports: known, unknown and difference together are never less than the
  account's figure
- `members.test.ts` expects the new export; the tests that swap ids and damage answers run for it
- `speaker-countries.test.ts`: the check of TADT2S03a over the part; the real wire reads three countries, one without a name; today all of them are unassigned, and
  with the constant planted as true two are known
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tadm`, `node autobuild/steps/tadt2-checks.mjs contract`, `node autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests packages/ads-wire-tiktok
  packages/server/test/advertising/platforms/tiktok/speaker-countries.test.ts packages/server/test/advertising/platforms/tiktok/speaker.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S02b` exit 0; last, **builder only**,
  `node autobuild/steps/tadt2-checks.mjs save TADT2S02b` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`,
  `Provides:`, `Not confirmed:`, `Plan changes needed:`

## Out of scope

- The table of rates and who bears a surcharge (TADS, TADY); the entry in `transport/reach.ts` (TADT2S06); a schedule for reading.

## Review

By an agent that did not see the work, on Opus at high effort. Can spending vanish: a page left out, an unknown country dropped, a difference rounded
away? Does any text say that this is where the ad was shown? A reviewer does not run the full `pnpm verify` (contract section 1).
