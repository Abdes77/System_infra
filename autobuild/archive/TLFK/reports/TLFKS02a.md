STATUS: DONE

# TLFKS02a: expected cases of the approach guard, and a second table

`packages/finder/test/law.cases.ts` (`CASES_LAW`, `LAW_CASES`, the type `ApproachAnswer`), `test/law.reference.ts` (`referenceAnswer`, `generateApproachCases`), `test/law-cases.test.ts`.

## Done when

- `node packages/finder/test/gate.mjs purity surface internal internal.node law-cases`: **exits 1 in this tree**, for one reason: `gate failed: packages/finder/test/internal.test.ts is missing; packages/finder/test/internal.node.test.ts is missing`. Both files belong to TLFKS01b, which is built at the same time; the calling session said to do without it. It has to be run again once both steps are together. What belongs to this step passes: `node packages/finder/test/gate.mjs purity surface law-cases`: `gate ok: purity surface law-cases`, exit 0. The parts:
  - 176 cases with unique names, 174 of them different (two are asked under two headings). Every refusal occurs for letters, and the first four of the order for calls; the allowed cases with one country are exactly the open rows of both channels, with every form.
  - `referenceAnswer` agrees with each of the 176 cases (one test per case; 184 tests passed, none skipped).
  - The generated cases, printed by the test: `seed 39107, 100000 cases: {"allowed":34778,"said_no":4966,"country_unknown":3802,"country_closed":25913,"legal_form":14045,"address_kind":7108,"no_evidence":9388}`. Allowed are 34.8 % (asked: a fifth). The seed is the one TLFKS07 uses, so these counts hold for its run too. All open rows with all forms, and every age from 0 to 30 days, occur among the allowed ones.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

`pnpm verify` and `pnpm test:e2e` were not run, as the track's rule says.

## Existing code

`mulberry32` and its helpers come from `packages/runtime/test/offline/model/prng.ts` (imported). No package was searched for or added, no file copied: the rest is specific to this product.

## Decisions

(Also in `docs/DECISIONS.md` under `## Final build, track TLFK`.)

- TLFKS02a: `test/law.reference.ts` takes `mulberry32` with its helpers from `packages/runtime/test/offline/model/prng.ts` (imported, not copied): `test/random.ts` of TLFKS01b was built at the same time and not in this tree, and a second generator in the package would have been a copy.
- TLFKS02a: `country_unknown` with `country_closed` is the one neighbouring pair that cannot occur (an empty list holds no closed country); each is paired with the no after the next instead. A list with an empty code (`['']`) is `country_closed`: a code the table does not know.
- TLFKS02a: when `today` itself is not a real day, a letter is refused with `no_evidence`: the age of the proof cannot be known. A call does not ask it.

Deviations: the generator is not taken from `test/random.ts` (first decision above). The trap "two noes at once for every neighbouring pair" has the one impossible pair (second decision above). For the days, `referenceAnswer` walks back day by day with a table of month lengths and uses no `Date`, so that it does not repeat the arithmetic of `src/internal/dates.ts`.

Skipped: none.
