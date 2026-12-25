# TEVL2S09 review: documents of the track

Verify: exit 0 in 3609 s

The step holds. Three wrong or unclear statements repaired in two documents; no code, test, check or frozen file changed.

## Problems found and repaired

1. **Low, `docs/HOWTO.md`, "Baseline":** it said a run fails when it is worse beyond the tolerance or "when a scenario that passed before fails". In a live run any failing scenario fails the run, with or without a baseline (`decideVerdict` of `packages/ai-evals/src/run/verdict.ts`), so removing the file does not let a run with a failing scenario be saved. Corrected.
   The same statement stands in the `docs/DECISIONS.md` line "recording TEVL2S05". That line is older than merge `77e5fefe0`, and the gate allows no removed line since it, so a correcting line was added at the end.
2. **Low, `docs/HOWTO.md`, "The live run":** "Without both" could be read as "only when both are missing". The command skips when either variable is missing (`liveSkipLine`). Reworded.
3. **Low, `docs/DECISIONS.md`, the line on TINB4S08h:** it said the old cases of both test files failed on weekdays from 15:00 to 00:00 UTC. Only the two of `calendars-flow.test.ts` did; `notice-cap.test.ts` had the same mistake but passed either way (`TINB4S08h.md` on TINB4's branch). Corrected, and it now names where the review is.

These are documents, so no test was added.

## The two merged test files

- `git diff 272c62c98 e6105099a` on both files is empty.
- They weaken nothing. Every assertion is unchanged; two cases became four, at two set instants, and "closed" is now really closed. The file's `afterEach` resets the clock.
- `TINB4S08h.review.md` on `origin/claude/final-build-tinb4` records that all four cases go red when an after-hours turn gets a booking tool. I read that; I did not repeat it.

## Checked against the code

- **HOWTO:** options, defaults, refusals, exit codes, file names, scenario counts, the tolerances, one tenant per run with 10,000 requests, and the tables `WORDS`, `NOT_TAKEN` and `DOMAIN_CHECKS`; read in `args.ts`, `cli.ts`, `run.ts`, `scenarios.ts`, `seed.ts`, `stand-in.ts`, `checks.ts`, `fixtures/`, `tools/ai-eval/inbox.mjs` and `packages/ai-evals`.
- **ARCHITECTURE:** the bot port and what it leaves out, the turn store, `withInboxEval`, the guarantees, `everyCheckCounts`; read in `bot.ts`, `turn-store.ts`, `cli.ts`.
- **HUMAN_TODO:** id and command on one line; the variables are those of item 5.5; the known weakness is as in `TEVL2S07b.md`, point 4.
- **BUILD_REPORT:** the readings equal `TEVL2S08.md` and its review; `kpi:k1` (timed out at 240 s) and `verify` (stopped at 1,000 s) are `fail` in `docs/acceptance/suites.json`; the merge reviews it names exist. That the step reviews ran on Opus is from `autobuild/plan.json`; the review files do not name their model.
- **THIRD_PARTY:** nine files name the source in their header and each has its row; no row claims a port that did not happen.

## Commands

- Full `pnpm verify`, once, nothing beside it, log `.tmp/tevl2-verify-TEVL2S09-review.log`: `exit 0 in 3609 s`; 2667 test files passed, 34 skipped; 115302 tests passed, 0 failed, 63 skipped. The 1,000 s mark is missed, as in the runs before.
- After it: the gate's greps, `owner-docs.mjs` and `pnpm check:licences` pass; `git diff --numstat 77e5fefe0` shows no removed line in the step's documents; `git status --porcelain -- docs/ai-eval` prints nothing.
- `pnpm ai:eval:inbox --live --write-baseline` without a key: the skipped line, exit 0. The stand-in commands were not run again by hand; the verify plays the same scenarios.

Not verified: a live run against a real model (no key; `docs/HUMAN_TODO.md` TEVL2-1).
