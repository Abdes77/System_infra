# Review of the plan of track TIP10 (the code reader)

Round one, 24 December 2026. The coordinator settled what the critics found; the planner checked each finding against
the code, changed `plan.json` and the briefs, and wrote this. "Applied" means as asked, unless a difference is named.

## Decided elsewhere

| # | Finding | What was done |
| --- | --- | --- |
| A | TIP1 builds the runner | Applied. S06 writes `tools/kpi/industry/KIP10.mjs` and tests it directly; S06 stands after S07 in the order; S08 stops if the runner is missing. S06 and S08 say that only the last lines of `KIP10.mjs` are fitted if the contract differs. On 24 December the runner was on no `tip` branch of origin. |
| B | `@zxing/library` 0.23.0 is decided | Applied in S01 (confirms four things; if one fails: `Package chosen: none`, S03 does not start) and S03 (sizes, angles, second look, maintenance mode). |

## Interfaces

| # | Finding | What was done |
| --- | --- | --- |
| 1 | `detect(frame, options)`, fixed number of tries | Applied: `DetectOptions` in `types.ts`; `decodePixels` knows no clock, the worker passes `stop`. |
| 2 | A way that rejects is passed over | Applied. Added: `detect` closes the frame only when it answers, so the next way gets the same frame. |
| 3 | List of supported formats | Applied. The file `formats.ts` is created in S01 with all seven, because S02 needs the default before S03 exists; S03 owns it and takes formats out. |
| 4 | One rule of confirmation | Applied: `confirm.ts` in S02, used for every way. Added in S03: after a bar code the worker looks at the next frame at the same angle turned by 4 degrees. Otherwise a phone lying still would give the same frame and the same false EAN-8 twice, and with six angles the second reading could come later than 1.5 s. |

## KIP10

| # | Finding | What was done |
| --- | --- | --- |
| 5 | The pictures as plain data before S03 | Applied, written now: `packages/ui/test/code-reader/pictures60.json` (60 + 40, seeds 4800 to 4899), protected in every step. S03 fixes what each field means. The planner drew the 60 to see that they fit and can be seen; the reader was **not** run on them. `support/**` is protected from S05 on, so the drawing cannot be made easier either. |
| 6 | "0 bytes" must be able to fail | Applied, tried with a stand-in: two builds of 2 s, difference 0 in a lazy chunk, 123 bytes when the import stands in a file of the start. Two differences: the reading is in bytes **before gzip** (gzip sizes of equal builds differ by a few bytes through the hashes in file names), and the stylesheet is measured apart, because both builds scan the reader's folder and the difference would always be 0. |
| 7 | Bytes of the texts as a field | Applied. It stands inside `value`, because `writeReading` in `tools/kpi/lib.mjs` keeps no other field. S01 now says "no byte of JavaScript or CSS". |
| 8 | S06 gates on having measured | Applied: exit 1 for no reading, a wrong read or a byte; a miss of the 95 % alone is exit 0 and said plainly; `--gate` in S08. |
| 9 | Deep imports in plain node | Applied: `KIP10.mjs` starts `kip10-read.ts` with `--import tsx`. Tried: they load under tsx and under Vitest without any setting. |
| 10 | Small sets in `pnpm test` | Applied: S03 8 pictures without a code, at most 5 s; S06 none of the 60, at most 2 s. |

## Gates

| # | Finding | What was done |
| --- | --- | --- |
| 11 | S04's loop always failed | Right; replaced by the three searches. Every search and `node -e` check of the plan was run in bash in a scratch folder, once passing and once for each thing it looks for missing: all 18 pass, all 33 failing cases fail. Of the checks that call tools of the repository, those that can run today were run (`deploy-config`, `e2e-gate`, `frozen`, `findings`, `--floor`, which fails now as it should, `kpi-log`, `lint`, `check`, `bundle:report`). |
| 12 | S07's 15 s from the JSON report | Applied and tried with a present browser file: the number runs from the start of the first test, `beforeAll` included, to the end of the last. `afterAll` is not in it; the brief says to name it over half a second. Component and bytes tests added. |
| 13 | S08 without double runs | Applied. The gate alone runs the browser suite (`accept:run --strict`, then `--floor --raise`, `--floor`). The builder runs KIP10 once although the gate does too: it is the first meeting with the runner and takes minutes. As in S01 to S07 the gate asks for the line `Verify: exit 0` and does not run `pnpm verify` a second time (`skip_verify`, as in the archived tracks). `pnpm verify` does not contain `kpi:k1` or `kpi:k2`; only the wording for its own time limit stays. |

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
| 22 | Shorter briefs | Applied: S01 206 to 185 lines, S02 143 to 134; the licence paragraph is gone from S04, S05, S07, S08 and shorter elsewhere. S03 stays at 149: the fixed meaning of the pictures (finding 5) came in. |

## Not applied

Nothing was refused. The differences are in 6, 13 and 14.

## Answers to the validator (0 errors)

- **S01 and S03 over 140 lines.** S01 holds the 27 texts and the frozen types, word for word; S03 the measurements and
  the meaning of the picture fields, because the scratchpad with the readings does not outlive the container. Each is one
  piece of work in one folder; a split would put a step between the types and their first use.
- **`protect` names paths that do not exist now** (S02, S03, S05, S06, S07, S08). An earlier step creates each of them
  (S01: `types.ts`, `formats.ts`, `text.ts`, `CodeReader.tsx`, `index.ts`; S02: the camera and the dialog; S03: `package`,
  `picture.ts`, `support`); `tools/kpi/industry.mjs` comes from TIP1.
- **No step of kind "harden".** The track has no server, no data and no screen of its own. Its security work is S04 (header,
  check, threat model), the camera's table in S02 and the browser test with controls in S07, each reviewed by Opus high.

## Open for the coordinator

- Commit `packages/ui/test/code-reader/pictures60.json` together with the plan, before S01 is issued.
- Bring in TIP1's runner before S08.
- S06 reports an honest miss of the 95 %; the repair step before S08 is yours to decide.
