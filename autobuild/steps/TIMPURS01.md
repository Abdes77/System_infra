# TIMPURS01 · Pictures cut in the reader: job, answer, server's check

## Outcome

The reading process draws a page once and cuts every picture out of it. The caller's process decodes no picture: it works out from the drawn size alone which JPEGs must come, refuses anything else, and builds `toPage` itself. The signature is final from here on, so that other tracks can build against it. (Q40.700)

## Read

- autobuild/SPEC.md, "Decided here" and Q40.700; docs/design/part-40.md 15.1 point 3 and 15.4
- packages/intake-docs/src/pictures/{bands,draw,page,canvas,errors}.ts, src/index.ts, src/types.ts (`Band`, `PageImage`), src/process/{protocol,parent,entry}.ts
- packages/intake-docs/test/pictures.test.ts lines 751 to 940, test/jpeg.test.ts, test/pixels.ts, test/shapes.test.ts lines 60 to 90

## Owns

- packages/intake-docs/src/pictures/** , src/index.ts, src/types.ts, src/process/{protocol,parent,entry}.ts (the new job and its messages only)
- packages/intake-docs/test/cuts.test.ts, test/cuts-caller.test.ts (new); test/shapes.test.ts (the list of exports), test/imports.test.ts (only if a new file needs naming)
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- `drawPage` and its result stay as they are. `cutBands`, `wholeImage` and `cropPlace` stay in `src/pictures/bands.ts` for the comparison of the tests; they only leave `src/index.ts`.

## Interfaces

Exported from `src/index.ts`, in place of the three functions:

```ts
type Cut = 'none' | 'bands' | 'whole' | { strips: { from: number; share: number }[] }; // of the turned page, 1 to 20
drawCuts(input: { bytes: Uint8Array; page: number; width?: number; turn?: Turn; cut: Cut;
  places?: { box: Box; margin?: number }[]; signal?: AbortSignal },                    // at most 20 places
  runner: ReaderRunner): Promise<DrawnCuts>;
interface DrawnCuts { page: number; turn: Turn; width: number; height: number;  // of the drawn page
  pieces: Band[]; places: { jpeg: Uint8Array; width: number; height: number }[];
  hiddenText: 'none' | 'some' | 'unknown' }                                    // Q40.715
```

- **`hiddenText` is always `'unknown'` in this step**, put there by the caller; the reader says nothing about it and no message is added for it. Its comment says so, and that whoever sends a picture to a model treats all but `none` as "hold back". Step TIMPURS01A works it out.
- Keep the step to this: no other new option, file or message than named here.
- **Files without the canvas.** Today `src/index.ts` loads `@napi-rs/canvas` in the caller: `checkImage` stands in `bands.ts`, which imports `canvas.ts`. Split `src/pictures/` so that what the caller needs has no canvas behind it: the sizes and constants, `isDrawable`, `headerSize`, `oneBaselineJpeg`, `turnedSize`, `checkImage`, the maps `UPRIGHT` and `TURNED`, `band`, `wholeSize`, the margin and span rule of `cropPlace`. `canvas.ts` and `bands.ts` go on exporting the names that tests import from them. One rule stands in one place: the old functions use the same geometry.
- **One plan for both sides**: a pure function that takes the drawn size, `turn`, `cut` and `places` and gives the list of pictures in their order (first the pieces, then the places), each with its rectangle in the drawn page and the size of its JPEG. The reader cuts by it, the caller expects by it. Bands: `BAND_HEIGHT` 896, `OVERLAP` 84, as today. A strip is `from` and `share` of the height, out to whole pixels, at least one pixel; it and `whole` get their size by `wholeSize`, which leaves a small one as it is. Ids: `<page>-<turn>-<n>` for bands, `-whole`, and `-s<n>` for strips.
- **Wrong use** is a `RangeError` before a process is started: page, width and turn as in `drawWith`; 1 to 20 strips with `0 <= from < 1`, `0 < share`, `from + share <= 1` (1e-9 to spare); at most 20 places. A box is taken as `cropPlace` takes it (clamped, turned round), so whatever it is, a picture of at least a pixel comes. `'none'` without places is allowed and gives the size alone.
- **The job** is the task `draw` with `cut` and `places` beside page, width and turn; without `cut` the task answers as today. The page is drawn once. The answer: first a message `drawn` (width, height, page, turn), then one message for each picture (its number from 1, width, height, and the JPEG as the bytes of the frame), then `done`. `emit` gets a call for each.
- Each picture is drawn from the drawn canvas itself (white ground, smoothing as `whiteCanvas`) and encoded once at `QUALITY` 85; its canvas is released before the next. The page is never encoded.
- **The caller believes nothing.** On `drawn`: page and turn are those asked for; `isDrawable`; the width is never larger than asked (1,344 when not given); else `corrupt` (`picture_too_large` when only `isDrawable` fails). Then it works out the plan. Each picture must be the next of the plan in number, width and height; one too many, one missing at `done`, a second `drawn`, a picture before it, or the old `picture` in this job ends the process and is `corrupt`. `checkImage` runs on each JPEG. `toPage` and the ids are built here from the plan; nothing the reader said goes into them.
- Errors as `drawPage`: `DocReadError` with the code, `RangeError` for a page the document has not. `signal`, the clocks and `MAX_ANSWER` as for any job.

## Tests

`cuts:` (cuts.test.ts, real processes by `nodeRunner`, at least 14):
- for **every** drawable document of the package and turns 0 and 90 (the other two for one document): `bands`, `whole` and the places of its values, against today's `cutBands`, `wholeImage` and `cropPlace` on `drawPage`'s picture: same count, ids, widths, heights, the same `toPage` of three boxes (1e-9), and a mean difference of at most 4 of 255 for each picture;
- the same comparison with the cut moved by 8 pixels **fails** (a case that expects the measure to be over 4 for a page with text): without it the bound proves nothing;
- strips: halves of a band show what the band shows; 1 and 20 strips; 0 and 21, `from` 1, `share` 0, `NaN` refused before a start; 20 and 21 places; a box outside the page;
- `hiddenText` is `unknown` for each of them; `'none'` without places;
- page not there, width of a small photo (at most twice its own), `time` by signal, two pages one after another.

`caller:` (cuts-caller.test.ts, at least 12) has `vi.mock('@napi-rs/canvas', () => { throw new Error('the canvas is closed here') })` at its head and imports no helper that loads the canvas (not pixels.ts). It proves that the mock works (importing the canvas rejects), that `src/index.ts` loads, that `drawCuts` for a PDF and a photo and `readDocument` work, and, with a made runner that answers by hand: wrong width, height, page or turn in `drawn`; wider than asked; over 12,000,000 pixels; a picture missing, doubled, swapped, of another size; bytes that `checkImage` refuses (progressive, EXIF, bytes behind the end); a second `drawn`; an old `picture`. Each is `corrupt` or `picture_too_large` and the process is ended.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS01').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs01-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs01-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS01.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS01:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 10 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.

## Done when

- both new files pass with the counts above, and every older test of the package passes; changed are only the list of exports in shapes.test.ts and what a moved name needs
- `src/index.ts` loads, and `drawCuts` answers, while loading the canvas in the caller fails
- typecheck, lint and check pass; `Verify: exit 0` after a full verify
- docs/DECISIONS.md has a line `- TIMPURS01:` that says: **the runner of this track is built before the coordinator's ruling on `egress-allow.json` and before the project's own token was tried, against the stand-in only, although section 15.2 and 15.8 put both first** (decision 2 of the spec), and that without a ruling the track closes without the binding
- the report has `Interface:` (the exported signatures, final), `Decodes in the caller: 0`, `Existing code:`, and `For the chain session:` for the tracks TIMPU3 and TIMPU: the signature word for word; call `drawCuts`, not `cutBands`, `wholeImage` or `cropPlace`; hold back every picture whose `hiddenText` is not `none`
- **Reviewer:** also read the wording of Q40.715 in autobuild/SPEC.md (it was added after the spec's own review): is it whole, can it be built with `lookAtPage` and `hiddenGlyphs`, does it promise more than it can hold? Write the answer under `Q40.715:` in your report; do not change the spec

## Out of scope

- Working out `hiddenText` (S01A), the words of the reader in `detail` and attachments (S02), the clocks (S03), callers in other tracks.
