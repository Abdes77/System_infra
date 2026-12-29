STATUS: DONE

"10,000 generated plans over three weeks" now runs as 25 sets of 400 plans (seeds 1 to 5, 5 parts each). `judge`, `arbCase`, all expectations and timeouts are unchanged.

## Done when

- Exactly the same 10,000 plans. A throwaway copy of the test file, removed afterwards, appended every case `judge` received to a file in the scratch folder, once from the old file and once from the new. Both have 10,000 lines and sha256 `00596d7d55764fee3a295450f26a480a85d6bfebadd2a5ee192e28ff2becf791`, and `cmp` reports them identical (same plans, same order).
- At most 1,000 ms a set, file alone (`npx vitest run packages/posts/test/slots.test.ts --reporter=verbose`, three runs): the slowest sets took 619, 580 and 650 ms. Each run had 64 tests passed. Before, the five sets of 2,000 took 2,032 to 2,305 ms.
- Draw against judge (old file, temporary timing copy): drawing 2,000 plans took 31.5 ms for the first seed (cold) and 13.1 to 14.1 ms for the others. Judging them took 2,034 to 2,568 ms. So each set draws its seed's 2,000 plans itself and judges its own slice.
- Planted faults in `slotsBetween`, each undone:
  - `return slots.slice(1)`: 25 of 25 sets red.
  - The 3-hour rule weakened to 1 hour: 5 of 25 red.
  - Afterwards the file passed (64 tests) and `packages/posts/src` has no diff.
- No timeout raised, and no plan or expectation removed (see `git diff packages/posts/test/slots.test.ts`, which changes only that `describe`).
- `node autobuild/steps/tpo9-checks.mjs step TPO9S08b`: `tpo9 step TPO9S08b: ok`, exit 0.
- `node tools/verify.mjs --only typecheck`: ok, exit 0. `--only lint`: ok, exit 0 (the run prints 90 warnings and 44 infos). `--only check`: ok, exit 0.
- No full `pnpm verify`, as the brief says.

Deviations: none. The brief allows sets of at most 500; 400 was chosen for more room on a busy machine (line in `docs/DECISIONS.md`).

Skipped: none.

Existing code: no search, as this step only re-slices a test.
