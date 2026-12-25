STATUS: DONE

# TADG repairs: the findings of the two reviews of 24 December 2026

The reviews: `autobuild/archive/TADG/reports/fable-isolation.review.md` (isolation) and `fable-money.review.md` (money). Everything is in the working tree; nothing is committed.

All paths are below `packages/ads-wire-google/` unless they say otherwise. Tests are in `test/repairs.test.ts` unless another file is named.

## Findings repaired

| Finding | What was done | Test |
| --- | --- | --- |
| Isolation 1 | A click id with a sign outside `A-Z a-z 0-9 _ . ~ % = + -`, or that reads like `customers%2F7`, counts as none: the next id or the hashes count, else `no_match_key`. A result's `key` that would hold the request back is refused alone (`text_not_valid`). | `isolation 1: the click id of a visitor` |
| Isolation 2 | `rowsOf` in `src/read.ts`, called by every search read. Every `resourceName` in the objects of a row that begins with `customers/` must be of the account of the turn. | `test/attacks.test.ts`, `attack: a row of a search that names something of another account, at any place` (every such name in every answer fixture of every read) |
| Isolation 3 | `accountNamed` takes `customers/` and a digit or `%`, whatever follows. `holdsPlaceholder` is the one check for `{{secret:`. A keyword gets `keyword_not_valid` alone; any other text is the refusal `text_not_valid` with its field. A cursor holding such a text is a `TypeError`, as every foreign cursor is. | `isolation 3: texts that keep a request back`; `test/account-of.test.ts`, `does not let the spelling ... through` |
| Isolation 4 | `findAccounts` keeps only names that end with ` [<marker>]`. | `isolation 4: an account is found by the marker at the end of its name only` |
| Isolation 5 | With `notify`, a refused `createLeadForm` gives class, code and field path with a fixed message. A code or field that is not of the right form, or holds six signs in a row of the key, becomes `not_shown` or null. | `test/attacks.test.ts`, `attack: Google says the key of the form in another spelling, or a part of it` |
| Isolation 6 | `accountOf` throws for a header other than the three of `request.ts` (exact name, and value for two of them) and for `customerId` or `customer_id` at any depth. It now also reads the texts of a Data Manager body. `login-customer-id` must be a number and is not compared. | `isolation 6: accountOf is a whole check by itself` |
| Money 1 | Notes on `readFigures`, `googleAds.accountCapFor` and `googleAds.readAccountBudget`; see "Google's pages" below. | `money 1: the surcharges of Google` |
| Money 2 | Wrong digits, and a currency nobody knows, are a `TypeError` in `build` and class `unknown` in `parse`. The wire's table holds all 177 codes and digits of `packages/money` (CLDR, not ISO 4217). A result whose own currency is unknown is refused alone (`currency_not_valid`). | `money 2: digits that are not those of the currency, or a currency nobody knows`; `test/results.test.ts`, `knows the same currencies as the platform, all of them and no other, with the same digits` and the two tests after it |
| Money 3 | An answer to a search without `fieldMask` is class `unknown`. Checked first: every search answer fixture has it, and Google's definition document (revision 20261216) says "FieldMask that represents what fields were requested by the user" and names no case without it. | `money 3: an answer that is not one to a search` |
| Money 4 | Budgets, bids and caps in JOD, TND and RSD are rounded down to Google's "Minimum unit"; below one unit the refusal `amount_too_small`. The three values are from Google's published table and its CSV, read on 2026-12-24. | `money 4: amounts in what Google bills` |
| Money 6 | Ages and gender of a search ad group are sent as exclusions, and a wrong age step is refused. The note says that places, languages, bid and end are the campaign's. | `money 6: the ages and gender of a search ad group` |
| Money 7 | Cost and campaign budgets are read rounded up; conversion values stay half up. | `money 7: what was spent or may be spent is read rounded up` |
| Money 8 | Every age limit, also a lowest age of 18, excludes people of unknown age. | `money 8: any limit of age leaves out the people of unknown age` |
| Money 9 | Only `APPROVED` rows count. A row without a status makes the answer class `unknown`. | `money 9: only an approved account budget is the one that runs` |
| Money 11 | Each criterion result must belong to the new campaign; the same for a new ad group. | `money 11: the limits in the answer are those of what was made` |

**The tests fail without the repairs.** Run against the source of HEAD, 79 tests of `repairs.test.ts` and `attacks.test.ts` failed, at least one for each finding. The tests for unknown currencies were written later and seen to fail first (8 failures). The one test that only checks three late notes was not run against the old source.

## Later messages of the coordinator, done

- Unknown currencies (above), with the table of `packages/money` and not ISO 4217.
- Notes on taxes, prepayment, places of a managed campaign, `largestMovableDaily`, and `user_location_view`. `largestMovableDaily` is not in the code of this branch; the name was checked in `docs/design/part-41.md` and `autobuild/specs/part-41/NOTES.md`.
- `docs/research/advertising-wire-google.md` section 9, "For TADG2". The two orders of the board were not read by me; they are given as the coordinator wrote them.
- Three lines in TADG-1 of `docs/HUMAN_TODO.md`: money 5, money 10, and spending by country.

## Google's pages

