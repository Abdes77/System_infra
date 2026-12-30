STATUS: BLOCKED

`drawCuts` is built, wired and tested. One target of the brief does not hold and cannot hold as written, so four cases
of `packages/intake-docs/test/cuts.test.ts` fail and the full verify ends with exit 1. The limit was not moved.

## What is missing: the limit of 4 of 255 for four noisy scans

Q40.700 and the brief ask for a mean difference of at most 4 of 255 against today's `cutBands`, `wholeImage` and
`cropPlace`, for every drawable document at turns 0 and 90. At turn 0 every picture is within it. At turn 90 five
pictures of four documents are over it:

| Document, turned by 90 | Picture | Difference |
| --- | --- | --- |
| scan-04 | first band / one of its places | 5.76 / 4.03 |
| scan-14 | first band | 4.53 |
| scan-11 | first band | 4.49 |
| scan-06 | first band | 4.13 |

The cut is right; the difference is JPEG loss:
- Moving those bands by one pixel already gives 7.1 to 10.6. There is no bias (mean signed difference at most 0.09).
- Today's functions cut out of a JPEG of quality 92 and encode again at 85; the reader encodes once at 85, as the
  brief demands. Plain noise encoded in these two ways, without any code of ours, differs by up to 8.4 when both rounds
  have the same grid of 8 pixels (a first band has), and by up to 5.5 when they have not.

So "encoded once at `QUALITY` 85" and "at most 4 for each picture" exclude each other for a page with that much noise.

**Needed from the coordinator:** a corrected measure or limit for this one comparison. Two ways, with figures:
1. Keep 4 and compare the means of 2 by 2 pixels. Over the bands and wholes of all first pages the most is then 1.83;
   a cut moved by 8 pixels still gives 6.45 to 8.01 on the four bands above. Places were not measured this way.
2. Keep the measure and take a limit of 6 (the most is 5.76). The same four bands moved by 8 pixels give 9.65 to 12.99.

Either is a change of `difference` or `MOST` at the head of `packages/intake-docs/test/cuts.test.ts`; no code changes.

## Done when

- **Both new files pass with the counts, every older test of the package passes: NOT MET.**
  - `pnpm exec vitest run packages/intake-docs/test/cuts.test.ts`: `4 failed | 54 passed (58)`, the four above.
  - `pnpm exec vitest run packages/intake-docs/test/cuts-caller.test.ts`: `15 passed (15)`.
  - `pnpm test packages/intake-docs/test/`: `Test Files 1 failed | 30 passed (31)`, `Tests 4 failed | 1630 passed
    (1634)`; the four are the same, so every older test passes. Of the older files only the list of exports in
    `shapes.test.ts` changed.
- **`src/index.ts` loads and `drawCuts` answers while loading the canvas fails: met.** `cuts-caller.test.ts` proves that
  the import of the canvas, `canvas.ts` and `bands.ts` rejects, that the package loads, and that `drawCuts` (PDF and
  photo), `drawPage` and `readDocument` work.
- **Typecheck, lint, check: met.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- **Full verify: NOT MET.** `pnpm verify` was run to its end (77 minutes here) and its log ends with `exit 1`:
  `Test Files 3 failed | 3278 passed | 39 skipped`, `Tests 9 failed | 145439 passed | 86 skipped`.
- **docs/DECISIONS.md: met.** Five lines `- TIMPURS01:`, the first on the ruling, the last on the open limit.
- **The lines of this report** are below. `Q40.715:` is left to the reviewer, as the brief says.

Verify notes: beside the four cases, two files of other parts failed in the full run and pass alone (11 of 11, 2 of 2):
`packages/server-admin/test/revenue/deletion.test.ts` (a foreign key from `funnel_events` to `signups`) and
`packages/server-admin/test/restore/imports.test.ts` (one more hook registered, `voice.keep_recordings.off`). Both look
like state left by other test files; neither package uses `@erp/intake-docs`. The whole run was not repeated, because
it cannot end with exit 0 before the limit is decided.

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

Decodes in the caller: 0

Existing code: nothing was searched outside; the step is glue of this package. Used what is installed: `@napi-rs/canvas`
in the reader, `image-dimensions` for the header in the caller. No file was copied and no dependency added.

For the chain session: for the tracks TIMPU3 and TIMPU. The signature is the one above, word for word. Call `drawCuts`,
not `cutBands`, `wholeImage` or `cropPlace`. Hold back every picture whose `hiddenText` is not `none`; until TIMPURS01A
it is always `unknown`.

Seconds added: about 34 (`cuts.test.ts` 32 s, `cuts-caller.test.ts` 2 s, each run alone), over the 10 s of the step.
The target wins: 44 documents, two turns, each drawn three times, and today's functions decode the page for each value.

Deviations:
- `drawn` and `cut` stand in `DrawEmit`, which extends `Emit`, so that two older tests with an `Emit` of their own did
  not have to change.
- The caller clamps boxes and margins before it sends them: JSON has no infinity, and the two plans would differ.
- "The places of its values" are the first, a middle and the last value of a page. Compared are page 1 and each further
  page with a value; of the two documents of 26 pages (`border-01`, `border-02`) page 1 only.
- The brief has the full verify after the narrow checks pass. It was run with the four cases failing, to show what else
  is touched.

Tests corrected: `packages/intake-docs/test/shapes.test.ts`, the list of exports, as the brief names it.

Skipped: none.
