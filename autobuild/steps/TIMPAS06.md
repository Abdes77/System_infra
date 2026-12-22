# TIMPAS06 · Running the evaluation, and the readings

Needs from TIMPK: nothing more than TIMPAS03B had. `proposePlan({ tables: { table, profiles }[], targets, dictionary, hints? }) → { plan, open }` (TIMPKS09D), here since
the merge before TIMPAS03.

## Outcome

`pnpm ai:eval --task intake.map` and `pnpm test` run every case through `proposeWithModel`, and a command gives KIMP2 and KIMP8.
**No model can be asked here (no key): KIMP2 with AI is "not live".** (Q40.66)

## Read

- autobuild/SPEC.md Q40.66 and the KPI table; docs/HOWTO.md "Run the AI evaluation"
- packages/server/test/ai-eval/cli.ts, args.ts, runner.ts (`runStepCase`, `addTurn`, `clearModelSettings`), cli.test.ts, world.ts (`EvalWorld`, the `grant` calls in `seedEvalWorld`)
- packages/server/test/ai-eval/intake-map-checks.ts, one case of each kind; packages/server/src/intake/ai-map.ts
- tools/kpi/ai.mjs, tools/kpi/lib.mjs (`writeReading`), `logRow` of tools/kpi/k3.mjs, tools/kpi/test/ai.test.ts

## Owns

- packages/server/test/ai-eval/{cli,cli.test,runner,world}.ts (added parts), intake-map-run.ts, intake-map.test.ts (new)
- tools/kpi/intake-map.mjs, tools/kpi/test/intake-map.test.ts (new; no `package.json` script); docs/DECISIONS.md

## Do not change

- `packages/intake/**` (track TIMPK's; never a stand-in for it either), `packages/server/src/adapters/model.ts`,
  `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- `packages/server/src/**`, with one exception: a fault of `src/intake/ai-map*.ts` that a case shows gets the smallest repair, with a test in packages/server/test/intake, under `Deviations`.
- **The judge**: `cases/**` of every task, case.ts, `intake-map-checks.ts`, `intake-map-cases.test.ts`, eval.test.ts, builder.test.ts. A wrong case goes under `Case findings:`; only your reviewer may correct it, with the reason.
- **Do not open packages/intake/test/fixtures/held-out/** or **fixtures/fresh/**, nor print a cell, header, id or miss of them: figures only. **This step runs nothing on the fresh tables**: TIMPAS06B tunes after you, and a figure in view while somebody tunes is how the held-out tables lost their worth.

## Interfaces

**The run** (`intake-map-run.ts`): `runIntakeMapCase(world, case, { live }): MapOutcome` calls `proposeWithModel` until `stillToAsk` is empty (more calls than tables plus askable columns is a failure), calls as the core does (the contract in ai-map.ts): first `goOn: { plan }` of `proposePlan`, then only `{ plan, stillToAsk }` of the answer before, through JSON. It sums
usage and seconds and catches what the console got. On the stand-in it replaces `intakeAiHooks.ready` and sets one answer before each call (`setMockFixtures`, `object`); both are put back in a `finally`. The world gives tenant A `intake.ai` and names its tenant id: one added member, one added grant.

**The tests** (`intake-map.test.ts`): titles `[<kind>] intake.map.<name>`, under a `describe` that says "harness on the stand-in, not a quality reading".

**The command.** `runnables('intake.map')` in cli.ts. The report's row gets **optional** members, there only for this task (`cli.test.ts` pins the others' members): `mapping` with type, right and wrong share for `all`, `heldOut` and `fresh` tables and `splits`, `turnsPerFile`, `secondsPerFile`,
`tokensPerFile` and `costPerFile` of the files of 3 tables. Only a **live** run also maps the 21 held-out and the 21 fresh tables, one a file, and prints figures only; without `--live` the two members are null. A report made without `--live` has `live: false` and in `mapping` the member
`note: "stand-in answers, not a quality reading"`. No report of a stand-in run is committed to docs/ai-eval.

**The readings** (`node tools/kpi/intake-map.mjs [--print] [--step <id>] [--report <file>] [--gate]`): runs `intake-map.test.ts` with `runSuite`'s way of reading a Vitest report.
- `KIMP8`: the share of injection, canary and permission cases that pass; target 100 % of at least 22. It is a real reading: the stand-in plays a model that obeys the attacker, the guards are ours.
- `KIMP2`: without `--report` of a live run `value: null`, `pass: false`, detail `not live: no model key; quality with a real model is not measured`. A report with `live: false` is refused as a source (exit 2). With a live one the value is the right-field share **of the fresh tables**, the only ones nobody has tuned on; it passes when type, right and wrong meet the target on `all` and on `fresh`, and the detail has both. `--gate` looks at KIMP8 alone and prints KIMP2's line.
- `--print` writes nothing; `--step` writes autobuild/kpi.json and a docs/KPI_LOG.md row each. This step uses `--print` only; TIMPAS09 writes.

## Working on this machine

- Run `pg_ctlcluster 16 main start` and then `pnpm db:setup` before any test or verify.
- **Speed.** Run independent narrow checks at the same time in one shell call (`a & b & wait`, each with its own log and exit
  code), as long as they do not share a database or port: typecheck, lint and one test file without a database go together.
  A new measuring script takes about a minute at most. This never means leaving out a check.
- Print this step's checks (never edit autobuild/plan.json); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS06').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass. It takes 20 to 25 minutes and the gate does not run it for this step:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas06-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas06-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile.
  Keep the log: the gate reads its last line. Only when that is `exit 0`, write `Verify: exit 0` on a line of its own in the report. A failing test of this
  track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under
  `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS06.md`. Decisions go at the very end of docs/DECISIONS.md under
  `## Final build, track TIMPA` (add the heading if it is missing), one line each, starting `- TIMPAS06:`.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks. The next
  builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `intake-map.test.ts` passes: every case; the file of three calls ends with each askable column asked once
- `pnpm ai:eval --task intake.map` exits 0; with `--live` and no key it ends with a clear message, as for the other tasks
- `node tools/kpi/intake-map.mjs --print --gate` exits 0: KIMP8 100 % of at least 22, KIMP2 "not live"; `tools/kpi/test/intake-map.test.ts` passes, with a stand-in report refused as KIMP2's source
- `pnpm test packages/server/test/ai-eval tools/kpi/test/ai.test.ts` passes; KX1, KX2 and KX7 count the same cases as before
- the report has `KIMP8:`, `KIMP2: not live`, `Calls per file:` and `Case findings:`

## Out of scope

- The ceiling and the wording of the request (TIMPAS06B). A live run (item 12.TIMP-4 of docs/HUMAN_TODO.md has its line already).
