# TEVL2S01 review: own-key lookups, and the bot's input and output tokens

No MUST or SHOULD findings. One small clarification made, in comments only. No frozen contract file is changed by the step or by this review.

## Findings

1. **Minor, fixed: whether `input` includes the cache figures was not written down.** The model adapter's `ModelUsage` (`packages/server/src/adapters/model.ts`) counts cache reads and writes inside `input`. `BotReply.usage` and `Usage` did not say so, and a later step that prices the tokens could count them twice. The comments in `packages/ai-evals/src/ports.ts` and `packages/ai-evals/src/simulate/transcript.ts` now say it. No behaviour changed, so no test was added.
2. **Note, not changed: three repairs have no test that fails without them.** I put each changed file that got an own-key repair back to its old version, one at a time, and ran `own-keys.test.ts`. Ten of the 13 made cases fail. `grade/score.ts`, `report/markdown.ts` and `calibration/calibrate.ts` did not: the old code read `.score`, `.mean` or `.reason` of an inherited function, which is undefined, so its result was already right. Those three repairs are precautions, not fixes of a visible fault. The brief's item (each case fails without its repair) still holds, because every case fails with the old `src`, as the step's report says.
3. **Note, not changed: a criterion named `__proto__`** is still dropped by the judge's answer schema and by the baseline's per-criterion scores. `defineRubric` refuses that id, and the step recorded the limit in `docs/DECISIONS.md`. `constructor` is an id `defineRubric` allows; see "Checked".
4. **Note for TEVL2S05:** `askModel` also reports cache figures, so in a live run `usage.customer` and `usage.judge` carry `cacheRead` and `cacheWrite` too (0 when the cache was not used). This follows the brief ("only when some turn reported them"), and the run file accepts them.

FINDINGS: packages/server/test/isolation/schedule.test.ts, "TSCH attack 10", red in 1 of 2 full runs of this review, passes alone (12 of 12). Likely cause, read from the code and the times, not reproduced: the clock, not load. The test world books the first free slot (30-minute steps, no lead time). The booking was made at 22:29:54 UTC, so its slot was probably 22:30, and it was no longer "upcoming" when the test read it. It can fail whenever the world is made just before a half hour. The test is outside this track and was not changed.

## Checked

- Every indexed read by an id in `packages/ai-evals/src`, against the table in the step's report: the places called safe are safe. `matrix.ts`, `customer.ts`, `redact.ts` and `stand-in-judge.ts` have no such read.
- With a temporary test, since removed: a live-mode run with a rubric from `defineRubric` that has a criterion `constructor` plays, and its baseline saves and loads unchanged. A judge answer without that criterion is refused.
- `recordOf`: a wrong value is still refused with its full path. Only the wording differs when the whole record is missing or an array ("expected map").
- Part B: the sums, the cache fields left out when nobody reported them, the tokens-only row as before, and reading the run file back.
- The diffs of `conversation.test.ts` and `files.test.ts` only add lines. Nothing was copied, no dependency was added, and nothing changed outside the step's scope.

## Commands

- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each.
- `pnpm test packages/ai-evals`: 18 files, 216 tests passed, the 27 of `own-keys.test.ts` among them.
- Full `pnpm verify`, on the final code: run 1 exit 1 in 1489 s (only the schedule test above); run 2 exit 0 in 1461 s (57602 tests passed, 48 skipped).

Verify: exit 0 in 1461 s
