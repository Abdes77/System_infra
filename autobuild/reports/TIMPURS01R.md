STATUS: DONE

Verify: exit 0

The saved work of TIMPURS01 is applied, read against Q40.700, and its comparison is corrected to the two limits that the
coordinator decided. The work of this step did not change between the four whole runs.

The green run was started by the coordinator on 30 December 2026 at 03:57 UTC, on 0521a5bb6 with the work of this step in
the tree. I read the end of its log, `.tmp/timpurs01r-verify.log`:

```
 Test Files  3299 passed | 41 skipped (3340)
      Tests  146870 passed | 89 skipped (146959)
verify: ok in 4218.7 s
exit 0
```

In it cuts.test.ts (63), cuts-caller.test.ts (15) and hostile.test.ts (51) pass, and so do all files named below. The work of
this step was committed as it stood while it ran (d22bfcc14, the coordinator's); that changed no file.

Verify notes: three whole runs before it ended with `exit 1`, each time only in files outside this package that pass alone.
Logs: `.tmp/timpurs01r-verify-1.log`, `-2.log`, `-3.log`.

| Red | Run | Cause | Now |
| --- | --- | --- | --- |
| server-admin/test/revenue/deletion.test.ts, 4 cases | 1, 2 | a foreign key from `funnel_events` to `signups`: tools/db/prune-test-tenants.test.ts planted very old sign-ups with an event, which this file deletes. The two together failed without our change too | repaired on main |
| ads-wire-google/test/media.test.ts, 1 case | 1, 2 | the stack ran over in a regular expression of the test's own helper, on a body of 6 MB | repaired by the coordinator's cherry-pick |
| server/test/sites/door/review-order41.test.ts, `for=constructor` | 2 | a door rule of that name, left in the shared table by another test file (c3f58a67d) | repaired on main |
| the same file, "a wrong proof is checked without the derivation a sum costs" | 3 | it compares two times: 154 ms against 121 allowed. A busy moment of the machine is likely, not proved | not changed; green in run 4 |

The coordinator's commits, not changes of this step: the merge of main 79c123d8e2 (d42f703f8), the repair of the helper of
ads-wire-google (849cfeb56, from d4d0c906cd), and before the green run `packages/intake-docs/test/attacks.ts` and
`hostile.test.ts` (0521a5bb6, from 36fe23fba3: each shipped limit of a drawn page has an attack of its own).

Time notes: the last row of the table, 154 ms against 121; alone it passed. No case of this step failed on time.

## Done when

- **`cuts:` and `caller:` pass with exactly the limits above: met.** `pnpm exec vitest run
  packages/intake-docs/test/cuts.test.ts`: `63 passed (63)`; `.../cuts-caller.test.ts`: `15 passed (15)`. The step's
  first check passes. This step changed of the older files only the list of exports in shapes.test.ts.
  `pnpm test packages/intake-docs/test/`: `31 passed (31)` files, `1639 passed (1639)` tests, before and after the merge.
- **`src/index.ts` loads and `drawCuts` answers while loading the canvas fails: met**, by cuts-caller.test.ts: the import of
  the canvas, `canvas.ts` and `bands.ts` rejects there; `drawCuts` (PDF and photo), `drawPage` and `readDocument` work.
- **Typecheck, lint and check: met.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, before and
  after the merge.
- **A full verify at exit 0: met**, see above.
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
- The brief's comparison of `packages/server-admin/test` in two trees was left out, as the coordinator said, and the
  whole verify was run four times.
- From the saved work: `drawn` and `cut` stand in `DrawEmit`, which extends `Emit`; the caller clamps boxes and margins
  before it sends them, because JSON has no infinity; compared are page 1 and each further page with a value, of the two
  documents of 26 pages (`border-01`, `border-02`) page 1 only.

Skipped: none.
