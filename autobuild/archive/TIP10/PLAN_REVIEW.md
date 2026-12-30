# Review of the plan of track TIP10 (the code reader)

Round one, 24 December 2026. The coordinator settled what the critics found; the planner checked each finding against
the code, changed `plan.json` and the briefs, and wrote this. "Applied" means as asked, unless a difference is named.

## Decided elsewhere

| # | Finding | What was done |
| --- | --- | --- |
| A | TIP1 builds the runner | Applied; the runner is there now and the real contract is worked in: round five. |
| B | `@zxing/library` 0.23.0 is decided | Applied in S01 (confirms four things; if one fails: `Package chosen: none`, S03 does not start) and S03 (sizes, angles, second look, maintenance mode). |

## Interfaces

| # | Finding | What was done |
| --- | --- | --- |
| 1 | `detect(frame, options)`, fixed number of tries | Applied: `DetectOptions` in `types.ts`; `decodePixels` knows no clock, the worker passes `stop`. |
| 2 | A way that rejects is passed over | Applied. Added: `detect` closes the frame only when it answers, so the next way gets the same frame. |
| 3 | List of supported formats | Applied. The file `formats.ts` is created in S01 with all seven, because S02 needs the default before S03 exists; S03 owns it and takes formats out. |
| 4 | One rule of confirmation | Applied: `confirm.ts` in S02, used for every way. The planner's addition in S03 (the next frame turned by 4 degrees) did not close the case of a phone lying still; round two, finding 3, replaces it. |

## KIP10

| # | Finding | What was done |
| --- | --- | --- |
| 5 | The pictures as plain data before S03 | Applied, written now: `packages/ui/test/code-reader/pictures60.json` (60 + 40, seeds 4800 to 4899), protected in every step. S03 fixes what each field means. The planner drew the 60 to see that they fit and can be seen; the reader was **not** run on them. `support/**` is protected from S05 on, so the drawing cannot be made easier either. |
| 6 | "0 bytes" must be able to fail | Applied. **The first trial was wrong**: it put the import into `LazyFormulaEditor.tsx`, which is in no client build, so it compared two equal builds. Repeated with `Builder.tsx` (round two, finding 1): 1,053,540 bytes in both builds, difference 0, and the second build does hold the stand-in and its worker; 123 bytes when the import stands in a file of the start. Two differences: the reading is in bytes **before gzip** (gzip sizes of equal builds differ by a few bytes through the hashes in file names), and the stylesheet is measured apart, because both builds scan the reader's folder and the difference would always be 0. |
| 7 | Bytes of the texts as a field | Applied. It stands inside `value`, because `writeReading` in `tools/kpi/lib.mjs` keeps no other field. S01 now says "no byte of JavaScript or CSS". |
| 8 | S06 gates on having measured | Applied; how the gate tells them apart with the real runner: round five. |
| 9 | Deep imports in plain node | Applied: `KIP10.mjs` starts `kip10/read.ts` with `--import tsx`. Tried: they load under tsx and under Vitest without any setting. |
| 10 | Small sets in `pnpm test` | Applied: S03 8 pictures without a code, at most 5 s; S06 none of the 60, at most 2 s. |

## Gates

| # | Finding | What was done |
| --- | --- | --- |
| 11 | S04's loop always failed | Right; replaced by the three searches. Every search and `node -e` check of the plan was run in bash in a scratch folder, once passing and once for each thing it looks for missing: all 18 pass, all 33 failing cases fail. Of the checks that call tools of the repository, those that can run today were run (`deploy-config`, `e2e-gate`, `frozen`, `findings`, `--floor`, which fails now as it should, `kpi-log`, `lint`, `check`, `bundle:report`). |
| 12 | S07's 15 s from the JSON report | Applied and tried with a present browser file: the number runs from the start of the first test, `beforeAll` included, to the end of the last. `afterAll` is not in it; the brief says to name it over half a second. Component and bytes tests added. |
| 13 | S08 without double runs | Applied. The gate alone runs the browser suite (`accept:run --strict`, then `--floor --raise`, `--floor`). The builder runs KIP10 once although the gate does too: his run stores the reading, the gate's writes nothing. As in S01 to S07 the gate asks for the line `Verify: exit 0` and does not run `pnpm verify` a second time (`skip_verify`, as in the archived tracks). `pnpm verify` does not contain `kpi:k1` or `kpi:k2`; only the wording for its own time limit stays. |