- **Surcharges:** <https://support.google.com/google-ads/answer/9750227>, opened and read on 2026-12-24. No value differs from the coordinator's list. The page also gives the rates before 2027-01-01 for France (2 %) and Italy (2.5 %), which the notes name because they hold today.
- **Taxes in the United States:** <https://support.google.com/google-ads/answer/2375370>, read on 2026-12-24: municipal taxes by the billing address of the customer, charged at the end of every month; Google collects the sales tax of Washington since 2026-01-01.
- **Not found:** a page that says in one sentence that United States tax comes on top of an account budget. Looked at: 2375370, 9750227 (it says so for surcharges, "plus any taxes"), 7054229 (account budgets, no word on tax), 1704418 and 2375373 (billing), and two searches of Google's help and developer pages.
- Whether the cost in reports holds the surcharges stands on neither page; the note says that the page is silent.

## Fixtures and expectations changed

Fixtures, all below `packages/ads-wire-google/test/fixtures/`:

| File | Change | Reason |
| --- | --- | --- |
| `createAdGroup/build.json` | six exclusions more; `confirmed` false | money 6, 8 (no page shows it on search, OP9) |
| `createAdGroup/answer.json` | six criterion results more | money 6, 11 |
| `createCampaign/build-age-to.json` | `AGE_RANGE_UNDETERMINED` more | money 8 |
| `readFigures/answer-fraction.json` | 12,345 micros are 2 cents, not 1 | money 7 |
| `createLeadForm/error.json`, `createLeadForm/error-headline.json` | the fixed message | isolation 5 |
| `sendResults/answer-refused-currency_not_valid.json` | another message | money 2 |
| `sendResults/answer-second-failed.json` | currency `XCG` for `XXX`, which is now refused before it is sent | money 2 |

New fixtures: `build-refused-amount_too_small.json` and `error-amount_too_small.json` for `setBudget`, `setBid`, `createCampaign` and `googleAds.accountCapFor`; `setBudget/build-rounded-down.json`; `createAd/build-refused-text_not_valid.json` and `error-text_not_valid.json`; `createAdGroup/build-refused-age_not_supported-search.json` and `error-age_not_supported-search.json`.

Expectations of existing tests that a finding turned round:

- `account-of.test.ts`: `customers/5 stars` now throws (isolation 3).
- `manager.test.ts`: `Old [<marker>], closed` is no longer found; the test uses `Old [<marker>]` (isolation 4).
- `results.test.ts`: click ids with quotes, accents or control characters count as none; the test of the byte limit keeps them for keys (isolation 1). HUF with 2 digits throws instead of counting with 2 (money 2).
- `figures.test.ts` and `create-campaign.test.ts`: rounding up; people of unknown age (money 7, 8).
- Tests that used USD with 0, 3 or 6 digits use a currency that has those digits; 4 (`UYW`) stands for 6, which no currency has (money 2).
- Hand-written answers of searches got a `fieldMask` (money 3). In the 200 ms test the page of 10,000 leads got one too, a page of 10,000 figures was added, and the test now also checks that these pages are really read.

## Deviations

- The choices that depart from the spec are the 16 lines `- TADG repairs: ...` at the end of `docs/DECISIONS.md`.
- `{{secret:` is looked for in the whole input, so a text in a member that Google has no place for is refused too.
- 15 codes of Google's currency table are not in `packages/money`: ANG BGN CSD DEM EEK FRF HRK LTL MTL ROL SIT SKK TRL VEB VEF. An account in one of them cannot be read or changed where an amount is involved. ROL and TRL also have a larger unit at Google and are left out of that table for this reason.
- `src/wire.ts`, the exports of `src/index.ts` and `package.json` are unchanged.

## Findings not repaired

- **Money 5** (a setting that Google ignored or changed) and **money 10** (a negative conversion value): left out by the brief, one line each in TADG-1.
- **Outside the package:** holding surcharges back in the funds check or the cap (money 1) is not done here. Google can still bill more than the cap.

## Commands

| Command | Result |
| --- | --- |
| `pnpm test packages/ads-wire-google` | 3131 passed |
| conformance test | `KAD14 33 of 33 operations (100 %)`, 603 fixtures used of 603 |
| measured `MAX_RESULTS` | 450 in one request: 246369 of 262144 bytes; 273719 with 50 more |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| scratch script with the repository's tsx: the transport's `checkRequest`, `checkAccount` and `staysInAccount` | all 42 requests from the inputs of the reviews pass; 232 of 234 build fixtures pass |
| `pnpm verify` | exit 0; 99932 tests passed, 63 skipped |

- **The two fixtures that `checkAccount` refuses** are `manager.createAccount/build-manager-above.json` and `manager.findAccounts/build-manager-above.json` (`other_account`): a manager above our own as login. Neither fixture was changed, so these requests are the same as before the repairs.
- **Full verify:** three runs were started and stopped by me before their end, once for a wording of mine and twice because a message changed the notes that the tests read. They showed no failure up to there. The fourth ran to its end, on the tree as it is now apart from this report.

Verify: exit 0 in 2446 s

Skipped: none beyond the live checks of TADG-1.

## After the review: the full runs on the merged tree

- First full `pnpm verify`, on main 2e056ed73: exit 1 in 2104 s, 1 failed of 106,291: `packages/records/test/rollup/store-answer.test.ts`, "memory-separate", timed out at 5 s. Outside this package; passes alone (47 of 47).
- Second, on main fccd63fb6 (4ec131447), with that file and `packages/records/test/owner/stored-totals.test.ts` held as in the keeper's commit 9bd16328a (order 516): exit 0 in 2067 s, 110,637 passed.
- Before the pull request both files were given back to `main`'s version. No full run was made after that: the tree differs from the verified one only by those two files being `main`'s own, and by this section and its line in `docs/DECISIONS.md`. GitHub's run on the pull request is the proof for the rest.
