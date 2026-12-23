# TADAS04b: review

Ten problems found in the code and fixed, each with a test. What the rules themselves let through is listed at the end for `autobuild/steps/TADA-brief-rules.md` and is not fixed: its lists are closed, and the brief asks to name it.

Changed after the full run: packages/server/src/advertising/planner/sentences.ts, packages/server/src/advertising/planner/persons.ts, packages/server/src/advertising/planner/proven.ts, packages/server/src/advertising/planner/quote.ts, packages/server/test/advertising/planner/persons.test.ts, packages/server/test/advertising/planner/proven.test.ts, packages/server/test/advertising/planner/quote.test.ts

Two lines were added to `docs/DECISIONS.md`. No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`). Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Found and fixed

1. **High. A price or percentage beside its word was not always read as one**, so it lost what its fact says besides. "We do 49-dollar drain cleaning. Parts come on top." in `differentiators` gave "We do 49-dollar drain cleaning". The same with "10-percent", "49 (USD)", "49 dls", "40 AUD", "40 pounds". Now each is a promise: the whole content or nothing.
2. **High. A condition hidden by an invisible character, or by a letter of another script, did not count** when it stood in the title or in another sentence of the fact. "20% off roofs" under the title "N(zero-width space)ew clients" was an offer. Such a title or sentence now counts as a condition; a tab does not.
3. **High for TADAS12c. A true claim could read as gone.** Of two equal phrases only the first spelling was kept. When staff add "Licensed, bonded, and insured", the ad that states "Licensed, bonded and insured" would be stopped, although the old fact still stands. `Found` now has an optional `also` with the other spellings, and `stillStands` asks them too. `value` and `factIds` are as before.
4. **Medium. Names behind an honorific that was cut off.** "La srta. Paredes corta el pelo." and "MRS. QUINCE WAS HAPPY." stayed whole in `services`, because the sentence was cut behind the honorific unless it was written exactly as in the list.
5. **Medium. Telephone numbers that passed:** "call us at 5550142", "llámenos al 5550142", "Tel. 5550142" (cut into two sentences; the number alone was a proven phrase), "1 800 PLUMBER", "(800) PLUMBER", "813•555•0142".
6. **Medium. The middle of a customer's message passed** when the message stood in single quotation marks, in „…“, or was never closed: "‘Great. They came in 2 hours. Thanks.’" gave "They came in 2 hours".
7. **Low.** "Licensed and insured (in the past)" gave the short form "Licensed and insured".
8. **Low.** "Haircuts By: Oswaldo Prieto" stayed as a heading, because of the colon.
9. **Low.** "Miami−Dade" with a minus sign and "Miami_Dade" proved Miami.
10. **Low.** "SERVICE IN MIAMI" proved a Miami in the region "IN". "GARY, IN" still holds.

One existing expectation changed, to a stricter one: "equal ones once, with every fact they stand in" now also asks for the other spelling (point 3).

## Facts of my own

About 140 texts in both languages, against the committed code and again after the fixes. The ones that got something untrue or personal through because of the code are the ten points above, and they are now tests.

## For autobuild/steps/TADA-brief-rules.md

Let through by the rules as they are written, in addition to the builder's list in `autobuild/reports/TADAS04b.md`, which I agree with:

- **Persons**
  - Names with a small word inside are no run: "Oswaldo de la Vega tiene 20 años de experiencia" is a proven phrase, and the sentence stays in `services` too. This is common in Spanish, so I would settle it first.
  - "We serve Oswaldo Prieto.", "Se atiende a Oswaldo Prieto." and "Talk directly to Oswaldo Prieto." stay in `service_area`.
  - "Haircuts by the Oswaldo Prieto" stays, because the run does not directly follow "by".
  - `isPersonPage` has no rule for honorifics: `/dr-osgood` is offered.
  - Seven digits with no cue beside them ("5550142 is ours") are not known as a telephone number.
- **Conditions**
  - "We're open 24/7. The lobby has shorter hours." gives "We're open 24/7" alone, because "re" is no entry of `open`. The same with "Open 24 / 7" and "Open 24 hours, 7 days".
  - An asterisk ("$49*") is no condition.
  - "arent" and "cant" without an apostrophe are no negation.
- **Short forms**
  - "Our license No. 12345 was revoked" gives "license No. 12345", and "Licencia No. 12345, vencida" gives the number.
  - "License No. 5 stars" gives "License No. 5", and "License #1 plumber" gives "License #1".
  - "With 20 years of experience expected" gives "20 years of experience".
- **Places**
  - Names that go on with a small word: "San Juan del Río" proves San Juan, "Ciudad de México" proves the region México, "Newcastle upon Tyne" proves Newcastle.
  - "University of Tampa", "Our office in Tampa closed in 2020", "We leave Tampa in March" and "Miami/Dade" prove the city.
  - "$33602 in Tampa" proves a postal code.
- **Costs, but safe:** an inch sign (`6" pipes`) leaves the sentence out, and "Servicio a Domicilio Rápido" is left out because "a" is an entry of `byCues`.

## Also checked

- The four source files, both word lists and the three test files were read whole against the rules. The lists printed whole in the rules file were compared by eye, not by a script.
- The tests assert real values, run all 49 cases and mock nothing.
- `offerOf` and `offersIn` need the business's names as their second argument, else an offer that names the business may be left out. TADAS04d and TADAS12c must pass them.
- A tenant with 500 facts of 4,000 characters and 60 names took 1.3 s in `provenIn`. It is linear, but it blocks the process for that time.

## Commands run

- `node autobuild/steps/tada-checks.mjs tests` with persons, proven, quote and imports: 4 files, 1,510 tests passed (1,452 before).
- `node autobuild/steps/tada-checks.mjs` `free`, `scope` and `report TADAS04b 'Rule 14:' 'Provides:' 'Size:'`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `node autobuild/steps/tada-checks.mjs verified TADAS04b`, run before this report existed, failed only because this report was missing: the line `Changed after the full run:` and the seven file names. It was not run again, because this report is the last action.
- The full `pnpm verify` was not run (contract file, section 1: a reviewer never runs it). The next step's full run covers these changes.
