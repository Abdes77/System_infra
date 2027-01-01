STATUS: DONE

TADAS04d, "The brief and its places", attempt 3: `gather`, `gatherBrief`, `placesFrom`, the planner's `index.ts`, `factsMayLeave`, and the edge from `packages/server` to `packages/ads`. Since attempt 2 only `factsMayLeave` changed, with its test and its lines in two documents; the work of attempt 2 was found whole in the working tree.

## Done when

The step's tests (`node autobuild/steps/tada-checks.mjs tests` with brief, places, index, knowledge and imports): `tada-checks tests: ok`, 169 tests. All tests of the planner (`pnpm exec vitest run packages/server/test/advertising/planner`): 17 files, 3197 tests passed.

- **What may leave** (`brief.test.ts`, "what may leave"): an `internal` fact in each of the ten categories the brief reads, and in `last.areas`. At `public` and at `all` the answers of `readBusiness`, `gather` and `gatherBrief`, the hash among them, equal those from before the facts were planted, and hold none of their words or ids. The same words for everyone do come out. At `off` no fact, website or page comes out.
- **`knowledge.test.ts`**: its cases pass, with `factsMayLeave` at no setting, `public`, `all`, `off` and a word that is none of the three, and with `knowledge.core` off and a tenant nobody knows. `node tools/checks/knowledge-door.mjs`: exit 0. `readBusiness` was already as the brief wants it and is unchanged.
- **`brief.test.ts`**: all 33 businesses and holes give `expected` with each value's source, with the two exceptions under "Deviations". 500 facts of 4,000 characters stay under 128 KiB and `gather` ends in under 1 s; the size also holds with three-byte letters and 32,000 characters of staff. Staff's value wins, a null gives it back, another order and other ids give the same `hash`. Listeners on both ways to a model counted no request.
- **No person** (`brief.test.ts`, "no person"): a name, a customer's sentence, an e-mail address and a telephone number in title and content of each category, the page /team/maria-lopez, and a record of the CRM: nowhere in the JSON of `GatheredBrief`, in the stored row or in `gatherBrief`. "Garcia Plumbing", "Ponte Quinta", "Marion Prieto", "recommended by" and the service with one clean title behave as the brief says. `services_missing` is a code of TADAS05: what is proven here is that no service is left and `what` is empty.
- **`index.test.ts`**: the exports; a tenant with nothing, with no row written; before and after a run with proven areas, with one fact archived and one changed since; no key `advertising.*`.
- **`places.test.ts`**: "FL" gives "Florida"; "Nueva York" and "Filadelfia" give New York and Philadelphia; a translated name is dropped; an unknown name is dropped and noted; the `quotes` of all cases as areas; restricted, bare country, 101 places.
- **The gate**, every command without `--shard`, run again in this attempt: `needs tadk tadw` ok; `tests` ok; `scope` ok; `verify.mjs --only typecheck` ok in 98 s; `--only lint` ok in 30 s; `--only check` ok in 188 s. Lint was red once for the format of one line in `imports.test.ts`; that line was changed, and then lint, `tests` and `scope` were run again. Typecheck, check and the run of all 3197 tests are from just before that one line. The eight commands with `--shard` were not run here: they are the gate's.

Whole run: none in this step; it comes with TADAS02c.

Size: 584 + 1042 (added lines of code + of tests; over the 770 of the contract file, the step is whole).

Rule 14: no search; the step holds only rules of this product. Used: `zod`, `node:crypto`, and the parts that exist (`readKnowledge`, `persons.ts`, `proven.ts`, `quote.ts`, `place-names.ts`, types of `@erp/ads`). No new outside package, no copied file.

Deviations:

- **Two repairs in `packages/server/src/advertising/planner/sentences.ts`**, ordered by the coordinator after an independent review of commit 88e5cc2f30, as an exception to "free modules only additive". Both tests were red before the repair:
  - `numbersIn` looks at five code units before a number, not four, so a currency sign outside the BMP with three blanks behind it is a price. Test in `proven.test.ts`. The order said the claim is then the whole text; beside it stands the short form "We are fully licensed", exactly as with "$", so the test expects both. "Taps … 50" no longer stands alone.
  - `replacer` no longer takes a piece that begins with a combining mark for one that begins a word. Test in `persons.test.ts`.
