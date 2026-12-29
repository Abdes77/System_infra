# TIMPKS11 · Acceptance run and documents

## Outcome

The finished package is measured once more, the readings are written down, and the shared documents describe
what was built, from the code as it is. Nothing is repaired here: a failure is reported. Run and documents stay
one step, as the spec has them: the documents only repeat this run's readings. (All of Q40.1 to Q40.11)

## Read

- autobuild/SPEC.md: "KPIs of this track", Q40.11, "Decisions taken by default"
- packages/intake/src/index.ts and the head comment of each file of packages/intake/src
- of the reports only: `grep -hE '^(- )?(STATUS|KIMP|O1 outcome|Wrong types|Wrong fields|Fresh set|Foreign tables|Headers removed|Used|Repaired|Figures lowered|Rule finding|Rule changed|Test findings|Deviations|For the chain session)' -A3 autobuild/reports/TIMPKS*.md`
- docs/ARCHITECTURE.md: the package table and the code block of section 2 (lines 1 to 140) and `## 6h.` (the shape of a
  library section); docs/BUILD_REPORT.md from `## Final build, track T17P` (the shape); docs/HOWTO.md "Add a country pack"

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/DECISIONS.md (added lines and sections only)
- docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/suites.json (written by the commands below, never by hand)

## Do not change

- packages/**, apps/**, tools/**, every root file, and every line other tracks wrote. A measurement that misses its
  target is written as missed. Do not change docs/README.md, CLAUDE.md, docs/design/** or docs/plan/**.

## Interfaces

**The run, in this order** (every command and its result in the report):
1. This package's tests and the command's: `pnpm test packages/intake/ tools/kpi/test/intake.test.ts`.
2. `pnpm accept:run --only check:selftest --strict` (writes docs/acceptance/suites.json); `node tools/checks/frozen.mjs --reviewed`;
   `node tools/checks/e2e-gate.mjs --reviewed`.
3. `pnpm exec tsx tools/kpi/intake.ts --step TIMPKS11 --gate` (writes KIMP2a, KIMP2b and KIMP9; once: on a retry only if
   `docs/KPI_LOG.md` has no TIMPKS11 rows yet). It exits 0 also when a type share, or the right fields of the fresh tables, miss
   their limit: KIMP2b then stands as `pass: false` in `autobuild/kpi.json`. **That is a true result, not a failure of this step**: write it as
   missed, change nothing, close `STATUS: DONE`. Wrong fields over 2 % on any set do fail it.
4. K6: the reading at the start, `git show origin/main:autobuild/kpi.json` (shell 319.71 kB with the main merged before TIMPKS09E), then once
   `K6_STEP=TIMPKS11 pnpm kpi:k6 --gate` (about 5 minutes, in the background; without the variable the row in
   `docs/KPI_LOG.md` carries another step's name; on a retry only if it has no such row yet). The gate reads
   `autobuild/kpi.json` and does not measure again. Nothing imports the package, so the shell size must be the same.
   The browser suite `pnpm test:e2e` is not run in this step: no screen and no importer; the track session runs it at closing.
5. The documents below, then your report but for the line `Verify: exit 0`.
6. **Last, the full `pnpm verify`** (below), after every document and reading. `pnpm accept:run --only verify` stops it after 1,000 s,
   which is less than it needs on this machine, so your run takes its place; no limit is raised.

**docs/ARCHITECTURE.md**: a row for `packages/intake` in the package table; a line `intake -> money` in the block of section 2
and a bullet beside the other libraries (what it may import, who may import it: no package yet, TIMPS adds `server`);
one section `## 6i. Understanding tables (track TIMPK)` before `## 7.` (the next free letter if `6i` is taken): what it is for,
the path columns → profiles → matches → plan → rows, each public function with its rule in one or two sentences, the
limits (O1's two numbers from `src/propose.ts`), the `types` a caller may give `proposePlan`, what stays open on purpose, that it holds no word of a template (M15), its packages, its tests and KPIs.

**docs/HOWTO.md**: two sections at the end. `## Add a header to the intake dictionary` (which file, the concept, D1 to D5 of
TIMPKS04 in plain words, `pnpm test packages/intake`, never for one customer's private wording, a new language is a new file and
one import line). `## Add a transform to the import plan` (the type in `src/types.ts`, the schema, the table of field types and the
issues in `src/plan.ts`, `src/transforms.ts`, the proposal only if rules can choose it, the cases and the generator, and that
stored plans of version 1 must stay valid).

**docs/BUILD_REPORT.md**: a section `## Final build, track TIMPK` at the very end like T17P's: what was built, that nothing changes
for people using the app, the step table, the commands with results, KIMP2a, KIMP2b (all, held-out and fresh tables, each figure met or `missed`; that O1's
limits 0.45 and 0.05 were chosen with the held-out figures in view, so that only the fresh tables are an independent proof; both fresh readings, sentence S
and the two wrong fields as autobuild/reports/TIMPKS09E.md has them, beside the limit of 2 %; then that the review of TIMPKS10 stopped the rule behind both
(H7 now fills a field by kind alone only for a column without a header), which lowered right fields and types on all and on the fresh tables, and why: autobuild/reports/TIMPKS10.review.md. This run's own
figures are the ones that count; the 49.2 / 1.6 / 66.6 inside the detail of KIMP2b are TIMPKS09E's reading of the limits, not this run's), KIMP9 and K6 against their targets, K1 to
K5 and K7 "not run: no tenant table, procedure, migration, online step or importer", what is not verified. No table row starts
with a bare suite or KPI id of another track.

**docs/DECISIONS.md**: the spec's four "Decisions taken by default", one line each, and any settled rule the reports name that has
no line yet; the acceptance arrangement of point 6.

The report also has: `KIMP2a:`, `KIMP2b:`, `KIMP2b fresh:` (`missed on the fresh set` where it is), `KIMP9:`, `K6:` (start and now), `Deploy: nothing` (no variable, start-up check or
migration), and `For the chain session:` (full names in one column stay open for TIMPP or TIMPA; every missed figure of KIMP2b;
the `Foreign tables:` that got a type; the sentences of docs/design/part-40.md 14.3 that no longer fit the code and that no step may edit: "compared after `normalizeHeader`" (signs such as `+` and `#` count too) and
the kind as a reason for a match (only for a column without a header); that nobody may log the `path` of a `planSchema` error, which holds a cell's text; whatever else a later track needs).

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS11').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: report `STATUS: BLOCKED` (nothing is repaired here). A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS11.md` and, through the commands above, `autobuild/kpi.json`; other files
  there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS11:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. The track session verifies the whole at closing.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- the commands of points 1 to 4 exit 0; `autobuild/kpi.json` has passing KIMP2a, KIMP9 and K6, and KIMP2b as it was measured: `pass` true only
  when every figure of all three sets is within its limit, else false and called missed in the report and in docs/BUILD_REPORT.md
- no line is removed from docs/ARCHITECTURE.md, docs/HOWTO.md and docs/DECISIONS.md compared with the main merged last (`git merge-base HEAD origin/main`)
- outside `autobuild/`, only the track's own files differ from it (with one sentence of docs/design/part-40.md, TIMPKS09E)
- the documents name every public function, and `node tools/checks/report.mjs` exits 0

## Out of scope

- Repairs; the merge of `main`; the pull request (the track session).
