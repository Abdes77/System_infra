STATUS: NOT GREEN: the step is finished and its own checks pass, but the whole run on the merged tree ended with exit 1 for one test of 146,958: packages/server/test/sites/door/review-order41.test.ts, a comparison of two times ("a wrong proof is checked without the derivation a sum costs"). It passes alone (20 of 20); whether it fails without the change was not tried, and it uses nothing of this package.

The saved work of TIMPURS01 is applied, read against Q40.700, and its comparison is corrected to the two limits that the
coordinator decided. The work of this step did not change between the three whole runs.

## The three whole runs

`pnpm verify`, to its end each time. Runs 1 and 2 were on 670d809f9. Before run 3 the coordinator merged main 79c123d8e2
(commit d42f703f8) and cherry-picked the repair of the test helper of ads-wire-google (commit 849cfeb56, from d4d0c906cd:
`packages/ads-wire-google/test/fields.ts` and a new `json-body.test.ts`). Both commits are the coordinator's, not changes
of this step. Logs: `.tmp/timpurs01r-verify-1.log`, `-2.log`, `-3.log` (the last is `.tmp/timpurs01r-verify.log`).

| | Run 1 | Run 2 | Run 3, merged | Alone |
| --- | --- | --- | --- | --- |
| Ends with | `exit 1` | `exit 1` | `exit 1` | |
| Tests failed / passed / skipped | 5 / 145,448 / 86 | 6 / 145,447 / 86 | 1 / 146,868 / 89 | |
| Length of the tests | 3,874 s | 4,128 s | 4,385 s | |
| server-admin/test/revenue/deletion.test.ts | 4 of 11 red | 4 of 11 red | green | pass |
| ads-wire-google/test/media.test.ts | 1 of 24 red | 1 of 24 red | green | pass |
| server/test/sites/door/review-order41.test.ts | green | 1 of 20 red | 1 of 20 red, another case | pass, before and after the merge |
| server-admin/test/restore/imports.test.ts | green | green | green | not run |
| intake-docs: cuts.test.ts, cuts-caller.test.ts | pass | pass | pass | pass |

Verify notes:

- **Run 3, the one that is open:** review-order41.test.ts, "P6: what a flood costs > a wrong proof is checked without the
  derivation a sum costs, so checking is cheaper than asking":

  ```
  AssertionError: expected 154.0706539999992 to be less than 120.99180633333344
   > packages/server/test/sites/door/review-order41.test.ts:678:22
     expect(checking).toBeLessThan(asking / 3);
  ```

  It measures two pieces of work one after the other and wants one to take less than a third of the other. Checking took
  154 ms where 121 were allowed (asking: 363). It passed in runs 1 and 2 and alone after run 3. That a busy moment of
  the machine fell on one of the two pieces is likely, but not proved. The file was not changed and the run not repeated.
- **review-order41.test.ts in run 2** was another case: `for=constructor` got a ticket (200) where 400 is expected. My
  first report said that this may be a fault of the code. It is not: main's repair c3f58a67d names the cause, a door rule
  named `constructor` that another test file (rules.test.ts) left in the shared table. Green in run 3.
- **deletion.test.ts in runs 1 and 2**, four cases of "the baseline of a revenue goal":

  ```
  PostgresError: update or delete on table "signups" violates foreign key constraint "funnel_events_signup_id_fkey" on table "funnel_events"
   > Object.query packages/db/src/testing.ts:77:20
   > Module.withConn packages/db/src/testing.ts:97:12
   > emptyYear packages/server-admin/test/revenue/deletion.test.ts:452:7
  ```

  Not our change: together with `tools/db/prune-test-tenants.test.ts`, which planted very old sign-ups with a funnel event, it
  failed in this tree and in a clean copy of 670d809f9. Main's repair is in the merge. Green in run 3.
- **media.test.ts in runs 1 and 2**: `RangeError: Maximum call stack size exceeded` in the test's own helper
  (fields.ts:50). Green in run 3, with the cherry-picked repair.
- No process of mine is running, and the copy of the repository is removed.

Time notes: the case of run 3 above, 154 ms against 121; alone it passes. No case of this step failed on time.

## Done when

- **`cuts:` and `caller:` pass with exactly the limits above: met.** `pnpm exec vitest run
  packages/intake-docs/test/cuts.test.ts`: `63 passed (63)`; `.../cuts-caller.test.ts`: `15 passed (15)`. The step's
  first check passes. Of the older files only the list of exports in shapes.test.ts changed.
  `pnpm test packages/intake-docs/test/`: `31 passed (31)` files, `1639 passed (1639)` tests, before and after the merge.
- **`src/index.ts` loads and `drawCuts` answers while loading the canvas fails: met**, by cuts-caller.test.ts: the import of
  the canvas, `canvas.ts` and `bands.ts` rejects there; `drawCuts` (PDF and photo), `drawPage` and `readDocument` work.
- **Typecheck, lint and check: met.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, before and
  after the merge.
- **A full verify at exit 0: NOT MET**, see above. The line that says so is therefore left out, and the two checks on it fail.
- **docs/DECISIONS.md: met.** The `OPEN` line is replaced by `- TIMPURS01R:` with the figures; a second line says where the
  proof goes further than the brief. The other four `- TIMPURS01:` lines stand.
- **`Limits judged:` and `Q40.715:`** are the reviewer's to answer.

Interface: (final)

