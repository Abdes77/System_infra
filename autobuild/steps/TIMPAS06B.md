# TIMPAS06B · The ceiling, and the tuning

Needs from TIMPK: `proposePlan({ tables: { table, profiles }[], targets, dictionary, hints? }) → { plan, open }` (TIMPKS09D), here since
the merge before TIMPAS03.
Its `test/map-with-plan.ts` and `test/score-tables.ts` give the rules-only figures.

## Outcome

It is known whether KIMP2 can be reached at all with a perfect answer, and what stands in the way is repaired. The request reads well to someone
who sees nothing else. **Nothing here measures a model.** (Q40.66)

## Read

- autobuild/SPEC.md Q40.66 and the KPI table; autobuild/reports/TIMPAS06.md (`Calls per file:`, `Case findings:`)
- packages/server/src/intake/ai-map*.ts; packages/server/test/ai-eval/intake-map-run.ts, intake-map-checks.ts (`expectedAnswer`, `scoreFiles`)
- packages/intake/test/map-with-plan.ts, test/score.ts, test/score-tables.ts, test/kpi-fresh.test.ts (how the fresh set is measured)

## Owns

- packages/server/src/intake/ai-map-request.ts, ai-map-answer.ts, ai-map-open.ts, ai-map-types.ts, ai-map.ts with their tests in packages/server/test/intake/
- packages/server/test/ai-eval/intake-map-ceiling.test.ts, intake-map-fresh.test.ts (new); docs/DECISIONS.md

## Do not change

- `packages/intake/**` (track TIMPK's; never a stand-in for it either), `packages/server/src/adapters/model.ts`,
  `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- All of TIMPAS05's and TIMPAS06's files: **the wording follows the cases, never the cases the wording.** A wrong case goes under `Case findings:`; only your reviewer may correct it, with the reason.
- `packages/server/src/ai/**`. **Do not open packages/intake/test/fixtures/held-out/** or **fixtures/fresh/**, nor print a cell, header, id or miss of them: figures only.

## Interfaces

**The ceiling.** All 61 tables, `allowNewFields: true`, the right answer for everything asked (`"expected"`): which figures come out? This is no quality of a model; it is the most any model can reach through our request, schema and merge. It must reach KIMP2's
targets (type 90 %, field 85 %, wrong 2 %), on all and on held-out tables; else no model can. Two tests, titles `ceiling: all tables` and `ceiling: held-out tables`, assert **no share** (TIMPK's limits may change) but
what makes one: every right answer for a column asked, and every right type, is in the plan, and no field is wrong that the rules alone had not wrong. An exception is a line with its reason in the test, for held-out tables by code and count only. The shares are printed beside KIMP2's targets, `MISSED` under one. Print the rules-only figures beside it (`mapWithPlan`).
Where it falls short, find the cause: a column never asked, a right answer dropped, a transform that cannot be expressed. Repair ours, with a test. What the rules themselves map wrong is TIMPK's: `For TIMPK:`. A fault that shows only on held-out tables is looked for on tables of your own.

**Tuning without a model**, three rounds at most. Read the request of ten cases as the model would: is every rule of the merge said in the system text, is there an example of an answer (invented names, no fixture), is anything sent twice?
Record before and after: characters of the request, **characters of the expected answer** and the tokens they stand for (divided by 4), columns asked and calls per file. The limits stay named constants in one place. Say under `Risk:` that thinking at effort `high` within 20 s
for 12 columns has never been measured, how many tokens a second the largest expected answer needs, and which constant to lower first.

**The fresh tables, last and once.** `FRESH` (21 tables, `packages/intake/test/fixtures/fresh/index.ts`) was made before anything was measured. **Nobody tunes on it.** The order is part of the work:
1. Ceiling and tuning are over, every other test passes, `src/intake` is final. 2. Write `intake-map-fresh.test.ts` without running it, two tests: `fresh: one table a file` and `fresh: three tables a file`. Each prints figures only: for the
rules alone and for rules plus stand-in type, right and wrong share, `wrongTypes`, `openTypes`; the calls per file as a count for 1, 2, 3 and more; columns asked. They assert that all 21 tables were mapped and every plan is valid, and **no share**: a limit there would invite tuning.
3. Run it once and write `Fresh:` into the report. The figure stands, whatever it is; after it nothing in `src/intake`, the wording or the limits changes. Only an exception thrown may be repaired, with a table of your own that shows it (`Deviations:`).
The rules alone gave at TIMPKS09D: right 33.3 %, wrong 1.6 % (2 fields), type 47.6 % with the limits 0.5 and 0.1; 49.2 %, 1.6 %, 66.6 % with 0.45 and 0.05, which TIMPKS09E puts back. Report what the test prints, and with which pair. A settled column is never changed, so the ceiling keeps
those 2 wrong fields.
`Fresh:` says word for word: `with the stand-in's right answers: a ceiling, not a quality reading; not measured with a real model`.

**Calls per file.** A third to a half of the tables of an unknown file have no type, and of the others many columns are open, so most columns are asked. Expected with 12 columns a call: 1 call for a table of up to 12 columns, 2 up to 24; 1 to 4 for a file of
three tables (on the open tables 9 to 11 files of 38 took one, the others two). Give the counts found beside that, for all, held-out and fresh tables, and the seconds a person then waits at 20 s a call. More calls than expected is a finding.

## Working on this machine

- Run `pg_ctlcluster 16 main start` and then `pnpm db:setup` before any test or verify.
- **Speed.** Run independent narrow checks at the same time in one shell call (`a & b & wait`, each with its own log and exit
  code), as long as they do not share a database or port: typecheck, lint and one test file without a database go together.
  A new measuring script takes about a minute at most. This never means leaving out a check.
- Print this step's checks (never edit autobuild/plan.json); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS06B').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass. It takes 20 to 25 minutes and the gate does not run it for this step:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas06b-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas06b-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile.
  Keep the log: the gate reads its last line. Only when that is `exit 0`, write `Verify: exit 0` on a line of its own in the report. A failing test of this
  track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under
  `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS06B.md`. Decisions go at the very end of docs/DECISIONS.md under
  `## Final build, track TIMPA` (add the heading if it is missing), one line each, starting `- TIMPAS06B:`.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks. The next
  builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `intake-map-ceiling.test.ts` and `intake-map-fresh.test.ts` pass, and so do all tests under packages/server/test/intake and packages/server/test/ai-eval
- `node tools/kpi/intake-map.mjs --print --gate` exits 0
- the report has `Rules only:`, `Ceiling:` (with the sentence that it is no quality reading), `Fresh:` (as above), `Request and answer size:`, `Calls per file:`, `Case findings:`, `For TIMPK:` and `Risk:`

## Out of scope

- A live run. Another model or effort: that needs a live report.
