# TIMPKS09E · O1's limits 0.45 and 0.05 by the chain session's decision, the two wrong fields explained, a type given by the caller

## Outcome

The type rule uses the lower pair of limits, KIMP2b stays recorded as missed on the fresh tables, and it is known why two of their
columns got a wrong field. A caller that knows a table's type can give it to `proposePlan`. (Q40.8, Q40.10)

**What happened.** TIMPKS09D measured both pairs once on the fresh tables and went back to 0.5 and 0.1, because its rule allowed no wrong field there. Both
pairs give the **same** 2 wrong fields of 126, so the lower one adds none. The chain session, whose condition was about wrong fields the lower minimum
*adds*, decided on 22 December 2026: take 0.45 and 0.05. No table gets a wrong type with either pair.

| Fresh tables | right fields (at least 60 %) | wrong fields (at most 2 %) | right types (at least 80 %) |
| --- | --- | --- | --- |
| 0.5 and 0.1 | 33.3 % | 1.6 % | 47.6 % |
| 0.45 and 0.05 | 49.2 % | 1.6 % | 66.6 % |

**This is no tuning step.** No third pair, no added header, no rule changed to raise a figure; no target, `LIMITS` value or expectation of a fixture changes.

## Read

- autobuild/reports/TIMPKS09D.md and TIMPKS09D.review.md; the last `READINGS` line of autobuild/reports/TIMPKS09B.md
- packages/intake/src/propose.ts and headers.ts; test/propose.test.ts (tests `O1:`), kpi-mapping.test.ts, kpi-fresh.test.ts, map-with-plan.ts; tools/kpi/intake.ts and its test
- in autobuild/steps: "Rules" of TIMPKS04.md and TIMPKS05.md, O1 to O10 of TIMPKS09.md (what was settled on purpose)

## Owns

