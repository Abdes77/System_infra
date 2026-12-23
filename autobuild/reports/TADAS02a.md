STATUS: DONE

# TADAS02a: cases first, the format and thirteen businesses

Ten counted businesses (plumber, dentist, law office, cleaning, roofing, bookkeeping, online shop, restaurant, gym, moving company; restaurant and moving company in Spanish) and three with photos (kitchens in Spanish, wedding venue, swimming pools), each with 13 to 16 facts and 5 to 8 pages.

## Done when

1. **`cases.test.ts` passes, and finds a planted fault of each kind.** `node autobuild/steps/tada-checks.mjs tests packages/server/test/advertising/planner/cases.test.ts`: 35 tests passed, none skipped. 28 of them plant one fault (27 in the plumber, and one case twice) and check that the message names it; the others check the sound set, the counts, the loading, and the fact string.
2. **The report names the rule for every answer in doubt; DECISIONS has a line where I settled one.** See "Answers in doubt" and `docs/DECISIONS.md`, "Final build, track TADA" (five lines).
3. **The gate.** Each command was run after the full run or, for the three phases, just before it on the same code:
   - `free` ok, `tests` ok, `scope` ok, `report` ok, `verified` ok
   - `node tools/verify.mjs --only typecheck` exit 0 (45.2 s), `--only lint` exit 0 (4.4 s), `--only check` exit 0 (76.1 s)

Verify: exit 0 in 1311 s (1551 test files, 59294 tests)

Size: 0 + 1607 (109 `load.ts`, 285 `cases.test.ts`, 1213 in the 13 case files). Over 770: the formatter puts each page, `must` and quotation on lines of its own, so a case takes 86 to 100 lines and not about 50.

Rule 14: nothing generic is built. `zod` and `isKnowledgeCategory` of `@erp/knowledge` are used, both already in `packages/server`; no search was needed, no package added, no file copied.

## Answers in doubt

How they were worked out: I wrote each `expected` by hand from the rules, then ran it against a throwaway implementation I wrote from the same rules (not committed). It covered `must`, `never`, offer, customers, brands, `what` and quotations. It is my own reading of the rules, so it finds slips, not a misreading. **Not run against anything:** `kind`, `restricted` and `language`, because their lists do not exist yet. The first comparison differed in three cases (plumber, law office, roofing). I changed the wording of those facts, not the rules; the causes are under "Findings about the rules".

| Case | Answer | Rule |
| --- | --- | --- |
| dentist, law office, cleaning, moving company | `urgent` | Q41.1408, "look for when they need them"; my choice, DECISIONS |
| restaurant, gym, kitchens, wedding venue, swimming pools | `other` | "no hit: `other`"; my choice, DECISIONS; TADAS04c's lists must not hit them |
| roofing | `housing`, postal code null | "Kind of business" ("home sales" is printed); Q41.1406 |
| all | region "FL", not "Florida" | Q41.1406 names no other form; DECISIONS |
| cleaning | offer is f10, not f8 | "Offer": by a person first |
| bookkeeping | offer is f10; f8 stepped over | "Proven phrases" 3: the title holds "new customers" |
| gym | offer from `financing`; "5% discount" is never proven | "Offer"; "Proven phrases" 1 |
| gym | no short "24 hours a day" | point 4: a sentence of the fact holds "until" |
| swimming pools | f9 gives nothing, f10 no offer | point 3 (condition stands apart); point 5 (telephone number) |
| roofing | "$500 off a new roof" gives nothing | point 3: a line break lies inside |
| restaurant | f12 gives nothing | point 5, street address ("Calle Ocho") |
| plumber f12, dentist f11, law office f11, cleaning f13, online shop f10, restaurant f9, moving company f12, kitchens f13, wedding venue f13, swimming pools f13 | nothing | point 5, `reviews`: quotation marks, `said`, capitalised words in a row |
| moving company | short form "Más de 20 años" | point 4, printed cue |
| swimming pools | "builders" gives "contractors" | "Customers", the table |
| law office, "Maricopa"; dentist, "Round"; restaurant, "Coral"; moving company, "Sugar"; swimming pools, "Paradise" | does not hold | "Quotes" 3, whole name |
| bookkeeping, Ohio "except Cleveland" | neither holds | "Quotes" 2: "except" is no contrast |

## Findings about the rules

None makes a case wrong, and no case rests on them. They are for the plan, before TADAS04b:

1. **`limits` misses common conditions of a price.** "$119 an hour. 3 hour minimum." / "Mínimo 3 horas." and "$39 a month. A $25 joining fee applies." would give the price alone, because "minimum", "mínimo", "fee", "applies" and "plus" are not in the closed list. My cases keep such a condition inside the sentence of the price.
2. **`Intl.Segmenter` does not cut before a sentence that starts with a digit or sign and goes on in lower case.** "Open 8am to 5pm. 24/7 emergency service." is one sentence, so neither part is a phrase by itself. The result is true but longer; the plumber's fact has the other order.
3. **A heading with a digit is itself a phrase.** "Valid until March 31:" above an offer line would be proven alone, because it holds a digit. It says nothing untrue, but it is no use in an ad.
4. **"Quotes" 3 does not say whether a neighbour word counts across a sentence end.** In "Orlando y Kissimmee. Pronto …" only a full stop and a blank lie between. The cases avoid it.
5. **`streets` is open**: with "Court" in it, "$450. Court filing fees …" would read as an address. The case says "Filing fees".

Deviations:
- In a case file a name of a quotation's `place` that is null may be left out; `load.ts` fills in the null, and a loaded case has the settled shape.
- `never` cannot say "a price without its condition" where both are one `must`, because the price is inside that `must`. The cases use `never` for a price whose condition stands apart. TADAS04b has to test itself that the bare price is no entry.
- `cases.test.ts` also checks things the brief does not list: the number of facts and pages, a privacy page for `with_photos`, that a `never` stands in some fact, that `goal` fits `kind`, and that `place` is the entity's address.

Provides: `packages/server/test/advertising/planner/cases/load.ts`
- `type BusinessCase`, `type CaseFolder = 'businesses' | 'holes' | 'hostile'`
- `businessCases(): BusinessCase[]`, `holeCases(): BusinessCase[]`, `hostileCases(): BusinessCase[]` (a missing folder: an empty list)
- `readCase(data: unknown): BusinessCase` (throws on an unknown or missing member and on a bad fact string)
- `caseFiles(folder: CaseFolder): { file: string; data: unknown }[]`
- For TADAS02d: `cases.test.ts` already reads `holes/` and `hostile/`; only the counts are to be added.

Skipped: none. No screen was left out, so there is no line for `autobuild/UI_DEFERRED.md`.