```ts
type Cut = 'none' | 'bands' | 'whole' | { strips: { from: number; share: number }[] };
drawCuts(input: { bytes: Uint8Array; page: number; width?: number; turn?: Turn; cut: Cut;
  places?: { box: Box; margin?: number }[]; signal?: AbortSignal },
  runner: ReaderRunner): Promise<DrawnCuts>;
interface DrawnCuts { page: number; turn: Turn; width: number; height: number;
  pieces: Band[]; places: { jpeg: Uint8Array; width: number; height: number }[];
  hiddenText: 'none' | 'some' | 'unknown' }
```

`Cut` and `DrawnCuts` are exported as types. `cutBands`, `wholeImage` and `cropPlace` are no longer exported.

Limits: (of 255)

1. Mean difference over the pixels: at most **4**; at most **6** only for scan-04, scan-06, scan-11, scan-14 turned by 90.
2. Mean difference over the means of 2 by 2 pixels: at most **2.5**, for every picture without exception.

**Why 4 everywhere could not be met.** Today's functions cut from a JPEG of quality 92 and encode again at 85. The reader
encodes once at 85, as Q40.700 demands. I measured that difference alone, on grey noise made by a script, 1,344 by 896,
with the canvas and none of our code (pixels / 2 by 2):

| Standard deviation of the noise | Both rounds on the same grid of 8 (as in a first band) | Second grid 4 rows off |
| --- | --- | --- |
| 5 | 6.19 / 1.83 | 3.01 / 1.15 |
| 10 | 8.40 / 2.06 | 5.14 / 1.44 |
| 15 | 8.26 / 1.98 | 5.49 / 1.48 |
| 20 | 7.88 / 1.90 | 5.52 / 1.47 |
| 30 | 7.22 / 1.80 | 5.45 / 1.47 |
| 40 | 6.70 / 1.73 | 5.29 / 1.48 |

So noise goes over 4 with no cut involved, and stays under 2.5 in the second measure.

**The most measured**, over 607 pictures at turns 0 and 90 (245 bands, 98 wholes, 264 places) and 13 more of text-01 at
180 and 270:

| | Pixels | 2 by 2 |
| --- | --- | --- |
| Over 4, all five: first band at 90 of scan-04, scan-14, scan-11, scan-06; third place of scan-04 at 90 | 5.76, 4.53, 4.49, 4.13; 4.03 | 1.83, 1.65, 1.64, 1.55; 1.40 |
| Bands and wholes held to 4 | 3.91 (scan-04 upright) | 1.50 (scan-04 upright) |
| Places held to 4 | 3.12 (photo-06 at 90) | 1.53 (hand-01 at 90) |

**The least of the moved cuts:**

| | Pixels | 2 by 2 |
| --- | --- | --- |
| The four first bands at 90, by 8 pixels to each side | 9.65 | 6.45 |
| The same, by 1 pixel up or down | 6.23 | 3.63 |
| The same, by 1 pixel sideways (only the second measure is asked) | 5.90 | 3.49 |
| Third place of scan-04 at 90, by 8 pixels to each side | 22.94 | 18.13 |
| text-01, by 8 pixels | 9.72 | 8.39 |

**Against the old limit.** Each of the 620 pictures was held against cuts moved by 1, 2 and 8 pixels, 6,200 in all. The old
limit catches 4,810, the two new ones 5,170, and none that the old one catches passes the new ones. 1,030 pass both, as
the old check let them: a moved cut of a page with little on it differs little. This was a script that is not kept; it
tried moves only, no scaled cuts and no other strips.

Decodes in the caller: 0

Repairs: none in the code of the package. Two things were checked beyond the saved tests:
- `cutBands`, `wholeImage` and `cropPlace` now share `plan.ts` with `drawCuts`, so a fault in the plan would be on both
  sides of the comparison. They were held against the committed `bands.ts` of HEAD: for all 620 pictures the JPEGs are the same byte
  for byte, and the ids, sizes and places of the bands and wholes the same.
- The report of TIMPURS01 said that one pixel gives 7.1 to 10.6. Measured here it is 5.90 to 9.10 at the least for each scan,
  and that is why the second measure is needed sideways.

Existing code: nothing was searched outside; the step is glue of this package. Used what is installed: `@napi-rs/canvas`
in the reader, `image-dimensions` for the header in the caller. No file was copied and no dependency added.

For the chain session: for the tracks TIMPU3 and TIMPU. The signature is the one above, word for word. Call `drawCuts`,
not `cutBands`, `wholeImage` or `cropPlace`. Hold back every picture whose `hiddenText` is not `none`; until TIMPURS01A
it is always `unknown`.

Seconds added: 33 (`cuts.test.ts` 30 s, `cuts-caller.test.ts` 3 s, wall time, each run alone), within the 36 of the step.

Tests corrected:
- `packages/intake-docs/test/cuts.test.ts`, new in the saved work: the comparison, as the brief decides it.
- `packages/intake-docs/test/shapes.test.ts`: the list of exports, as the brief names it.

Deviations:
- The proof that the comparison can fail asks a little more than the brief: the moved cuts of text-01 have to be over the
  second limit too, and the four bands moved one pixel sideways over the second limit.
- The brief's comparison of `packages/server-admin/test` in two trees was left out, and a third whole run was made, as the
  coordinator said.
- From the saved work: `drawn` and `cut` stand in `DrawEmit`, which extends `Emit`; the caller clamps boxes and margins
  before it sends them, because JSON has no infinity; compared are page 1 and each further page with a value, of the two
  documents of 26 pages (`border-01`, `border-02`) page 1 only.

Skipped: none.
