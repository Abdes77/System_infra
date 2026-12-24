# Review of TPO9S09b: Slots test in smaller sets

No changes needed.

## What was checked

- **The same 10,000 plans.** Throwaway copies of the old and the new test file (removed again) wrote down every plan handed to `judge`. Both gave 10,000 lines, identical and in the same order: `cmp` finds no difference, and the sha256 of both is `00596d7d55764fee3a295450f26a480a85d6bfebadd2a5ee192e28ff2becf791`, the value in the step's report.
- **Time of a set, file alone.** Two runs, 64 tests passed in each; the slowest sets took 605 and 652 ms (limit of the brief: 1,000 ms).
- **Planted fault.** `slotsBetween` returning `slots.slice(1)` turned all 25 sets red (38 of the file's 64 tests). It was undone from a copy; `packages/posts/src` has no diff.
- **The diff.** In the test file only the `describe` of the 10,000 plans changed: `judge`, `arbCase`, the expectations and the timeouts are untouched, and nothing in `packages/posts/src` or `vitest.config.ts` changed. `docs/DECISIONS.md` has its one line at the end. No frozen contract file changed and no file was copied from elsewhere.
- **Commands.** `node autobuild/steps/tpo9-checks.mjs step TPO9S08b` and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: all exit 0. Typecheck ended in 0.4 s, so its result most likely came from a cache.

## Not run

- The full `pnpm verify`: the brief excludes it for this step, and this review changed no code.
- The time of a set beside typecheck and lint on a busy machine, which is where the old set 1 timed out. The slowest set seen here leaves more than seven times its own time before the 5,000 ms limit.
- The step's second planted fault (the 3-hour rule weakened, 5 of 25 sets red) and its times for drawing against judging were not measured again.
