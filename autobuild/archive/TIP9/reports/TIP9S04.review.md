One gap in the tests found and closed. No fault found in the source; `src` is unchanged by this review.

Reviewed: `git diff b027a3e69 1c48b4369`, against `autobuild/steps/TIP9S04.md` and D19, D21, D27 and 10.2 of `docs/design/part-48.md`.

## Found and changed

1. **Minor, a missing test.** `arrivalOf` with `undoes` must answer `other_holder` when the holder asked differs from that of the sold holding in kind, party or legal entity. The code does so, but no test varied the kind alone: with the comparison of the kind taken out, all 151 tests still passed. Added to `packages/units/test/holdings-cases.test.ts`: "is of another holder when only the kind differs from that of the sold holding". It fails on that changed code and passes on the real one.

## What was checked

- **Rules**: every function of `days.ts` and `holdings.ts` read against its rule in the brief, with the order of the answers in `arrivalOf` and `undoSale`, undone holdings, shared days, and each of the outcomes of `callOffOrder`.
- **Strength of the tests**: 33 single changes to `holdings.ts` in a copy outside the repository. 32 were caught by the step's tests; the other one is number 1 above.
- **The reference**: imports types only, shares no code with `src`, replays a log and leaves undone sales and orders called off out of it. The last case proves the 50,000 from a counter and that each refusal and outcome was reached at least 100 times. That it was written before the code cannot be seen from one commit; it is the builder's word.
- **Scope**: the four fixed files (`src/index.ts`, `src/types.ts`, `src/api.ts`, `test/surface.test.ts`) are untouched, by the builder and by me. No frozen contract file changed. No dependency was added and no file copied. All seven decisions of the brief have their line in `docs/DECISIONS.md`, with two lines of the builder's own that fit the rules.

## Commands run, after my change

- `node tools/db/ensure.mjs && pnpm vitest run packages/units`: 13 files, 414 tests passed. The step's four files: 152 tests, 2.3 s together, slowest case 105 ms.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `grep -nw pending` on the two source files: nothing.
- The full `pnpm verify` was not repeated, as the brief directs. The builder's report has `Verify: exit 0`; I did not confirm that by a run of my own, and it was made before the test above was added.

## Noted, not a fault

- `undoSale` takes two holdings without a `party` (absent because hidden, or `null`) as the same buyer. The brief does not speak of it. The step that writes holdings (S07a) has to pass lists read in full, never ones with hidden fields taken out.
