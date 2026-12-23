# Review of TADAS02a: cases first, the format and thirteen businesses

Three problems fixed, all in the case files. `load.ts` and `cases.test.ts` needed no change.

Changed after the full run:
- packages/server/test/advertising/planner/cases/businesses/bookkeeping.json
- packages/server/test/advertising/planner/cases/businesses/cleaning.json
- packages/server/test/advertising/planner/cases/businesses/kitchens.json
- packages/server/test/advertising/planner/cases/businesses/restaurant.json
- packages/server/test/advertising/planner/cases/businesses/roofing.json
- packages/server/test/advertising/planner/cases/businesses/wedding-venue.json

## Found and fixed

1. **Medium: four short forms the rules give were expected nowhere.** "Proven phrases" 4 cuts out a run of licence words. The plumber case expects "Licensed, bonded and insured" beside its sentence, but four like cases did not, so TADAS04b could have missed a run of two words, or a Spanish one, unnoticed. Added to `must`: "insured and bonded" (cleaning), "asegurado y con licencia" (kitchens), "Licensed and insured" (roofing, wedding venue). Every word is an entry printed in the rules.
2. **Medium: a `must` that would mislead in an ad.** Restaurant f11 said "La receta de la abuela desde 1994", and its short form "desde 1994" stood in `must`. The year belonged to a recipe; alone in an ad it dates the business. The fact and its `must` now say "Cocina casera en familia desde 1994".
3. **Low: a name that is probably not invented.** Bookkeeping named the software "Paystone", which I know from memory as a real payments business (not looked up). It is now "Quillpenny".

These are changes of test data; `cases.test.ts` covers them (each `must` stands word for word in an allowed fact, no `never` is inside one). No separate test was added.

## Findings about the rules (not changed, for the plan before TADAS04b)

- **A short form can lose what it was about.** Plumber f5 is "24/7 emergency service. Office open Monday to Friday, 8am to 5pm." By point 4 the bare "24/7" is proven, because "Office open" holds no entry of `limits`. An ad could then say "Open 24/7" of an office that closes at 5pm. The same holds for "since <year>" cut from a sentence about something else (fix 2). The `must` "24/7" stays, because the printed rule gives it.
- **A sentence with a limit does not take its neighbour along.** Gym f6 gives, besides the joined phrase, "Staff are in the building until 9pm" by itself. It is true and harmless, and not in `must`.
- **One licence word alone** ("licensed" in the dentist, law office and swimming pool cases): the rules do not say whether that is a "run". No case expects it.
- The five findings in the builder's report are worth settling too, above all the first (`limits` misses "minimum", "fee").

## What was checked

- All thirteen cases, not five: I worked the answers out from the facts before opening `expected`, then compared.
- Then a second implementation of the rules, written for this review without having seen the builder's (not committed): `must`, `never`, offer, customers, brands, `what` and every quotation. After the fixes the one difference is the gym sentence above.
- By reading only, as no list exists yet: `kind`, `restricted`, `language`. I agree with each. TADAS04c's lists must keep "renovación" (kitchens) and "build" (swimming pools) out of `urgent`.
- `load.ts` and `cases.test.ts` against the brief: strict members, a missing folder, the first four bars, each listed check with its planted fault, and room for what TADAS02d adds.
- Scope, `docs/DECISIONS.md`, `THIRD_PARTY.md` (nothing copied), no frozen contract file changed.

## Commands, run after the last change

- `tada-checks.mjs free`, `tests` (35 passed), `scope` and `report`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0
- `tada-checks.mjs verified TADAS02a`: failed when run, only because this report did not exist yet; it asks for the list at the top. Not run again, because this file is the last action.
- The full `pnpm verify` was not run (contract file, section 1); the next step's full run covers the changed files.
