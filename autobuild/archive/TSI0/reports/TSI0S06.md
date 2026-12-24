STATUS: DONE

Built: `src/return.ts` (`burstLeast`, `shouldReturn`), `src/stages.ts` (`nextStep`, `stageMost`; `STAGES` unchanged), `src/order.ts` (`tenantOrder`); tests `return`, `stages`, `order`, `whole`; `src/not-built.ts` deleted. No case is wrong; none was changed.

## Done when

1. **The whole package.** `pnpm exec vitest run packages/automations` -> `Test Files 23 passed (23)`, `Tests 940 passed (940)`. `packages/automations/test/cases` alone: 10 files (nine runners and `shape`), 809 passed. `git diff HEAD` shows no change in `test/cases`, `contract.ts`, `index.ts` or the files and tests of S03 to S05.
2. **The three tests**, fast-check seeds fixed and every property awaited. The slowest single `it` took 0.44 s, measured in the run of the whole package.
   - `return.test.ts`: `failures`, `most` and a quiet ending against `splitLeast` for 0 to 200 old units at 5, 15, 50 and 90 %, at 0, 1, 2, least - 1, least, least + 1 and 2 x least new units; two points at 5,000 old ones. 5,000 generated facts: more failures, touches, burst units or switched tenants never turn a return into none (the test asks for more than 1,000 returns among them). The base outside a trial answers only null or `elsewhere`.
   - `stages.test.ts`: each property runs over 20,000 generated trials (cases and tenants, all stages). `forward` goes to the next stage only, never with a worse figure, a stale or future mark, missing time, too few units of the stage (cases), or incomplete limits from stage 2. After a move with nothing counted the answer is `stay`, `time`; with the time passed and still nothing counted `stay`, `figures`. The tests also check that such moves really came up.
   - `order.test.ts`: permutation, input order without effect, `first` in front; 20 ids in 20 places over 20,000 trial ids for three kinds of input (largest distance below 5 deviations, chi-square between 200 and 500); one stored order for a fixed id, with and without `first`.
   - Planted faults: ten one-line faults were put into the three files one at a time (no fresh check, future mark allowed, units of all stages, no limits check, no time check, split only below 60 units in all, `===` for `>=` in the burst and in the touches, a biased shuffle, no sorting). Each made at least one of these three test files fail. The files were restored and compared with a copy.
3. **`test/whole.test.ts`** passes: no "not built" in `src`, and `src/not-built.ts` is gone.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0, run after the last change.

## For the reviewer

- `worseFigure` and `harmOfFigure` are exported from `src/return.ts` and used by `src/stages.ts`, so both functions judge "worse" by the same code. `src/index.ts` does not export them.
- The simulation of "3 tenants or 5 %" was not done here; the brief gives it to the review.

Deviations: none from the rules of the brief. Where it names no answer I chose one, and each is in `docs/DECISIONS.md`:
- An unreadable `now` or `lastBurstAt` does not hold a burst back in `shouldReturn`. A trial without `share`, or a ratio without `nonZero`, throws `TypeError`; a touched limit is answered first.
- `nextStep` reads its times before it looks at `frozen`, so an unreadable time throws while frozen too. `compares: false` does without figures in stage 4 only.
- `stageMost` throws `TypeError` for a mean or part outside 0 to 1.

Existing code (rule 14): I did not search npm, because this package may have no dependency (`test/surface.test.ts`). The generator in `order.ts` is my own writing of the published algorithm xoshiro128**, with the last mixing step of MurmurHash3; no file was copied.

Skipped: the full `pnpm verify`, as the brief says. No live check belongs to this step.
