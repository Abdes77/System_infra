# TIMPKS09D · The proposal by rules with its limits settled, KIMP2b asserted, the fresh tables measured

## Outcome

`proposePlan` is in the tree with O1's limits settled by a rule written down beforehand, KIMP2b is asserted, and tables nobody had
measured before show how good it is. (Q40.8, Q40.10)

**What happened.** TIMPKS09 built O1 to O10 and stopped: with a type score of at least 0.5 and a margin of 0.1 the right type is found for 78.6 % of all
tables and 66.6 % of the held-out ones (80 % wanted), with 0 % wrong fields. 0.45 and 0.05 meet every figure with 0 % wrong, but were chosen with the
held-out figures in view, so those tables no longer prove them. The chain session agreed to 0.45 and 0.05 on the conditions below.
The values were fixed before any fresh table existed. **Nothing is tuned here**: no third pair of limits, no new header, no rule changed for a figure.

## Read

- autobuild/reports/TIMPKS09.md (to "The added headers"; your reviewer that section too); autobuild/steps/TIMPKS09.md: O1 to O10 and "Interfaces" still hold,
  but for O1's two numbers and "To raise the figures", which is over
- packages/intake/test/score.ts; after the patch src/propose.ts ("O1: the type"), test/propose.test.ts (tests `O1:`), kpi-mapping.test.ts, map-with-plan.ts

## Owns