## Steps

| # | Finding | What was done |
| --- | --- | --- |
| 14 | S04 on Opus high, TAS3 | Applied. One addition to the facts: TAS3 changes **all eight** present fixtures, not three. Three are changed by both sides; the other five get their headers from TAS3 with the client at `camera=()`, so they need the joint value too. S04 lists them. |
| 15 | Falling over built in S02 | Applied, with a stand-in second way; S05 adds the package only. |
| 16 | The light | Applied: a row and tests in S02. |
| 17 | `pretendCamera` proven | Applied as test 2 of S07; one format from the files; the other-origin and sandbox rows stay. |
| 18 | Package in the worker only | Applied in S03 (esbuild) and S07 (every built file). The markers were read from a minified bundle. |
| 19 | Classes from the rest of `packages/ui/src` | Applied. `tailwind()` gets `dirs` beside `without`. |
| 20 | Ownership | Applied in the briefs and in `protect`; nothing says that builders work side by side. S03 now depends on S02 (`confirm.ts`). |
| 21 | HOWTO example | Applied in S08. |
| 22 | Shorter briefs | Applied: S01 206 to 185 lines, S02 143 to 134; the licence paragraph is gone from S04, S05, S07, S08 and shorter elsewhere. S03 stays at 149: the fixed meaning of the pictures (finding 5) came in; with round two it is 173. |

## Not applied

Nothing was refused. The differences are in 6, 13 and 14.

## Round two, 24 December 2026

| # | Finding | What was done |
| --- | --- | --- |
| 1 | The 0-byte trial compared two equal builds | Right, a fault of the planner. Applied in S06 with `Builder.tsx` and an import that cannot be dropped, repeated with a stand-in and a worker with the package; the second build must prove that it holds all three. |
| 2 | The worker's listener and `ui-side-effects.test.ts` | Applied in S03. Looked for a home outside the rule first: outside `packages/ui/src` the file would leave the type check (`tsconfig` includes `src` and `test`) and three checks, and another ending would only dodge the pattern, so the list with one path is the smaller change. The new case also asks that the listener is the file's only effect. In the trial the listener survived `sideEffects: ["*.css"]`. S06 protects the test. |
| 3 | The second look on the same frame | Applied in S03, for camera and picture. The sentence of S02 that no way confirms a camera frame itself is out of date; if S02 was issued with it, S03 holds. |
| 4 | K6 of this step | Applied in S08; the names stand in `tools/kpi/k6.mjs` (`K6_STEP`, row, `value.shellKb`). The check was tried: 1 passing case, 6 failing. The rows of `docs/KPI_LOG.md` are not in order of date, so the brief says which is the newest. The comparison is reported, not gated: rows of one day differ by 2.7 kB. |
| 5 | A control for the sandbox rows | Applied in S07 and tried: with `camera=*` the sandboxed frame still gets `SecurityError`. The rows prove that such a frame gets nothing, not that the header does it; report and threat model say so. |

## Round three, 25 December 2026

Two readings: a list of 37 rare cases of the camera, the worker and pictures, and an adversarial reading of S01's code.
S02 was issued already, so its brief is unchanged.

