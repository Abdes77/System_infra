# Plan review, track TAS10

Round one, 23 December 2026: three critics (A architecture, B step design, C model and cost). Every claim was checked in the
code before it was applied. The spec's outline in `autobuild/SPEC.md` is corrected to match the plan.

## Notes for the orchestrator

1. **`max_attempts` is 2; `models` keeps the four tiers** (S08's review needs `fable`). The retry ladder would put a third
   attempt on Fable, and `COORDINATION.md` section 13 allows Fable for four kinds of review only. So a step that failed twice
   goes to rescue: replan it (a Sonnet step on opus/high, an Opus step corrected or cut smaller), never on Fable.
2. **A third review try is printed for `fable`.** For every step but TAS10S08 run it on opus/high.
3. **The Fable limit.** When the review of TAS10S08 is printed, read the week's Fable usage from the session's own rate-limit
   events. Under 70 %: run it as printed. At 70 % or more, or when the figure cannot be read: run it on opus/high with an agent
   that did not see the work, and write one line into `autobuild/FABLE_OWED.md` yourself (step, what Fable was to do, the
   commits). Agents may not write that file.
4. **TAS10S08's gate passes only with `Verdict: ships`** and ten answers in the review. "Does not ship" makes the gate fail and
   prints a fresh review try; when that fails too, it is a rescue, not a retry of the same words.
5. **TAS10S09 may repair nothing.** A `STATUS: BLOCKED` there means a real reading or suite failed: replan with a repair step on
   opus before it. Its gate takes up to two hours; each suite is a check of its own, so a flaky one repeats alone. The full
   `pnpm verify` runs there with 3,600 s and must exit 0.
6. **At the closing merge** use the list `For the closing merge:` of TAS10S09's report: TAS8 and TAS9 add keys to the same
   lists (keep both sides, order of `features.ts`), and TAS8's check needs the row `screens.check` = `read`.

## Warnings of `ab.mjs validate`

- *The last step should be kind accept*: the documents come last by the spec's outline and `autobuild/CHAIN.md`; S10 can touch documents only, and its gate runs `check` and the one test that reads `docs/ARCHITECTURE.md`.
- *M1 has 4 steps but no integrate step*: S02a, S02b and S03 write into one test file and each gate runs all of it; nothing separate has to be joined. TAS10S07 reads the whole.

## Architecture

| # | Applied | How, or why not |
| --- | --- | --- |
| A1 | yes | `leaksOf` counts a sent id of B in a 200 answer (checked), so `trimScreen` asks the store for named records always; S03, S05, S10, the spec |
| A2 | yes | the five lists checked against commit `802be0c5a`; S05 owns and reads them; K1's and the billing tests are in its gate |
| A3 | yes | order of the keys and "exclude the exact key" in S05; the conflict list in S09 |
| A4 | yes | S04 depends on S03 (also B2) |
| A5 | yes | the list's `totals` is tried; `checkScreen` uses `sortable`, `groupable`, `periods`, `totalable` of `FIELD_TYPES`, so a wrong total is `field_type` |
| A6 | yes | only the catalogue's own `v` is accepted; test with an entry raised to 2; S10 says what that means for stored screens |
| A7 | yes | only three calendar fields carry `x-field-types` (checked); the board's two are named by hand; a list entry inherits the `x-widget` (also B4) |
| A8 | yes | `AnswerScreen` also replaces `BlockRuntimeContext`: `importCsv` rejects, `timeline`, `print`, `reports`, `useAsk` left out; a probe block proves it |
| A9 | yes, design kept | cutting one source is as safe as cutting the calendar: each source has its own type, filter and query, and all of it goes; the DECISIONS line and the test are in S03 |
| A10 | yes | `resolvePreview` gives published record types in `config`, draft-only fields only in `drawn` (checked); S07 corrected and given a real preview case; the `unpublished` test is called defence in depth |

## Steps

| # | Applied | How, or why not |
| --- | --- | --- |
| B1 | yes, in C1's form | the gate itself runs `pnpm verify` as its own check (3,600 s, must exit 0); no proof file of an earlier run is needed. K1 and K2 as `--gate` commands |
| B2 | yes | as A4 |
| B3 | yes | S08 checks `Verdict: ships` and ten answers as soon as the review file exists; S09 greps `Verdict: ships` |
| B4 | yes | as A7 |
| B5 | yes | the comparison is in S02a, `packages/blocks/test/screen-settings.test.ts`; the file holds only cases both sides agree on |
| B6 | yes | `the judge notices`: four wrong cuts as permanent tests in S03; S07 has the lines `P1:` to `P8:` and `M1:` to `M6:`, each naming a test, checked by the gate |
| B7 | yes | `blockIssues` is named as not fitting; `settingsSchema(entry).safeParse` with mapped paths; `variable` filled before the check and out of `required` for the model |
| B8 | yes | valid marker forms, at least 20 accepted screens a marker place |
| B9 | yes | 25 tests of 200 screens and one that adds up; `under-load.mjs` on the slowest, 5 runs |
| B10 | yes | 50 ms judged only with `SCREENS_KPI=1`; the gate's run covers the hostile file too |
| B11 | yes, wider | a neutral message is not enough: Zod's issue keeps the name in `keys` (tried), so the schemas give only custom issues; test with a marker word in S01 and S05 |
| B12 | yes | any error of `JSON.stringify`; cyclic and `BigInt` cases |
| B13 | yes | TAS10S02a and TAS10S02b; dependencies, S09's lists and the spec corrected; S06 needs S01 and S02a only |
| B14 | yes | new file `show-only.test.tsx`; the existing tests of blocks, runtime and i18n are protected in S06 |
| B15 | yes | `packages/server/test/ai/` in the gates of S01 and S02b |

## Model, effort and cost

| # | Applied | How, or why not |
| --- | --- | --- |
| C1 | yes | as B1; the DECISIONS line is written by S09's builder; no suite limit raised, no test left out |
| C2 | yes | one check per suite, cheap ones first; a failed reading is BLOCKED, not another attempt |
| C3 | yes, by ruling | `max_attempts` 2, four tiers kept; notes 1 and 2 above |
| C4 | no, by ruling | S02b and S03 stay opus/high: they are the wall that decides what a person may see, and the approved outline names them so; said in `why`, and their builders write the DECISIONS line (gate check). S02a stays opus/high as well: it spans server, configuration and blocks |
| C5 | yes | S04 opus/high |
| C6 | yes | S05 opus/high |
| C7 | yes | S10's review opus/high |
| C8 | no, by ruling | S07 and S08 stay separate. S08 no longer repeats S07: no probes or walls again, and K1, K2 and the full verify only when code under `packages/` changed since TAS10S07's last commit |
| C9 | yes | one line for the reviewer in the briefs S01 to S08 |
| C10 | yes | note 3 above; taken out of what an agent is told to decide |
| C11 | yes | one vitest run with both reporters, all assertions on its output |
| C12 | in part, by ruling | the order S09, S10 stays; typecheck and lint dropped from S10's gate, which can touch documents only |
| C13 | yes | the line numbers checked and corrected; the catalogue is read through a command that prints the eight blocks |
