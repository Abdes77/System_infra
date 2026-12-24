# Review of TADAS00

Changed after the full run: `packages/server/test/advertising/planner/free-half.test.ts`, `docs/ARCHITECTURE.md` (a test and a document; no file under `src`)

Frozen contract files changed by the step: none.

## Found and fixed

1. **Medium: the pattern for TADAS04d lost the business's own name** (`free-half.test.ts`, `answersOf`). It handed the readers only what `brandsIn` answers, but the brief of TADAS04d says "the entity's names and `brandsIn`". `brandsIn` leaves out a name of more than 40 characters and a second way to write one. So with the legal name "Oswaldo Prieto Family Heating and Cooling of Tampa", or "Dr. Osgood Dental" beside the name "Dr Osgood Dental", every sentence in which the business names itself was taken for a person's and left out of `what` and the proven phrases. No reader was wrong; the way they were called was, and the step's report tells TADAS04d to copy it.
   - `answersOf` now gives the readers both, and `brands` is an answer of its own.
   - Two tests on the database, one per case. Run against the readers directly, the old way gave `what` "Repairs" and no proven phrase for both names; the new way keeps the sentences.
   - `docs/ARCHITECTURE.md`, planner section: one sentence says so.

## The three rules, tried with sentences of my own

About 110 sentences, English and Spanish, honest and dishonest, against each of the three. All three do what the brief says. What still goes wrong follows from the brief's words, so the code was not changed.

**Rule 1 (the entries with "al")**: 10 honest and 10 dishonest, no wrong answer.

**Rule 2 (false alarms)**. Still a false `political`, which ends an honest run:
- "Ideal Candidate for Dental Implants, Office in Tampa": capitals and a comma between, "in" behind the office. The likeliest of these in real texts.
- "Costumes for Mayor and Sheriff.", "Limo service for governor and senate staff.", "Find a candidate for office and warehouse cleaning.": "and" is allowed behind an office.
- "Ads paid for by Google Campaign Manager.", "Meals paid for by Friends of the Library.", "Elect Comfort Heating".

Still missed:
- "Candidate for Tampa City Council District 3": "District" leans on the office. With a comma before "District" it is found. Common in real campaign texts.
- "Paid for by the Prieto Campaign": a small letter follows "by". "Paid for by the Committee to Elect Prieto" is found, through "elect".
- "Prieto for Sheriff" and "Prieto for City Council": no entry of a list.

**Rule 3 (origin)**: right in every sentence that holds a word of `serves`. Still possible: "Family from Miami. We serve Tampa." and "Miami, FL Based. Serving Tampa, FL" prove Miami, because the full stop makes the first part a sentence of its own and a bare list. "Familia de Miami. Atendemos Tampa." does not. Lost, and safely so: "Tampa, Brandon and around".

If the owner of the plan wants more of these closed, "District", the comma before the office and the origin in a sentence of its own are the three worth a rule.

## Tenant isolation, the free half as one piece

Nothing found. Every query of `knowledge.ts`, `runs.ts`, `state.ts` and `pictures.ts` names the tenant and goes through `getTenantDb`; every write goes through `commitChange`. The only cache of texts is the `WeakMap` under the fact object, and `readBusiness` makes those objects anew for each call. The word tables are written once, at import. The test with two plumbers compares words that really stand in the other's answers (more than 15 each way) and tries the other's run id and lease.

## Waiting briefs compared with the code

- **TADAS04d**: the builder's point on `hash` and the order of facts holds. Added: `names` has to be the entity's names **and** `brandsIn`, as its brief says; see finding 1.
- **TADAS10c**: the builder's point holds. `openRun` stores `causeMark` before `also` runs, while `addCause` as briefed makes the mark. `nextDue`, `wakeRun` and `takeRun` agree on what counts as an entry that ends a wait. A look that sees the state `off` can set `lookedAt` to null.
- **TADAS13**: fits. `openRun` runs `also` for a run that was open already, so `queued: true` can be answered. `set_by` as the staff id is what the platform table of migration 4141 means by it too, and what `brief.save` needs.
- **TADAS08**: `packages/server/test/ai/ads-text` and `packages/server/src/ai/ads-text` are not in this branch, nor in the `origin/main` fetched here.

## Checked

- `node autobuild/steps/tada-checks.mjs tests packages/server/test/advertising/planner`: 14 files, 3,072 tests passed, after the change.
- `covered TADAS00 packages/db/test`: ran the tests, as the code differs from the full run: 109 files, 3,010 tests passed.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 2,520 cases.
- `free`, `scope`, `clean` and `report`: ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify`, `save TADAS00` and `verified`, as arranged. The full run of the step was made before the change above.
- Not checked: the counts under "Merge notes:", because the branches of the other tracks are not in this clone.
- No file was copied from elsewhere, and no test or limit was weakened. `docs/ARCHITECTURE.md`'s new section was read against the code; only the sentence of finding 1 was missing.