| Point | What was done |
| --- | --- |
| New step of kind `harden` | Applied: **TIP10S09**, Opus high, after S05 and before S07; S07, S06 and S08 depend on it. 29 cases, all that the list gives to S02 or S05, quoted with what must hold and the test. One step: S02's unfinished code guards a good part already, so many rows only need their proof. The gate looks for a row for each number (tried: 1 passing case, 5 failing). |
| Cases of S03 | Applied as a table in S03: 19 to 22, 24, 31 to 34, 37. S03 sends a copy of the frame and keeps the caller's. |
| Limits in seconds | The list gives a way of reading 3, 10 and 20 s. S03 has these for its worker; S09 puts 4, 12 and 25 s round **any** way, so that the inner limit speaks first. All chosen, not measured. |
| Cases 35, 36 | They are the list's only cases of S05 alone. S05 has not begun, so its brief asks for them now, with tests; S09 checks them as the other rows. |
| a. Ctrl+] | Applied in S05 and S07. Tried in Chromium: the key comes as `]` with `ctrlKey`, U+001D stands in the field. That scanners send it is marked as not proven, and stands in 12.TIP-4. |
| b. Pasted breaks | Applied in S05. One correction: Chromium makes the break a space (`SN-1 SN-2`), the test's browser drops it. Both are another code. |
| c. Shown code | Applied in S05: `whitespace-pre-wrap` is in the stylesheet already; the new pattern was tried on the six characters. `text.ts` is no longer in S05's `protect`. |
| d. When the package is open | Applied in S03. |
| e. Alert and status | Applied in S05: S01's alert for typed text stays. |
| f. `CodeField.tsx`, a refused code of the camera | Applied so that it holds with or without the file; S03 and S06 protect it. The sentence for a refused code is taken from the frame's codes before `confirm.ts`. |
| g. Enter, not Tab | Applied in S08. |
| h. Words that are classes | Applied in S03, with the pointer in S05 and S09. All 18 were tried and are red; `capitalize` is a nineteenth. |

**Repairs of S01's closed code (a, b, c) belong to S05**, which works in the field and its sentences anyway; S09 stays with the
camera and the loop. S08's 12.TIP-4 now names what only a real phone can show.

## Round four, 25 December 2026

A reading of S02 as committed (de0ea5de1), with experiments. Its review was still repairing, so S09 and S10 look at the code first.

| Point | What was done |
| --- | --- |
| Names and files of S02 | Corrected in S03, S05, S07, S09 (`CodeField.tsx`, `FoundSentence`, `CameraState`, `CameraTime`, `createConfirm`). |
| S03, S05 | Applied as asked, the exact row of `close()` included. |
| S09 too large | Split: **S09** camera, loop and when a code counts (25 cases), **S10** the component (11 cases), in this order, both before S07; S07, S06 and S08 depend on both. This replaces "29 cases, one step" of round three. Both gates look for their numbers (tried: every row there passes; one missing, a wrong word, 4 for 44 or no report fails). |
| Row 38, one memory per code | Applied in S09 with one addition. A plain memory per code would confirm `A · B · A`, which a kept test forbids and which would make a false bar code easier. So: the frame before had it too, or a third reading within 1.5 s. Tried on a copy of `confirm.ts`: only the case of line 69 is red; in 200,000 random scenes a false code never counted with less than two equal readings within 1.5 s, nor earlier than S02's rule counts it when it is alone in view. Compared with S02's rule for the *same* frames it can count earlier (third reading, or second place in a frame): without that no second bar code could ever be confirmed. |
| Row 40, no new picture | **Changed:** `currentTime` does not show it. Tried in Chromium: a canvas stream that is not drawn gives 0 new pictures in 1.5 s while `currentTime` runs on. Now `requestVideoFrameCallback`; S07's pretended camera draws ten times a second. |
| Row 41, added | A reader slower than 1.5 s a frame never confirms a bar code. S03's worker stops after about 400 ms; the 1.5 s stay. |
| Rows 42, 43, 44, added in S10 | A code typed while the dialog fades; the focus after a typed code (built in S05, tried in a browser in S07); `!open`. |
| Length of `pnpm verify` | S02's run took 2,962 s; the briefs said 12 to 20 minutes, now 20 to 50. |

