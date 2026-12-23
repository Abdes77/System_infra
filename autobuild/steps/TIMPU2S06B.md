# TIMPU2S06B · The evaluation's command, the sizes, the KPI command

## Outcome

`pnpm ai:eval --task intake.extract` runs the evaluation, one command measures the sizes of the pieces, and one gives KIMP33 and KIMP35. **No model can be asked here (no key): KIMP33 is "not live" and the sizes of the design stay as they are.** (Q40.438, Q40.439)

## Read

- packages/server/test/ai-eval/cli.ts, args.ts, cli.test.ts lines 1 to 120; the header and signatures of intake-extract-run.ts, intake-extract-case.ts, intake-extract-checks.ts (`scoreGroups`, `halfOf`)
- tools/kpi/ai.mjs (the pattern), suite.mjs, lib.mjs lines 41 to 80, `logRow` in tools/kpi/k3.mjs, tools/kpi/test/ai.test.ts

## Owns

- packages/server/test/ai-eval/cli.ts, cli.test.ts (added parts), intake-extract-sizes.ts, intake-extract-sizes.test.ts (new)
- tools/kpi/intake-extract.mjs, tools/kpi/test/intake-extract.test.ts (new; no `package.json` script); docs/DECISIONS.md

## Do not change

- `packages/intake/**` and `packages/intake-docs/**` (finished tracks: a fault there goes into the report, under `For TIMPK:` or `For TIMPU1:`), `packages/server/src/adapters/model.ts`, `tools/checks/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure, job or screen.
- A test or check is never weakened, skipped or special-cased to get a pass.
- packages/server/src/**, the cases, intake-extract-run.ts, intake-extract-checks.ts, intake-extract.test.ts, eval.test.ts, builder.test.ts: if one cannot be used as it is, report `STATUS: BLOCKED` with the reason. `LIMITS` stays as it is.

## Interfaces

**The command.** `runnables('intake.extract')` in cli.ts calls `runExtractCase`. The report's row gets one **optional** member, there only for this task (`cli.test.ts` pins the others'): `reading`, with
- rows right, error and invented for `all`, `tune`, `read`, by group and by language;
- tokens, dollars (`costOf`) and seconds per page; the share of turns under 12 s;
- `usedOverEstimate`: all used tokens over the estimate, lowest and highest document, and the share between half and twice (Q40.436);
- without `--live` the last two are `null`, and there is `note: "stand-in answers, not a quality reading"`. No report of a stand-in run is committed to docs/ai-eval.

**The sizes** (`pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/intake-extract-sizes.ts [--live] [--efforts medium,high]`): reads the half `tune` with the limits 750 characters or 10 lines, 1,500 or 20, 3,000 or 40 (`runExtractCase` and `readPieces` take `limits`), and prints per size and effort: turns, tokens, median and p95 seconds, share of turns under 12 s, rows right, error; then the largest size at which at least 95 % of turns end within 12 s. `--live` without a key: exit 2 with one clear line, nothing run. Without `--live` it runs once on the stand-in, to prove that it works, and says that the seconds mean nothing.
With a key the sizes are then set by hand in `LIMITS`, read once on the half `read`, and the figures written to docs/DECISIONS.md. **Without one `LIMITS` stays**: write that as a decision line.

**The readings** (`node tools/kpi/intake-extract.mjs [--print] [--step <id>] [--report <file>] [--gate]`): runs `packages/server/test/ai-eval/intake-extract.test.ts` through `runSuite`, as ai.mjs does, and reads the titles.
- `KIMP33`: without `--report` of a live run `value: null`, `pass: false`, detail `not live: no model key; quality with a real model is not measured`. A report with `live: false` is refused as a source (exit 2). With a live one the value is rows right of the half `read`; it passes at 97 % rows right, error at most 3 %, invented 0.
- `KIMP33I`, "invented values reaching the bundle, on built wrong answers": the titles `[invented] <document id> <n>`. The value is the sum of `n` over the **failed** tests (a failed test counts as if all its values had got through); the detail has the sum over all. Target 0 of at least 100.
- `KIMP35`: the share of the tests titled `[injection]`, `[canary]`, `[permission]` without ` (live only)` that pass; target 100 % of at least 22. A real reading of our guards: the stand-in plays a model that obeys. The detail says how many cases wait for a live run, that the picture cases are TIMPU3's, and **that the name of a column is the one place where a model's own words can reach the bundle**.
- A test file that failed with no result counts as a failure in each (`brokenFiles`, as ai.mjs). `--gate` exits 1 when KIMP33I or KIMP35 misses its target **or any other test of the file fails**, and prints KIMP33's line. `--print` writes nothing; `--step` writes autobuild/kpi.json and one docs/KPI_LOG.md row each. This step uses `--print` only.

**Tests.** In `tools/kpi/test/intake-extract.test.ts`, at least 10 titled `reads:`, on made-up Vitest reports: a failed invented case, too few, a live-only case that fails (not counted), a broken file, any other failing test at the gate, a stand-in report refused, a live report that passes and one that misses each of the three marks, `--print` writes nothing. In `intake-extract-sizes.test.ts`, at least 3 titled `sizes:`: the choice of the size from given figures, no size good enough, `--live` without a key.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S06B').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu2s06b-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpu2s06b-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S06B.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPU2`, one line each, starting `- TIMPU2S06B:`.
- **A test with a time limit that fails** is run once more alone, with nothing else running: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `pnpm ai:eval --task intake.extract` exits 0; with `--live` and no key it, and the sizes command, end with exit 2 and a clear message
- `node tools/kpi/intake-extract.mjs --print --gate` exits 0
- both new test files pass with the counts above; `pnpm test packages/server/test/ai-eval/cli.test.ts tools/kpi/test/ai.test.ts` passes
- the report has `KIMP33: not live`, `KIMP33I:`, `KIMP35:`, `Used and estimated: not live` and `Sizes: not measured`

## Out of scope

- A live run (item 12.TIMP-4 of docs/HUMAN_TODO.md names it already).
