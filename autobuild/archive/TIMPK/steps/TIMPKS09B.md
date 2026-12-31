# TIMPKS09B · 2,000 generated tables and the readings command

## Outcome

Generated tables prove that detection, proposal and applying never throw and always give declared shapes (second
half of KIMP9), and one command prints or writes the track's three readings, a missed one as missed. (Q40.10)

## Read

- autobuild/SPEC.md: Q40.10, "KPIs of this track"; packages/intake/test/generate.ts, test/generated-rows.test.ts
  (the pattern to follow), test/score.ts (types and `LIMITS`), test/score-tables.ts, test/map-with-plan.ts
- autobuild/reports/TIMPKS09D.md: only the lines `O1 outcome:`, `KIMP2b:`, `KIMP2b fresh:` and the last `O1READINGS`
- tools/kpi/kdep1.mjs (the shape of a small writer) and tools/kpi/test/kdep1.test.ts
- the two helpers, as signatures: `writeReading(id, { value, target, pass, detail }, root?)` of tools/kpi/lib.mjs merges one entry
  into `<root>/autobuild/kpi.json`; `logRow(root, row)` of tools/kpi/k3.mjs appends one line to `<root>/docs/KPI_LOG.md`, a row
  being `| <YYYY-MM-DD> | <step> | <KPI> | <reading> | <target met or missed; detail> |`

## Owns

- packages/intake/test/generate-tables.ts, test/generated-tables.test.ts; tools/kpi/intake.ts, tools/kpi/test/intake.test.ts (new);
  docs/DECISIONS.md (added lines)
- packages/intake/src/** only to repair an exception or a wrong shape the generated tables show: the smallest repair, with a
  case `repair: …` in `generated-tables.test.ts`, named in the report under `Repaired:`

## Do not change

- The fixtures, the scorers, every earlier test, test/generate.ts, the dictionaries, the rules of the package and the limits of O1.
- Never print a header, an id or a miss of a held-out or fresh table; do not open their files.
- autobuild/kpi.json and docs/KPI_LOG.md: TIMPKS11 writes the readings.

## Interfaces

- `test/generate-tables.ts`: `runGeneratedTables(count, seed): { tables: number; objects: number; fields: number; values: number;
  exceptions: string[]; badShapes: string[] }`, seeded, no clock. Each table has 1 to 12 columns and 0 to 60 rows, 1 to 4
  tables a proposal. Half of the tables take their headers from the labels of one target of the fixtures (targets.ts) and cells of the
  fitting kind, so that proposals have objects, references and values; the other half take headers and cells from
  the pools of test/generate.ts, `__proto__`, `constructor`, empty-looking, very long and repeated-by-normalizing names among
  them. Random hints, valid and broken, `allowNewFields` on and off. Each goes through `detectColumns`, `proposePlan` (must
  pass `planSchema` and have no error in `planIssues`; a breach counts as a bad shape) and `applyPlan` on its first 10 rows
  (`isAppliedRow`). `objects`, `fields` and `values` count what was proposed and read.
- `generated-tables.test.ts`: 2,000 tables in 20 tests of 100, titles `tables: seed <n> …`, each asserting no exception, no bad shape,
  `objects × 4 >= tables` and `values > 0`; `same seed: …` (equal answers twice). Prints `KIMP9 tables …`.
- `tools/kpi/intake.ts` (`pnpm exec tsx tools/kpi/intake.ts`; no `package.json` script) computes all readings from the same functions
  as the tests: `scoreKinds(detectColumns)`, `scoreMapping(mapWithPlan)`, `scoreTables(FRESH, mapWithPlan)` (the fresh tables), `runGeneratedRows` and `runGeneratedTables` with the tests' numbers
  and seeds.
  - `--print` writes nothing and prints a readable line per KPI with the figures of all and of held-out tables, and for KIMP2b a line of its
    own `KIMP2b fresh tables: …`; then a line `MISSED <KPI> <set> <figure>: <reading>, limit <limit>` for every figure outside `LIMITS`. The last line
    is `READINGS ` and one JSON object on one line: `{"KIMP2a":n,"KIMP2aHeldOut":n,"KIMP2b":{"right":n,"wrong":n,"type":n},
    "KIMP2bHeldOut":{…},"KIMP2bFresh":{…},"KIMP9":n}` (KIMP9: exceptions and bad shapes together).
  - `--step <id>` writes `KIMP2a` (percent), `KIMP2b` (`{ right, wrong, type }` of all tables) and `KIMP9` (a count) with target, `pass` and
    `detail`, and one `docs/KPI_LOG.md` row each. **`pass` of KIMP2b is true only when all three figures of all three sets (all, held-out, fresh) are
    within `LIMITS`**, else false. Its `detail`: the held-out and the fresh figures, each named, what is missed, and `limits of O1 chosen with the held-out figures in view`.
  - `--gate` exits 1 for: KIMP2a under its limit (all, held-out), wrong fields over `LIMITS.wrong` on **any** set, the fresh one included, right fields under
    `LIMITS.right` on all or held-out tables, KIMP9 over 0. **A right type under its limit on any set, or right fields under theirs on the fresh
    set, is printed as `MISSED` and recorded as `pass: false`, but does not fail the gate** (the chain session's decision: the track closes with the true figure).
    kpi-mapping.test.ts asserts the type figures where TIMPKS09D's outcome has them met.
  - An unknown flag, or `--step` without a value, exits 2 and writes nothing.
- `tools/kpi/test/intake.test.ts` runs the writing against a temporary root with made-up scores: `print: …` (no file written), `write: …`
  (three entries, three rows, other entries kept; a missed type and a missed fresh figure each give `pass: false`), `gate: …` (each figure that fails it,
  once a set; each one that does not: exit 0 with a `MISSED` line), `flags: …`.

**Decisions to write:** the command's `pass` needs the held-out and the fresh figures too; which misses the gate reports without failing, and why.

**Reviewer.** Read the generator (do its tables mean something: references, money, dates, hostile texts that reach `applyPlan`?), the
command, and any repair of `src`. If your change moves a figure, put the new `READINGS` line in the builder's report too.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS09B').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS09B.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS09B:`. A choice you make that no brief settles gets such a line too.
- Reviewer: after a change outside `docs/` run this step's checks and the full verify again (this step touches files
  every package uses), and write `Verify: exit 0` in your report.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `generated-tables.test.ts` passes: 20 tests `tables: …`, 2,000 tables, 0 exceptions, 0 bad shapes
- `tools/kpi/test/intake.test.ts` passes with the four groups of titles
- `pnpm exec tsx tools/kpi/intake.ts --print --gate` exits 0 and its `READINGS` line stands in the report, copied exactly
- the report has `KIMP2a:`, `KIMP2b:`, `KIMP2b fresh:` (with `missed on the fresh set` where it is), `KIMP9:` and `Repaired:` (or "none")

## Out of scope

- Raising a figure, changing a rule or a dictionary; writing the readings (TIMPKS11).