- **What `factsMayLeave` checks** (asked for by the coordinator; the brief says `mayLeave` is not `nothing`): it also says no when `knowledge.core` is off or the tenant's state is unknown, because then nothing may be read either. `mayLeave` does not know the key, so it asks `readKnowledge` with `advertisingReader` for the profile and looks only whether there is an answer: null means that this reader may have nothing, and a tenant without a profile gives an empty object. The profile is read and thrown away, never handed on; `readBusiness` still does not ask for it. The test was red before. The state is the one `readKnowledge` uses, cached for up to 30 seconds; `ai.sends` is read anew each time.
- **`what` and `offer` against the case files.** The settled order of facts (person first, category, title, content) is not the order of the files. So the test compares the titles of `what.starts` as a set, and `moving-company`, the one case with two offers, gives "10% de descuento de martes a jueves. No incluye días festivos" in place of "Presupuesto gratis y sin compromiso". The test names it. The cases were not touched.
- **`leftOut`**: `GatheredBrief` has one more member, `leftOut: { services, pages, areaFacts, places }`: the brief asks for the count and the note for staff and names no place for them.
- An area's quotation must also stand in the part of the fact left without its persons. Without this "We serve Oswaldo Prieto" in `last.areas` became a place.
- `gather` calls `withoutPersonsIn` and `smallWordsIn`, which share the reading of a fact, in place of `withoutPersons` and `smallWordsOf`: the same rules, each text read once.
- Additive changes in free modules: `facts.ts` exports `cutAtWord(text, most)` (was the private `cut`), `place-names.ts` exports `ENGLISH_SPEAKING`.
- `support.ts` of the tests got `storeBusiness` and `withIds`, moved out of `free-half.test.ts`, which imports them now.
- Git, in attempt 2: to count lines, `git add -N packages/server` and `git reset -q` were run once. Nothing had been staged, and the working tree was not changed.

Known and not closed:

- **A person named alone in a fact `brands`** ("Oswaldo Prieto cuts hair.") is taken for a brand, which the rules file accepts. The effect is wider than one line: that name then counts as the business's own and stays in every text of the brief. The test for persons plants "Recommended by Oswaldo Prieto." in that category for this reason.
- A postal code that staff set in a restricted trade stays and `checkPlan` refuses the plan (`targeting_restricted`); TADAS05 may refuse it when it is saved.

Provides:

- `packages/server/src/advertising/planner/index.ts`: `gatherBrief(db): Promise<AdBrief>`, `readBusiness`, types `AdBrief`, `BusinessKnowledge`, `BusinessFact`.
- `brief.ts`: `gather(db, { values: BriefValues, areas?: readonly NamedArea[] }): Promise<GatheredBrief>`; `valuesIn(state): BriefValues` (staff's values, with `fileIds` from `media`); `areasIn(last): NamedArea[]`; types `GatheredBrief`, `BriefValues`, `BriefSource`. In `sources` an entry of a list that came from elsewhere than its list has its own key: `where.1`, `brands.2`.
- `places.ts`: `placesFrom({ address, country, areaFacts, areas, restricted }): PlacesFound` (`places`, `factIds`, `proven`, `unknown`); `namedAreas(answered, areaFacts): NamedArea[]` turns the numbers of an answer into fact ids (TADAS08, TADAS10d); `placesOfStaff(places)`; types `NamedArea`, `AreaFact`, `PlacesFound`.
- `knowledge.ts`: `factsMayLeave(db): Promise<boolean>`, for TADAS08: false also without `knowledge.core`.
- `last.areas` holds entries `{ factId, quote, region, city, postalCode }`, names as they stand in the quotation. Another shape is read as none.

Skipped: none. Nothing of the step reads or assumes TADS, TADM or TADC. No screen belongs to it.
