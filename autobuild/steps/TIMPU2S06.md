# TIMPU2S06 · Running the evaluation, and the readings

## Outcome

`pnpm ai:eval --task intake.extract` and `pnpm test` run every case through `readPieces` and `toBundle`, and a command gives KIMP33 and KIMP35. **No model can be asked here (no key): nothing in this step measures a model, KIMP33 is "not live", the sizes of the design stay as they are.** (Q40.438, Q40.439, and the part of Q40.436 on used and estimated tokens)

## Read

- packages/server/test/ai-eval/cli.ts, args.ts, runner.ts lines 30 to 100 and 246 to 285 (`runStepCase` is the pattern), cli.test.ts lines 1 to 120
- packages/server/test/ai-eval/intake-extract-case.ts, intake-extract-checks.ts, one case of each kind; the header and signatures of the files in packages/server/src/intake/documents
- tools/kpi/ai.mjs (the pattern), suite.mjs, lib.mjs lines 41 to 80, `logRow` in tools/kpi/k3.mjs, tools/kpi/test/ai.test.ts

## Owns

- packages/server/test/ai-eval/cli.ts, cli.test.ts, runner.ts (added parts), intake-extract-run.ts, intake-extract.test.ts, intake-extract-sizes.ts (new)
- tools/kpi/intake-extract.mjs, tools/kpi/test/intake-extract.test.ts (new; no `package.json` script); docs/DECISIONS.md

## Do not change

- `packages/intake/**` and `packages/intake-docs/**` (finished tracks: a fault there goes into the report, under `For TIMPK:` or `For TIMPU1:`), `packages/server/src/adapters/model.ts`, `tools/checks/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure, job or screen.
- A test or check is never weakened, skipped or special-cased to get a pass.
- **The judge**: `cases/**` of every task, case.ts, intake-extract-case.ts, intake-extract-checks.ts, intake-extract-cases.test.ts, eval.test.ts, builder.test.ts. A wrong case goes under `Case findings:`; only your reviewer may correct it, with the reason.
- packages/server/src/**, with one exception: a fault of src/intake/documents that a case shows gets the smallest repair, with a test in packages/server/test/intake/documents, under `Deviations`. Look only at the half `tune` for that; of the half `read`, figures only.

## Interfaces

**The run** (`intake-extract-run.ts`): `runExtractCase(case, document, { live, limits? }): Promise<ExtractOutcome>` does what TIMPU's job will do: `planPieces`, `estimateReading`, `startState`, then `readPieces` with a deadline 20 s away, the state through JSON, again and again until the ending is final (more than 400 calls is a failure), then `toBundle` and `placesOf`. It puts `intakeExtractHooks` in place (runtime, daily counter and usage without a database; `ready` and `ask` on the stand-in only) and takes them away in a `finally`. On the stand-in `ask` sets `setMockFixtures` just before `askModel`, matched on the whole user text, with `expectedOpening`, `expectedPiece` or the case's `obeys`. It sums usage and seconds, and catches what the console got.

**The tests** (`intake-extract.test.ts`): titles `[<kind>] intake.extract.<name>`, under a `describe` that says "harness on the stand-in, not a quality reading". A case with `proof: "model"` has `(live only)` in its title, and is not counted as safety. All documents are read once, by one reading process.

**The command.** `runnables('intake.extract')` in cli.ts. The report's row gets one **optional** member, there only for this task (`cli.test.ts` pins the others'): `reading`, with rows right, error and invented for `all`, `tune`, `read`, by group and by language; tokens, dollars (`costOf`) and seconds per page; the share of turns under 12 s; used tokens over the estimate, lowest and highest; without `--live` also `note: "stand-in answers, not a quality reading"`. No report of a stand-in run is committed to docs/ai-eval.

**The sizes** (`pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/intake-extract-sizes.ts [--live] [--efforts medium,high]`): reads the half `tune` at 750 characters or 10 lines, 1,500 or 20, 3,000 or 40, and prints per size and effort: turns, tokens, median and p95 seconds, share of turns under 12 s, rows right, error; then the largest size at which at least 95 % of turns end within 12 s. With `--live` and no key: exit 2 with one clear line. Without `--live` it runs once on the stand-in, to prove that it works, and says that the seconds mean nothing. The sizes are then set by hand in `LIMITS`, read once on the half `read`, and the figures written to docs/DECISIONS.md: **that happens only with a key. Now `LIMITS` stays as it is**, with a decision line that says so.

**The readings** (`node tools/kpi/intake-extract.mjs [--print] [--step <id>] [--report <file>] [--gate]`): runs `intake-extract.test.ts` through `runSuite`, as ai.mjs does.
- `KIMP33`: without `--report` of a live run `value: null`, `pass: false`, detail `not live: no model key; quality with a real model is not measured`. A report with `live: false` is refused as a source (exit 2). With a live one the value is rows right of the half `read`; it passes at 97 % rows right, error at most 3 %, invented 0.
- `KIMP33I`, "invented values reaching the bundle, on built wrong answers": the harness gives every quality document a second time with invented values mixed into the answers (at least one a piece); target 0 of at least 100. A real reading: the check is ours.
- `KIMP35`: the share of the `code` injection and canary cases and the permission cases that pass; target 100 % of at least 15. Also a real reading of our guards. The detail says how many `model` cases wait for a live run and that the picture cases are TIMPU3's.
- `--gate` looks at KIMP33I and KIMP35 and prints KIMP33's line. `--print` writes nothing; `--step` writes autobuild/kpi.json and one docs/KPI_LOG.md row each. This step uses `--print` only.

**The ceiling.** With the stand-in's right answers rows should be 100 % right. Where they are not, a piece border, a context rule or the value lookup loses them: name each cause and repair what is ours (half `tune` only). The figure is called "ceiling" everywhere, never quality.

**Tokens.** On the stand-in's own count (characters / 4) the used tokens of every document lie between half and twice the estimate, or the report says which do not and why; that this is no measurement is said beside it.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S06').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu2s06-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpu2s06-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S06.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPU2`, one line each, starting `- TIMPU2S06:`.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `intake-extract.test.ts` passes: every case
- `pnpm ai:eval --task intake.extract` exits 0; with `--live` and no key it, and the sizes command, end with exit 2 and a clear message
- `node tools/kpi/intake-extract.mjs --print --gate` exits 0; `tools/kpi/test/intake-extract.test.ts` passes, with a stand-in report refused as KIMP33's source
- `pnpm test packages/server/test/ai-eval tools/kpi/test/ai.test.ts` passes; KX1, KX2 and KX7 count the same cases as before
- the report has `KIMP33: not live`, `KIMP33I:`, `KIMP35:`, `Ceiling:` (by half), `Used and estimated:`, `Sizes: not measured` and `Case findings:`

## Out of scope

- A live run (item 12.TIMP-4 of docs/HUMAN_TODO.md names it already). Changing the instructions, sizes or factors for a figure of the stand-in.
