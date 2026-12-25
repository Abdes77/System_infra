# TIMPV1S08: review

Seven problems found and repaired, none high. Four are medium and are the rest of kinds the step had repaired only in part (findings 1, 2, 4, 9 and 10 of its report). I found no way to another tenant's data, to another host, or to anything but a GET.

## Problems

Tests are in `packages/server/test/intake/sources/harden.test.ts`; sources are under `packages/server/src/intake/sources/`.

| No. | How serious | Problem | Change | Test |
| --- | --- | --- | --- | --- |
| R1 | medium | The step's report says of A6 "the rest ends". It did not: a page with one row set `emptyPages` back to 0, so one row after every 5,999 empty pages kept a read going for about 12 years at Pipedrive's pace | `run.ts`: `EMPTY_IN_ALL`, 500,000 empty pages in the whole read, then `bad_answer`; counted in the new optional `ReadState.emptyInAll` (`define.ts`) | "A6: a row now and then between empty pages ..." |
| R2 | medium | Long option labels chosen in every row: 200 rows with 40 fields became 800 MB of cells (measured), a page of 1,000 such rows about 4 GB. The limit of a cell held, the page had none | `pipedrive.ts`: `PAGE_CHARS`, 64 million characters a page, counted while the cells are made; more is `too_large`, so the runner asks for fewer rows | "A8: long labels chosen in every row ..." |
| R3 | medium | The flood was closed for rows but not for lists of fields and labels: 1.39 million empty descriptions (4 MB) took about 440 MB, 180,000 address fields 755 MB (measured) | `pipedrive.ts`: `DESCRIBED`, more than 20,000 is `bad_answer` before one is looked at. 10,000 fields are still cut and counted. A page of files over 1,000 is refused early too | "A8: a flood of fields or labels ..." |
| R4 | medium | A file linked to a record by a number JSON cannot hold exactly was put on another record. The step's report covers this only for the ids of rows | `pipedrive.ts` `fileOf`: `bad_answer` | "A8: a file whose record is a number ..." |
| R5 | low | For a yes or no value all options were still gone through twice for each cell | `cells.ts` `hasOption`, used by `chosen` | "A8: a yes or no is looked up ..." |
| R6 | low | A damaged saved state with `done: true` and a cursor left answered `done`, and the rest of the rows was lost without a word. A mark before the end was taken too | `run.ts` `isState`: `cursor_expired` | three new rows of "A3: a saved state with ..." |
| R7 | low | The first A1 test was named "... nor with the state of the first", which it does not try | Renamed "A1: another tenant cannot open the connection"; its assertions are the same. The last line of `Known limits:` in the step's report is settled by this | the test itself |

Eight new tests (three of them states). I saw all eight fail with the step's own versions of `cells.ts`, `define.ts`, `pipedrive.ts` and `run.ts`, while the other 72 passed; then I put the repairs back.

Two lines `- TIMPV1S08 (review):` are added at the end of `docs/DECISIONS.md`.

For TIMPVW: `ReadState.emptyInAll` must be saved with the rest, as `waitedMs`.

## Still open

Finding 11 of the step (a token sent back in JSON `\u` escapes reaches a page) stays open at medium. I read `call.ts`: it cleans the read output only of values the connector names, so the step's description is right, and the file is closed to this track.

## Checked without a change

- The step's repairs in `run.ts`, `cells.ts`, `define.ts` and `pipedrive.ts`, the week of waits and the time of `askSource` included.
- The connector `pipedrive.ts`: hosts, paths, inputs and paging.
- The two extra cases and their breakers; each fails for the reason it names.
- `cases.ts` is S03's (no difference to `1d6983408`). No assertion was removed or loosened.
- No file was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file was changed.

## Commands run after the last change of code

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/intake/sources packages/server/test/connectors` | exit 0; 21 files, 934 tests passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `pnpm exec tsc --noEmit -p .tmp/kit-ts.json` | exit 0 |
| KIMP figures | sample 18 rows, 649 requests; pipedrive 2,682 rows, 885 requests; missing, repeated, badRequests, badBuilds and found are 0 in both |

Not run: the full `pnpm verify`, since the code changes are only under `intake/sources` (gate note of the brief), so the step's `Verify:` line and its copy are from before this review; and `long.slow.test.ts`, which the step ran before these changes.
