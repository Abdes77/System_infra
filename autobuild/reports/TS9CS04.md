STATUS: DONE

A totals query with `groupBy` and `thenBy` is now answered from stored totals when the matcher accepts both keys. A query with a member the code does not know is computed live.

## Done when

1. `pnpm test:rollups` (both layouts, slow file included): `Test Files 17 passed (17)`, `Tests 673 passed (673)` in each layout; 63 s in all. In each layout the slow oracle printed `TS9B-KT2: 5129 comparisons, 0 differences, 1407 live`, and its second line says `1495 of two keys` (`read and export`: 307 stored with one key, 212 with two).
2. `pnpm test packages/records/test`: `Test Files 118 passed | 1 skipped (119)`, `Tests 3907 passed | 4 skipped (3911)`. This step added no skipped test.
   `pnpm test:contract packages/records/test/contract packages/permissions/test/contract`: `Tests 1810 passed (1810)`; no file under either folder changed.
3. `pnpm test packages/server/test/totals/request.test.ts`: `Tests 10 passed (10)`, `convert-two-keys:` included.
4. `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: exit 0 each.
5. Full `pnpm verify`, one run to its end on the final code and tests: `Test Files 2369 passed | 34 skipped (2403)`, `Tests 96907 passed | 63 skipped (96970)`, `verify: ok in 1843.2 s`. Only this report was written after it.

Verify: exit 0

The tags of the brief are in `packages/records/test/rollup/store-then-by.test.ts` (26 tests, 13 per storage), and `convert-two-keys:` is in `request.test.ts`.

Two temporary faults were put into `store-totals.ts` to see whether the tests notice; both were taken out again:
- `unknownMembers: false`: `unknown-member-live:` fails on both storages.
- The second key left out of `groupKeys`: 22 of the 26 tests fail.

Taking `moneyCounts`, `period` and `field` out of the constant `KNOWN` gave a type error for each of its three lists.

Reused: `matchRollup`, `answerFromRollup` (`key2`), `totalsParts`, `convertedTotals` and `rangeFilter` of the report blocks, all unchanged. In the tests: `both`, `served`, `wentLive`, `refusalOf`, `policyFor`, `storeOf`, `definition`, `startRollup`, `buildAll`, `announce`, `runPass`, `putRecords`, `recordingDb`, `setRollupState`, `inChange`. New in the code: `Members`, `KNOWN`, `saysMore`, `hasUnknownMembers`. No outside code was searched for: the step is platform-specific.

Deviations:
- The two TS9B tests in `store-answer.test.ts` that used `thenBy` as their example of advice `group` now use `email`, which is no dimension, as the brief says. `memory-separate:` groups by `email` alone. `advice:` keeps two keys, choice then `email`, because a grouping by `email` alone already stands beside it.
- `thenby-money:` uses rows of its own, not those of `money-counts.test.ts`: the same form (choice then month, two currencies, a rounded average whose product is not the exact sum).
- `convert-two-keys:` builds a second rollup (stage, by time of creation) for itself and switches it off at the end, because the file's own rollup has one dimension.
- A `read and export` person can still be answered live in the oracle (186 times) for reasons that hold for other persons too: an empty id list, or a rollup or question that does not fit. All answers were equal.
- `docs/ARCHITECTURE.md`, section "Stored totals in the record store (track TS9B)", still says "`thenBy` is computed live". It is not in this step's files; TS9CS12 writes that document and should correct the sentence.

Skipped: none

Stored cases: from stored totals, each with a rollup made for it: choice then text with every measure; text then choice; number then month and back; week then choice and back; month then year of one date field; `thenBy` equal to `groupBy`; no `key2` without `thenBy`; filter and read condition first; 1,001 pairs (truncated). Exactly 1,000 pairs is stored in data of its own without a filter. Live and equal: month of `date` then week of `date_time` (advice `group`); the 1,000 pairs under `lt` on a number (advice `filter`). The refusals are the same. T10B's guard case with two keys was not repeated on stored totals.

Frozen files: `docs/contracts/records.md` (§6.7, the one sentence on `thenBy`), with `tools/contract-frozen.json` and the record line at the end of `docs/DECISIONS.md`. The review it names, `autobuild/reports/TS9CS04.review.md`, is still to be written.

Time added: about 1 s to `packages/records/test/rollup` in one layout (17.2 s before in one run; 17.8 to 18.2 s after in three). The new file takes 2.5 s of test time beside the others.