## Round five, 25 December 2026: TIP1's runner (61163375c)

| Point | What was done |
| --- | --- |
| Contract | S06 has the three figures word for word; everything without a target stands in `detail`. The stylesheet's difference is there too, no longer added to the bytes; what keeps it at 0 is `code-reader-bytes.test.ts`, which S06's gate runs. |
| Helpers | `kip10-read.ts` would have lain directly in `tools/kpi/industry/`, where the runner refuses every other name: now `kip10/read.ts`. |
| Exit codes without `--gate` | Read in the runner and tried with a stand-in: a plain miss is 0, a throw or an ended process 1, but **`notMeasured` is 0 as well**, and so is a missing number. So `KIP10.mjs` must throw instead, and S06's gate reads the sentence of the run: `target met`, or missed by `pictures read` alone. |
| Stored reading | `TIP10-KIP10`, also as the id in `plan.kpis`. S06's gate compares it with its own `--no-write` run: targets as in the brief, row of TIP10S06, same number and verdict. |
| S08 | `--gate --no-write` in the gate, `--gate` by the builder; the exit code counts. |
| `protect` | The runner's four paths in S03, S04, S06 and S08; S05, S09, S10 and S07 protect all of `tools`. |

## Answers to the validator (0 errors)

- **S01, S03, S05, S06 and S09 over 140 lines.** S01 holds the 27 texts and the frozen types, word for word; S03 the measurements, the
  meaning of the picture fields and the table of cases, because the scratchpad with the readings does not outlive the
  container; S05 the table of states and the three repairs of the field; S09 the 25 cases, what the reading of S02 found for each, and
  the rule when a code counts (the component's 11 cases are split off into S10); S06
  the runner's contract and how its gate tells an honest miss from a fault. Each is one
  piece of work in one folder; a split would put a step between the types and their first use.
- **`protect` names paths that do not exist now** (S02, S03, S05, S09, S10, S06, S07, S08). An earlier step creates each of them
  (S01: `types.ts`, `formats.ts`, `text.ts`, `CodeReader.tsx`, `index.ts`; S02: the camera, the dialog and `CodeField.tsx`; S03: `package`,
  `picture.ts`, `support`); the runner's four paths under `tools/kpi` come over from TIP1 before S03 (until then S03, S04, S06 and S08 name them
  too).
- **No step of kind "harden"** no longer comes: TIP10S09 and TIP10S10 are two.
- **No "integrate" step in M2** came up with the fourth step there: S05 joins the ways of reading, so its kind is now `integrate`.

## Open for the coordinator

- Bring in TIP1's runner (`tools/kpi/industry.mjs`, its two tests and `industry-fixtures/`) before S03.
- S06 reports an honest miss of the 95 %; the repair step before S08 is yours to decide.

## Round 6, 25 December 2026, after S04

Two independent readings, one of the briefs against the finished code and one of the repairs S03's review made. Changed: S09 (a still
code was counted 4 to 5 times by the real reader on a slow device: `package/turns.ts`), S06 (three wrong texts to repair before the first
reading; the still pictures go the worker's way; what counts as wrong beside a right code), S05 (a camera that is off always has a
way back; the language command), S07 (a hidden page is told from a found code), S08 (what callers must know). Order and checks are
unchanged.

## Round 7, 25 December 2026, after S05

From a trial of S05 in Chromium and its review: S07 scans on without waiting for the dialog and measures a long button name at 360
pixels; S10 knows that the dialog no longer fades. Order and checks are unchanged.

## Round 8, 25 December 2026, after S09 and the merge of `main` (44bf6a0d1)

S06 reads the stylesheet through `packages/ui/tailwind.ts`, where `main` moved the builder; S10 knows S09's counting rule; S08 knows that
TAS3 is in the tree. Order and checks are unchanged.
