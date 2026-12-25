STATUS: DONE

`shareOf` and `SHARE_RULE` are built in `packages/finder/src/share.ts`. The tests are `test/share-run.ts`, run by `share.test.ts` (happy-dom) and `share.node.test.ts` (node). 270 lines together.

## Done when

1. `node packages/finder/test/gate.mjs purity surface internal internal.node share share.node` exits 0 and prints `gate ok: purity surface internal internal.node share share.node`.
   The tests cover every line of the table, both edges of 200 places, 40 approaches and the capacity, each neighbouring pair of the order, staff 0 and 10,000, measured above and below 1,000 while only the AI says so, and 20,000 seeded facts that reach all 11 rule values.
2. `node tools/verify.mjs --only typecheck`: exit 0, `verify: pnpm typecheck ok`.
   `node tools/verify.mjs --only lint`: exit 0, `verify: pnpm lint ok` (the warnings and infos are not in the files of this step).
   `node tools/verify.mjs --only check`: exit 0, `verify: pnpm check ok`.

All ran on the final code. After them only the two lines in `docs/DECISIONS.md` and this report were written. `pnpm verify` and `pnpm test:e2e` were not run (rule of the track).

## Existing code

No package search: the step is the platform's own table and arithmetic (BigInt is built in).

## Decisions:

- TLFKS08: a share of 0 basis points that staff set, or that the results measured, answers `too_small` (not 2, 6 or 7): the last limit applies to rule 2 too, and 0 pays for no approach.
- TLFKS08: facts that no rule names are read on the safe side: basis points are cut to 0 to 10,000 and rounded down (not a number: 0), a price that is not a safe integer of 1 or more gives `too_small`, and a count of places or countries that is not a number fails its row.

Deviations: none.

Skipped: none.
