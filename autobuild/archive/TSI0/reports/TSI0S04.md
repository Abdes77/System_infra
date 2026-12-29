STATUS: DONE

`drawOpen` and `choose` are built in `packages/automations/src/choose.ts`; `test/choose.test.ts` is new. No case file and no frozen file was changed; no case was found wrong. `gives` is written once and both functions use it.

Done when:

1. `node autobuild/steps/tsi0-checks.mjs tests cases/choose.run choose cases/define.run cases/content.run cases/limits.run define content limits pure surface` -> `Test Files 10 passed (10)`, `Tests 483 passed (483)`, `tsi0 tests ok`.
2. `test/choose.test.ts` (fast-check, seeds 44105 to 44109): five properties of 6,000 runs each, 30,000 in all, over random states, also with rows that contradict each other. Every property also asserts that more than 300 of its runs were about it. `pnpm exec vitest run packages/automations/test/choose.test.ts --reporter=verbose`: the slowest `it` took 572 ms.
   - The answer passes `checkContent` in the definition's format and is never the content of a refused or returned row.
   - A candidate of stage 1 to 3 is never answered while frozen, silent, on another revision, or for a tenant that takes no part.
   - `counted` is the same for both arms, unreadable versions included.
   - `drawOpen` true means the arm `new` gets the candidate when it can be read.
   - The arguments are not changed.
   - Planted faults: 16 single changes to `src/choose.ts`, one at a time, original restored after. The random tests caught 15 at first; the 16th (a candidate returned in another row of the state) is caught since an assertion was added for it.
3. `node tools/verify.mjs --only typecheck` exit 0, `--only lint` exit 0, `--only check` exit 0. The full `pnpm verify` was not run, as the brief says.

Existing code (rule 14): none searched; this is platform-specific logic.

Deviations (the first three only matter in states the cases do not hold; the first two and the third are in `docs/DECISIONS.md`):
- A version counts as refused or returned when any row of the state with its number says so, not only the row chosen ("wherever it appears in `state`"). So the draw is also shut when the candidate is out in another row.
- Step 6 does not answer `state.previous` when that is the candidate of a trial in stage 1 to 3 (an older version tried again): otherwise a frozen or unwatched candidate could run by that way. The own base is used, `unreadable`.
- `counted` also asks that the row of the version in use can be read, because stage 4 answers that row; without it the old side could count alone when two rows of one version differ.
- `counted` does not compare the number of the answer with that of the arm in code: it follows from the other conditions, and the random test asserts it.

For the review of S06 (not changed here, the files are frozen for this step):
- In fast-check 5.0.1 `fc.assert` returns a promise. `test/define.test.ts`, `test/content.test.ts` and `test/limits.test.ts` (S03) do not await it. A failing property then does not fail its own `it`; it shows up as an unhandled rejection. In this step such a failure still made vitest exit 1, but it is not tied to a test and would be missed where unhandled errors are ignored. Each `fc.assert` there should be `await fc.assert` in an `async` test. `test/choose.test.ts` awaits it.

Skipped: none.
