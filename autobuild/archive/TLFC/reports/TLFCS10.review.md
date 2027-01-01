# TLFCS10 review: reading a release with DuckDB

Three problems found, all fixed. No frozen contract file changed.

## Found and changed

1. **Medium: a folder path was quoted, but DuckDB still read it as a pattern** (`tools/finder/release.mjs`). `--source /x/[a]` read `/x/a`
   without a word, `/x/*` read every folder beside it, and a folder named `confidence=0.1` replaced that column of the file, so every
   row was dropped. All three reads of a file now go through `fileSql`, which escapes `*`, `?` and `[` and sets `hive_partitioning = false`.
   New test: "are of the folder that was named, whatever characters its name has". It is red without the escape, and red without the option.
2. **Low: the order of `unknownDatasets` in the report depended on DuckDB's threads** (`tools/finder/release.mjs`), so the same release
   could give another JSON text. It is now by count, then by name. The dataset test asserts the order (it sorted before) and is red
   without the fix. The packed files never depended on it.
3. **Low: a wrong sum in `docs/research/finder-places.md`, `## Packed`.** "City, no region" of all countries is 2,697,337, not 2,697,317.

Also a comment at `INTERRUPT_AGAIN_MS`, from the measurement below.

## The builder's "not proven": an https read that hangs

Tried with DuckDB 2.0.1 and `httpfs` on a 206 MB file from a local server that turned bad after five requests, interrupted from second 3
at every second. These scripts were removed; they are not tests of the repository.

| Server | Result |
| --- | --- |
| cuts the connection in the middle of an answer | error "Transferred a partial file" |
| sends half the bytes as a complete answer | error on the size |
| never answers | `Interrupted!` after 210 s |
| sends half and then stalls | `Interrupted!` after 435 s |

So no such read gives fewer rows, and the interrupt does hold, but only once DuckDB's own tries are over. A file on a dead
connection can take about 17 minutes a try instead of 10, about 52 minutes for the three, and then the error names it. TLFCS12 and
TLFCS13 should allow for that in the time limit of their job.

## Checked, no change needed

- **Drops counted by SQL against `place.mjs`:** same country test, same closed test before confidence, same limit as a DOUBLE; null and NaN end
  in the same reason. In `packed.json` kept and dropped sum up to the rows in all eight countries.
- **Same bytes:** squares by name, places by id, ids that come twice by confidence and then text; `indexBuilder` sorts at its end.
- **A stream that breaks off:** an error or interrupt in the middle of a streamed result throws; it does not end the loop early.
- **Memory:** nothing of a country is held but counts per tile, one square, index sums and square entries.
- **SQL:** file names and countries are quoted, countries and release are checked first, the rest are bound values.
- **Figures:** every row of `## Packed` was worked out again from `packed.json` and `measured/places.json`: all equal, also the estimates,
  shares, the 67 without a name, and the bounds. Only the sum above was wrong.
- **Tests:** none weakened. `measure.mjs` changed only by two exports and comments.

## Left as it is

- Two rows of one id whose confidence differs only beyond the third decimal count as equal, and the smaller text decides. The
  catalogue holds thousandths, and the result does not depend on the order.

## Ran

- `pnpm test tools/finder/test/release.test.ts`: 18 passed. `pnpm test tools/finder`: 15 files, 330 tests passed.
- `pnpm exec biome check --write` on the step's code files; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run, by order: the full `pnpm verify` and the real release. So `fileSql` has not read the bucket itself since the change; it was
  tested on folders only.
