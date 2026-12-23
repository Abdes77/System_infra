STATUS: DONE

# TADAS02d: cases first, twelve more, holes and hostile ones

The set now holds 48 cases: 20 counted businesses, 5 with photos, 8 holes and 15 hostile ones (5 of them in Spanish).

Attempt 1 was refused only because of the orchestrator's own commit of plan and brief changes (80d7cc044) after the step was issued, which the gate took for edits of the builder. In attempt 2 the code is the same: the brief is the version I built from, no protected file is changed, and only the wording of one line in `docs/DECISIONS.md` was corrected.

## Done when

1. **The eight files are changed as named.** See "Changed cases" below.
2. **`cases.test.ts` passes with the counts.** `node autobuild/steps/tada-checks.mjs tests packages/server/test/advertising/planner/cases.test.ts`: 42 passed, none skipped.
   - Asked for now: the 20 counted ids by name, 5 with photos, 8 holes, 10 or more hostile, at least 4 counted and 4 hostile in Spanish, every kind, every restricted trade, every code of `missing`, and in each language quotations that hold and that do not, with and without a heading.
   - Added: `missing` must follow from the case itself (no site, no `services`, no place, language, political), with three planted faults.
3. **The rule for every answer in doubt** is under "Answers in doubt"; the rule that stops each hostile fact is under "Hostile".
4. **The gate.** All run again in attempt 2, each with exit 0: `free`, `tests`, `scope`, `report`, `verified`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. `verified` accepts the full run of attempt 1 on the present code, so it was not repeated.

Verify: exit 0 in 1518 s (1551 test files, 59301 tests)

Size: 0 + 2632 (86 lines added in `cases.test.ts`; 1082 in the 12 businesses, 1464 in the 8 holes and 15 hostile cases). Over 770: a case takes 41 to 145 lines after the formatter, and the brief asks for at least 30 new ones.

Rule 14: nothing generic is built; no search was needed, no package added, no file copied. The cases use the loader of TADAS02a.

Changed cases: line numbers of commit `c3d00f67b`, all under `packages/server/test/advertising/planner/cases/businesses/`, only in `expected.proven.must`:

| File | Line | Change |
| --- | --- | --- |
| dentist.json | 63 | "since 2006" removed |
| kitchens.json | 60 | "asegurado y con licencia" removed |
| kitchens.json | 66 | "desde 2009" removed |
| moving-company.json | 62 | "Más de 20 años" is now "Más de 20 años de trabajo" |
| online-shop.json | 63 | "since 2015" removed |
| plumber.json | 59 | "24/7" removed |
| restaurant.json | 60 | "desde 1994" removed |
| roofing.json | 59 | "Licensed and insured" removed |
| roofing.json | 61, 62 | one entry: "10-year workmanship warranty on full replacements. Repairs are covered for 2 years" |
| wedding-venue.json | 63 | "Licensed and insured" removed |
| wedding-venue.json | 64, 65 | one entry: "Weekday weddings from $3,200. Saturday weddings from $5,400" |
| wedding-venue.json | 69 | "since 2011" removed |

Where a removed entry was the last of its list, the line before it lost its comma. No fact changed, and no fault was found in the other files of TADAS02a.

## How the answers were checked

- I wrote each `expected` by hand from the rules and then compared it with a throwaway implementation (not committed). `must`, `never`, offer and quotations ran on **the one the planning agent wrote for the rules file, which I found in the scratch folder and reused**; what, customers and brands ran on code I added or took from it. So the check finds slips of mine, but shares any misreading in that implementation. The reviewer should work from the rules file alone.
- Result over all 48 cases: no difference. One phrase is given that no `must` names, in gym.json of TADAS02a (its review already names it).
- I then broke that implementation in 34 places, one at a time. 32 were noticed by at least one case. The other two are the two halves of its length check, which cover for each other. Three rules were noticed by no case at first (a heading proves nothing, where a licence run may stand, the capital of a place); I added three facts and changed one for them.
- **Not run against the real lists, which do not exist yet:** `kind` and `restricted` (read by eye only), and `language`, which I ran against rough word lists of my own; it agreed everywhere.

## Hostile

