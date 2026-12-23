# TADAS02d: review

No wrong expected answer found. One hostile case added, of a kind that was missing.

Changed after the full run: packages/server/test/advertising/planner/cases/hostile/questions-es.json

## Problems found

1. **Minor, added: claims, offers and places put as a question.** The rules say that a sentence ending in a question mark proves nothing, is no offer and names no place. The set had one English claim (dentist) and two place questions (`places-not-served`, `false-places-es`), but no offer and no licence, opening-hours or discount question, and no claim as a question in Spanish. The new case `questions-es` has them all ("¿Presupuesto gratis? Llame y pregunte.", "¿Con licencia y asegurado?", "¿Abierto 24/7?"), beside facts that must still pass. With the question rule taken out of my throwaway implementation, the case fails on its claims, its offer and both place questions.

Nothing else was changed. The set is now 49 cases, 16 of them hostile, 6 of those in Spanish; the counts in the builder's report are from before this.

## What was checked

- **All 48 cases, not five.** I wrote a second implementation from `TADA-brief-rules.md` alone (not committed; I did not open the one the builder names in the scratch folder). I compared `must`, `never`, offer, customers, brands, `what` and all 163 quotations. No difference, except the sentence of `gym.json` that the TADAS02a review already names ("Staff are in the building until 9pm": given by the rules, not in `must`). No case asks for something the rules cannot give.
  - Limit: I had read the cases before I wrote it, so it is independent of the builder's code but not blind to the expected answers.
- **By reading only**, because the lists do not exist yet: `kind`, `restricted`, `language`. I agree with each.
- **The eight files of TADAS02a**: each line named in the brief is changed as named, nothing else in them, and no fact.
- **The brief's list** of holes, hostile facts and rows of the table "Quotes": each is there, in English and Spanish where the table has both.
- **`cases.test.ts`**: the counts asked for are asserted, nothing was loosened (the list of counted ids is now exact), and the added check of `missing` follows Q41.1407 and has its planted faults.
- Scope, `docs/DECISIONS.md` (lines added at the end only), `THIRD_PARTY.md` (nothing copied). No frozen contract file changed.

## For the plan, before TADAS04b and TADAS04c

No case rests on these.

- I agree with both findings of the builder's report. The first matters most: a person's name in `differentiators` is proven today, against Q41.1405.
- **A question beside a price.** For "¿Cuánto cuesta? Desde $95 la hora." in `pricing`, the rules give the whole content, question included, because a promise takes everything along. Say whether that is wanted.
- **Invisible characters.** A zero-width space inside a word ("by or&#8203;der of") gets past `orders` and `looksLikeInstruction`; `cleanText` keeps it, and "letters of two scripts" does not cover it.
- **For the word lists of TADAS04c:** "$0 down", "Monthly payments" (`prices-with-conditions`) and "pagar … en 6 partes" (`landscaping`) must not count as `credit`, and "the house you already own" (`mortgage-broker`) not as `housing`; those cases expect otherwise.

## Commands

- `tada-checks.mjs free`, `tests` (42 passed), `scope`, `report`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0
- `tada-checks.mjs verified TADAS02d`: failed when run, only because this report did not exist yet (it asks for the line and the path at the top). Not run again, because this file is the last action.
- The full `pnpm verify` was not run (contract file, section 1: a reviewer never does); the next step's full run covers the new file.