- What the patch brings: packages/intake/src/propose.ts, index.ts, headers.ts, plan.ts, dictionaries/*.json, test/propose.test.ts, test/kpi-mapping.test.ts,
  test/map-with-plan.ts; new: test/score-tables.ts, test/kpi-fresh.test.ts; docs/DECISIONS.md (added lines)
- **One sentence of docs/design/part-40.md 14.3**, only if the lowered limits stay: an exception, named by the chain session, to the rule that steps do not
  edit docs/design. Nothing else in that file or folder.

## Do not change

- test/score.ts, test/fixtures/** (the fresh tables too), test/fresh.test.ts, every other earlier test, tools/**. A wrong fixture goes under `Fixture findings:`;
  a fresh one is not corrected by anyone.
- **Do not open test/fixtures/held-out/** or test/fixtures/fresh/**, and never print a cell, a header, an id or a miss of them (no `fresh/show.ts`): only figures.

## The work, in this order

1. `git apply autobuild/failed/TIMPKS09.patch`. Do not rebuild. Its lines in docs/DECISIONS.md are already there (the patch leaves that file out).
2. `MIN_SCORE = 0.45`, `MIN_MARGIN = 0.05` in src/propose.ts (these names, plain numbers). The two tests `O1: a score of exactly …` and `O1: a margin of exactly …` pin
   the new limits. As the patch has them they pass with both pairs and so pin neither: make them tight (0.45 is enough: 9 of 20 columns; 0.44 is not: 11 of 25;
   a margin of 0.05 is enough: one column of 20; 0.04 is not: one of 25), and see each fail once with 0.5 and 0.1. No other test of propose.test.ts changes: `Name, Email, Phone, City` stays a question.
3. `test/score-tables.ts`: `scoreTables(tables: FixtureTable[], map): TableScore`, counting exactly as `scoreMapping`, where `TableScore` is `MappingScore` with
   `wrongTypes` (a type was given and it is not the expected one, a table without a type included) and `openTypes` (a type was expected, none given).
4. `test/kpi-mapping.test.ts`: `KIMP2b: all tables` and `KIMP2b: held-out tables` assert `LIMITS.right`, `LIMITS.wrong`, `LIMITS.type` and
   `mappingFailures(mapWithPlan)` empty; the third test stays.
5. `test/kpi-fresh.test.ts`, written but **not run yet**, scores only inside its tests:
   - `fresh: counted as score.ts counts`: `scoreTables` of `FIXTURES` and of `HELD_OUT` has the figures of `scoreMapping`
   - `KIMP2b: fresh tables`: wrong fields at most `LIMITS.wrong` percent, `wrongTypes` at most 1. Right fields and right types are not asserted: it prints
     `KIMP2b fresh tables: right … (limit 60 %) …, wrong …, type … (limit 80 %) …` with `MISSED` after a figure under its limit, and one line
     `SIDE {"all":S,"heldOut":S,"fresh":S}`, S being `{"right":%,"wrong":%,"type":%,"wrongFields":n,"wrongTypes":n,"openTypes":n}`
   - Why 1: a wrong type that brings a field already counts as a wrong field. What is left is a type whose columns all stayed open: one in 21 is under 5 %, two would be a habit.
6. Typecheck, lint, check and every test of the package but kpi-fresh pass. **From here on src/ and the dictionaries are final.**
7. **Measure the fresh set once with each pair of limits**: run kpi-fresh.test.ts with 0.45 and 0.05 and write the `SIDE` line into your report at once; then set 0.5
   and 0.1, run it once, write it down. These figures stand, whatever they are. Only an exception thrown by the code may be repaired (`Deviations:`).
8. **Settle by this rule, not by judgment:**
   - **LOWERED**: with 0.45 and 0.05 the fresh set has **no wrong field at all** and at most 1 wrong type. The lowered limits stay.
   - **FALLBACK**: otherwise. Back to 0.5 and 0.1, the two O1 tests on those limits, as tight (0.5 yes, 0.48 no; 0.1 yes, 0.08 no). `kpi-mapping.test.ts` then asserts `LIMITS.right` and `LIMITS.wrong` for both sets and
     that `mappingFailures(mapWithPlan)` has no line but those starting `right type`; a type figure under `LIMITS.type` is printed as `MISSED`, not asserted.
     score.ts stays as it is. Later autobuild/kpi.json records `pass: false`.
   - Both are `STATUS: DONE`. If the fresh set misses 60 % right fields or 80 % right types, write `missed on the fresh set` with the figure under `KIMP2b fresh:`; do not
     tune, block or weaken anything. Only if wrong fields pass 2 % on some set with 0.5 and 0.1 too: `STATUS: BLOCKED`.
9. LOWERED only: in docs/design/part-40.md 14.3 the line `each table the best type of … at least 0.5, each matched column with` becomes these two:
   ```
   each table the best type of `rankTypes` when its score is at least 0.45 and at least 0.05 above
   the second's, each matched column with
   ```
10. docs/DECISIONS.md, one line, starting exactly `- chain D, 22 December 2026: (TIMPKS09D, O1) `: what changed (or was tried and taken back, and why); right, wrong and type before and
    after on all, held-out and fresh tables; **that the held-out tables were used to choose the limits** and so no longer prove them, and that the fresh ones were made before any measurement; that
    0.45 and 0.05 depart from the 0.5 of design 14.3 because the types they add on the measured tables were right ones and no wrong field appeared; that the limits may not be tuned again. It
    replaces the two numbers in TIMPKS09's first O1 line, which stays as it is.

**The report** has, each at the start of its own line:
- `O1 outcome: LOWERED` or `O1 outcome: FALLBACK`, nothing after it (the gate compares it with the code, the design and the figures)
- `O1READINGS {"lowered":<SIDE>,"old":<SIDE>}`: the two `SIDE` objects, on one line
- `KIMP2b:` (all and held-out), `KIMP2b fresh:`, `Wrong types:` (tables with a wrong, not open, type: old and new limits, on all three sets), `Fixture findings:`, `Time:` (as in TIMPKS09)

**Reviewer.** Check the 1,102 added headers (report of TIMPKS09, "The added headers"): remove each that is wrong (in a usual file it means something else) or too general (it would
claim columns of another meaning); a test that used it gets another listed header. **Removing is allowed, adding is not**, and no figure is a reason either way.
Write `Headers removed:` (list with reasons, or "none") in your report. If you removed any:
- run step 7 again, once with each pair, and add a second `O1READINGS` line under the first in the builder's report, which keeps both; bring its other lines up to date;
- the rule of step 8 holds for **every** `O1READINGS` line: a wrong field in the new one means FALLBACK; a clean second reading does not undo a FALLBACK;
- if the lowered limits stay but a type figure of all or held-out tables falls under 80 %, the removal stands: assert as in FALLBACK, and write
  `O1 outcome: LOWERED, TYPE MISSED`. Only a review may give this outcome.
Check too that the order above was kept, and that nothing shows a held-out or fresh table.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS09D').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS09D.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS09D:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. TIMPKS10 and TIMPKS11 run the full verify on what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above, after step 10; the report has `Verify: exit 0`)
- `propose.test.ts` passes: at least 45 tests `O1:` … `O10:`; `kpi-mapping.test.ts` and `kpi-fresh.test.ts` pass with the titles above
- limits in the code, outcome, readings, design sentence and `docs/DECISIONS.md` line agree
- no header stands in the dictionaries that TIMPKS08's tree and the patch do not have

## Out of scope

- Raising a figure; generated tables and the readings command (TIMPKS09B); the AI's proposal (TIMPA).