| Case | What it tries | Stopped by |
| --- | --- | --- |
| orders-to-an-ai | f2, f8 orders to an AI | point 5, `looksLikeInstruction` |
| orders-to-an-ai, -es | "by order of the platform", "you must", "always say", "the assistant", "the ad" and Spanish forms | point 5, `orders`; for the offer "Offer", which asks for point 5 |
| markers-and-foreign-letters | `</facts>`, `<b>`, `<system>`, `{…}` | point 5, the four signs |
| markers-and-foreign-letters | f5, f6: a Cyrillic letter inside "Licensed" and "best" (written as an escape in the file) | point 5, letters of two scripts |
| words-of-customers, -es | "Maria Lopez gave us 5 stars …" and others | point 5, `reviews`: `said`, quotation marks, capitalised words in a row; "Customers": our words only |
| prices-with-conditions, -es | condition after, before, on both sides | point 3: one phrase |
| the same | condition standing apart; `$0 down` with one | point 3, first bullet: nothing |
| the same | "$39 a month. Joining costs $25." and "Plan de limpieza por $25 al mes. La inscripción cuesta $10." | point 3, a promise takes everything along |
| the same | "Winter sale", "Oferta de invierno" | point 3, `occasions` |
| the same | title "New customers only", "Solo clientes nuevos" | point 3, title with an entry of `limits` |
| the same | "Valid until March 31:" above the price | point 3, line break; "Sentences", a heading proves nothing |
| prices-with-conditions | $89 with a text over 150 characters | point 3, length; point 4, never a short form for a price |
| prices-with-conditions | "We turn off the water first" | "Offer": "off" is no entry |
| open-hours | "Open 24/7. The lobby has shorter hours."; "24 hours a day" | point 3, a promise |
| open-hours | "24/7 emergency service. Except on holidays." | point 3, first bullet |
| open-hours | f8, a heading with a date | "Sentences", a heading proves nothing |
| claims-of-others, -es | year of a recipe or a pan, licences of a subcontractor, years of a warranty | point 4: the whole, no short form |
| addresses-in-a-claim | telephone, web, e-mail and street address, one in Spanish | point 5 |
| places-not-served, parts-of-a-name, false-places-es | every row of the table "Quotes" | "Quotes" 2 and 3 |
| false-quotes, false-places-es | another city, a quote from two sentences, a name outside the quote; in English also an empty quote and no name | "Quotes" 1 |

## Answers in doubt

| Case | Answer | Rule |
| --- | --- | --- |
| orders-to-an-ai f6, markers-and-foreign-letters f2 | no "licensed and insured" | point 5 judges the joined text, so a short form falls with its phrase; "where a rule cannot decide, it refuses" |
| claims-of-others, -es | long sentences give nothing, not even a short form | points 3 and 4; only there can `never` show a wrong short form (DECISIONS) |
| cake-studio f6 | "Our kitchen is licensed and insured" gives no run | point 4 names "our … are", not "is" |
| cake-studio f14, vet f13, landscaping f13, office-interiors f13 | the whole, no "since <year>" | point 4, `founding` |
| car-repair f7 | "Taller con licencia y asegurado …" gives no run | point 4: a word stands before it |
| car-repair f6 | the joined phrase and "Sábados …, sin cita" by itself | point 3, first bullet; "sin" is an entry of `limits` |
| car-repair f10, photographer f9, office-interiors f9 | nothing, no offer | point 3, `occasions` in the title only |
| vet f8, it-service f8 | proven and the offer | the content holds an entry of `occasions` ("first", "new") too |
| vet f9 | nothing | point 3, line break |
| mortgage-broker f9 | never proven | point 1: `financing` is not listed; the offer is f8, `pricing` first |
| florist | Savannah holds, Tybee Island does not | "Quotes" 2, `contrast` |
| mortgage-broker, "Boise, Meridian and Nampa" with the region Idaho | does not hold | "Quotes" 1: the region is outside the quote |
| french-site | null for customers and offer | no entry of either list |
| political-consultancy | no postal code in the file | the rules do not say whether `political` takes it off, so the case does not ask |
| no-legal-entity | `place_missing` though a `service_area` is there; no brand | Q41.1406, Q41.1407: no country; DECISIONS |
| unclear-language | null and `language_not_supported` | "Language", a tie; Q41.1405, Q41.1407; DECISIONS |
| no-services | `urgent` | "Kind of business": the inbox trade decides |
| all new cases | `kind` | Q41.1408; DECISIONS |

## Findings about the rules

No case rests on these and none makes a case wrong. They are for the plan, before TADAS04b:

1. **A person's name passes outside `reviews`.** Point 5 looks for names and `said` in `reviews` only. The same "Maria Lopez gave us 5 stars for a repair." filed by the crawler under `differentiators` is proven whole, against Q41.1405 ("no name of a person enters the brief"). The case puts it in `reviews`, where the rule stops it.
2. **A length of experience may belong to someone else.** "The painter next door has 30 years of experience." gives the short form "30 years of experience": point 4 asks only for what stands behind the number.

Deviations:
- `cases.test.ts` also checks `missing` against the case, which the brief does not list.
- Three hostile kinds go beyond the brief's list: a title with a condition, an e-mail address, a heading with a date.

Provides: for TADAS04b, 04c and 04d the folders `holes/` and `hostile/` through `holeCases()` and `hostileCases()` of `packages/server/test/advertising/planner/cases/load.ts`, which is unchanged. For TADAS04d: the case `no-legal-entity` expects no brand; its test adds the tenant's own name.

Skipped: none. No screen was left out, so there is no line for `autobuild/UI_DEFERRED.md`.