- packages/intake/src/propose.ts, src/types.ts (only `OpenItem`), test/propose.test.ts, test/kpi-mapping.test.ts; tools/kpi/intake.ts, tools/kpi/test/intake.test.ts; docs/DECISIONS.md (added lines)
- **One sentence of docs/design/part-40.md 14.3** (an exception the chain session named); nothing else in docs/design
- Only for a repair under point 5: the file of packages/intake/src with the rule, a header **removed** from dictionaries/*.json, and the earlier test that pins that rule

## Do not change

- test/score.ts, score-tables.ts, kpi-fresh.test.ts, test/fixtures/**, every other earlier test. autobuild/kpi.json and docs/KPI_LOG.md: TIMPKS11 writes them.
- Do not open test/fixtures/held-out/** or test/fixtures/fresh/** (no `fresh/show.ts`), and never print a cell or a miss of them, but for point 4.

## The work, in this order

1. `const MIN_SCORE = 0.45;` and `const MIN_MARGIN = 0.05;` in src/propose.ts. The two tests on the exact limits become tight for them: `O1: a score of exactly 0.45 …` (9 of 20 columns is
   enough, 11 of 25 is not) and `O1: a margin of exactly 0.05 …` (one column of 20 is enough, one of 25 is not). See each fail once with 0.5 and 0.1. The other `O1:` tests stay as they are
   and pass: `Name, Email, Phone, City` stays a question.
2. `kpi-mapping.test.ts`: both `KIMP2b:` tests assert `LIMITS.right`, `LIMITS.wrong`, `LIMITS.type`, and `mappingFailures(mapWithPlan)` equal to `[]`; its head comment says what is true now.
3. Run `pnpm test packages/intake/` and `pnpm exec tsx tools/kpi/intake.ts --print --gate`; copy its `READINGS` line into the report after `Before any repair: `. Expected: all 78 / 0 / 83.6, held-out 75.1 / 0 / 80.9,
   fresh 49.2 / 1.6 / 66.6. Other figures: find out why before going on, and say so.
4. **The two wrong fields.** With a script in `.tmp/` (not committed) print, for the fresh tables, **only** the columns that `scoreTables` counts as wrong: header, detected kind, the table's
   expected and given type, the field given, the field expected. Print no right or open column, no other header, no cell. Then find the rule that gave each field (likeness, concept, telling kind, label) by
   asking the package, not by opening the table. From here the fresh set is spent as a proof for wrong fields.
5. Judge each of the two:
   - **ambiguous**: from its header and kind a careful person could have meant either. Leave it, and say so.
   - **wrong rule**: the rule that gave the field is plainly wrong for any file, not only this one, and no threshold is the cause. Repair it by its cause, towards leaving the column **open**, with a test `O4: …`, `H…: …` or
     what the rule is called, on a table of your own (not the fresh one's headers), that fails without the repair. A repair that gives a column another field instead, adds a header or moves a
     number is not allowed. Measure again as in point 3. No wrong share may rise; if a right or type figure falls, say it; if one that `kpi-mapping.test.ts` asserts falls under its limit, take the repair back and leave the case to `For the chain session:`.
   - In doubt: ambiguous. A wrong expectation of a fresh table goes under `Fixture findings:` and is not corrected.
6. `tools/kpi/intake.ts`: the `detail` of KIMP2b also carries, as fixed text, both fresh readings of the table above and the sentence **S** below, without a `|`; the limit for wrong fields stands beside the fresh wrong share. A `write: …` test
   checks it. Nothing else of the command changes: `pass` stays false while any figure of any set is missed.
7. docs/design/part-40.md 14.3: the line `each table the best type of … at least 0.5, each matched column with` becomes these two:
   ```
   each table the best type of `rankTypes` when its score is at least 0.45 and at least 0.05 above
   the second's, each matched column with
   ```
8. docs/DECISIONS.md, one line at the very end, starting exactly `- chain D, 22 December 2026: (TIMPKS09E, O1) `: the limits are 0.45 and 0.05, why TIMPKS09D had gone back and why that is replaced (the same 2 wrong fields with both pairs),
   both fresh readings against 60, 2 and 80 %, that KIMP2b is **missed** on the fresh tables, sentence S, what the two wrong fields are and what was done, and that the limits may not be tuned again.

**Sentence S**: `Both pairs of limits were fixed before the fresh tables were measured and the better of the two was kept, so their figure is slightly favourable.`

9. **`types`, asked for by the chain session for TIMPA and TIMPS1**, so that no other package writes the rules again. `proposePlan`'s input gets the optional
   `types?: Readonly<Record<string, string>>`: table name → `typeKey` of a target.
   - A table named there is not ranked: no score, margin or bare-name rule. Everything else (headers to fields, transforms, `sourceId`, references, new fields, open columns, one object a name, fifty objects) goes on as if the rules had found that type.
     References between tables see a given type like a found one. A name that is no table of the input is ignored.
   - A `typeKey` that is no target throws nothing and is not replaced by a ranked type: the table gets no object, and `open` has `{ kind: 'type_unknown', table, given: typeKey }`. `given?: string` is new and optional in `OpenItem`, and absent in every other case, so the plan
     still passes `planSchema` and `planIssues` still finds no error in it.
   - Tables and types may be called `__proto__` or `constructor`: only an own property counts, and a value that is no text counts as an unknown type (its `given` is `String(value)` cut to 80 characters, never a throw).
   - Tests, titles `types: …`: a table the rules leave open, given its type, gets the same proposal for the same columns as a table of that type which the rules recognize; a table whose type the rules take differently gets the given one; an unknown `typeKey`;
     a reference to a table with a given type; `__proto__` as a table name; the input absent, empty or naming no table: the answers equal those without it.
   - One line `- TIMPKS09E: (types) …` in docs/DECISIONS.md with this shape. The design file stays as it is but for point 7. No figure may change by it: `map-with-plan.ts` does not use it.

**The report** has, each at the start of its own line: `O1 outcome: LOWERED`; `READINGS …` (the command's last line, copied exactly, of the code as you leave it); `KIMP2b:`; `KIMP2b fresh:` with
`missed on the fresh set`, both rows of the table above and sentence S; `Wrong fields:` (each of the two: header, given, expected, the rule and why, `ambiguous` or `wrong rule`; the share beside its limit of 2 %); `Fresh set:` (what it still proves);
`Given types:` (name, shape, what an unknown one gives); `Repaired:` (or "none"); `Fixture findings:`; `For the chain session:` (or "none").

**Reviewer.** Judge point 5 anew from the two columns alone: is "ambiguous" an excuse for a rule that will misplace the same column in a customer's file, or a "wrong rule" a repair made to fit one table? Your changes follow the same limits. Look at what the
lower pair does to tables that fit two types nearly as well: the margin is one column in twenty. If you change something, bring the `READINGS` line and the report up to date.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS09E').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS09E.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS09E:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. TIMPKS10 and TIMPKS11 run the full verify on what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above, after point 9; the report has `Verify: exit 0`)
- `propose.test.ts` (at least 6 new tests `types: …`), `kpi-mapping.test.ts`, `kpi-fresh.test.ts` and `tools/kpi/test/intake.test.ts` pass
- limits in the code, the design sentence, the `docs/DECISIONS.md` line and the report agree; no header was added
- `pnpm exec tsx tools/kpi/intake.ts --print --gate` exits 0 and its `READINGS` line stands in the report

## Out of scope

- Raising a figure; a concept for a contact person's address; writing the readings (TIMPKS11); hardening (TIMPKS10).
