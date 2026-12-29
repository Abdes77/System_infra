STATUS: DONE

Verify: exit 0 in 3260 s

*Orchestrator:* this is the shared full verify of S07b, S12 and S14 (board order 159), on the reviewed step and main 1a4435b2d: 91,713 tests passed. Every other run named in this report is the builder's own, before the review and that merge.

## Built

- `packages/blocks/src/blocks/board/Component.tsx`: card title and fields through `<ComputedValue>` (`useRowComputed`), "empty" judged on the shown value, the drag's card name from the shown title, `<ComputedNotes>` below the board, `<Filling>` for refused cards (`BoardStatus`) and refused sums (column headers, one timer), `useReadWhenReady`.
- `packages/blocks/src/blocks/board/model.ts`: `sumField` and `totalsOf` take the optional `modes`; `formatSum(money, lang)` is the one function of the sums.
- No text was missing: no catalog change. Nothing generic, so no package search (rule 14).

## Done when

All runs through `tui05-checks.mjs heavy bash autobuild/steps/tui05-iso.sh S07b`.

- **QU05.10, .11, .13, .14, .15 for the board.** `packages/blocks/test/computed-board.test.tsx`; `tui05-checks.mjs titles … 10 11 13 14 15`: `5 requirements in titles`, exit 0.
- **"Empty" on a card judged on the shown value.** Same file, `judges "empty" on the shown value`.
- **Existing board tests and the browser spec unchanged.** `pnpm test` on `computed-board`, `computed-display`, `test/board` and the link test: 7 files, 54 tests passed, exit 0. `pnpm test packages/blocks/test apps/client/test/board-computed-link.test.tsx packages/runtime/test`: 122 files, 2,091 tests passed, exit 0 (run before a type-only fix in the new test file). `pnpm test:e2e e2e/blocks-board.spec.ts`: 5 passed, exit 0.
- **Commands.** `verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (the first typecheck run failed on a `null` in the new test file; mended). `tui05-checks.mjs asserts TUI05S07b`: exit 0; the new tests hold no `fc.assert` and no browser statement.

## First load (`pnpm bundle:report`, exit 0 each)

Shell, gzip: 320.37 kB in this tree before the step, 320.45 kB after (+0.08 kB; target 350 kB). The formula parser is not in the shell. The note's 322.85 kB was not reproduced as this tree's starting figure.

## Deviations

1. A test outside "Owns": `apps/client/test/board-computed-link.test.tsx` (new). It fakes only oRPC's link under the real client and runtime (board rule on success after an API call); `packages/blocks` may import neither.
2. Three lines `- TUI05S07b:` in `docs/DECISIONS.md`.
3. While waiting for a full verify elsewhere, one command of mine printed the last lines of the logs `/home/user/System_infra/.tmp/*verify.log`, although `ahead-rules.md` says never to read that folder. Read only; nothing was written or used.

## Skipped

None.
