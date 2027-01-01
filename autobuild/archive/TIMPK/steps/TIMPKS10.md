# TIMPKS10 · Harden: inputs that make it slow, wrong or throw

## Outcome

You did not see this package being built. Read it as someone who sends it the worst files a customer or an
attacker could have, and repair what you find, with a test for each. Afterwards the public surface is only
what design 14.3 names. (Q40.1 to Q40.10)

## Read

- docs/design/part-40.md 14.1 and 14.3; every file of packages/intake/src
- the sections "Rules" of autobuild/steps/TIMPKS03.md to TIMPKS09.md (what was settled on purpose); O1's two limits are
  0.45 and 0.05 (the last line of chain D in docs/DECISIONS.md, TIMPKS09E; it replaces what TIMPKS09D had settled)
- what is tested already, before you probe: `grep -rhoE "(it|test)(\.each)?\(.*" packages/intake/test --include=*.test.ts`
- `grep -hE '^(- )?(Deviations|For TIMPKS09|Fixture findings|Dictionary additions|Repaired):' -A3 autobuild/reports/TIMPKS*.md`
- `grep -hiE '(for TIMPKS|later step|left open|low)' autobuild/reports/TIMPKS*.review.md` (points the reviews left for later)

## Owns

- packages/intake/src/**; packages/intake/test/edge.test.ts, edge.node.test.ts, surface.test.ts (new);
  docs/DECISIONS.md (added lines)

## Do not change

- Every existing test, the fixtures, the scorers, the dictionaries, tools/**, package.json: they are what proves that a
  repair broke nothing.
- **O1's two limits**, whatever you find: they may not be tuned again, by you or your reviewer. Do not open test/fixtures/held-out/** or
  test/fixtures/fresh/**, nor print a header, an id or a miss of them.

## Interfaces

- `src/index.ts` exports exactly: `assertTable`, `detectColumns`, `normalizeHeader`, `matchHeaders`, `rankTypes`, `loadDictionary`,
  `planSchema`, `planIssues`, `loadOrder`, `applyPlan`, `proposePlan`, `tableSignature`, `signatureHash`, and the types.
  `surface.test.ts` (titles `surface: …`) pins the list, and that importing the package runs nothing visible (no global
  changed, no console call).
- **Probe these points.** A case an existing test already has is only named under `Probed:`, not written again (points 3, 5,
  6 and 7 are partly covered); each other one is a test or a line there with what happened:
  1. every regular expression of `src` with 100,000-character cells built against it (repeated digits, spaces, dots,
     `@`, group separators, brackets, almost-matching ends): no pattern grows faster than the text;
  2. a table of 500 columns, headers of 100,000 characters, 50 targets of 200 fields with 5 labels: time of `detectColumns`,
     `matchHeaders`, `rankTypes` (over 5 s: repair) and `proposePlan` (over 10 s: repair); a plan at each limit of `planSchema`;
  3. `__proto__`, `constructor`, `prototype`, `toString`, `hasOwnProperty` as column, table, type, field, option, concept
     and map key: right answers, and `Object.prototype` unchanged at the end;
  4. texts that collide after `normalizeHeader` (`C`, `C#`; `★`, `☆`; full-width and Arabic digits; `İ`, `ß`), headers that are
     only signs, equal table names, rows shorter and longer than the columns, `sampleRows` 0, −1, NaN, Infinity;
     from the review of TIMPKS04, not tested yet: a column `Kontaktnummer` against a field labelled `Kontraktsnummer` (likeness
     about 0.86) must stay open;
  5. money: `(1 234,50) kr`, `-$5`, `1.234,5678 EUR`, `0,005` in a two-digit currency, both signs of a half, 0-digit and
     3-digit currencies, the safe limit and one beyond, a mark against the plan's currency;
  6. dates: 29 February, year 0999 and 10000, `24:00`, `12:00 AM`, both clock changes of a southern and a northern zone,
     half-hour zones, offsets beyond ±14:00, a pattern with quotes;
  7. plans that pass `planSchema` but not `planIssues`, through `applyPlan` and `loadOrder`; cycles of 50 objects;
  8. whether any function changes its input or returns a part of it that a caller could change, and whether the two
     `WeakMap` caches can answer wrongly for a changed plan (documented or repaired);
  9. privacy: no error message, issue path or thrown text carries a cell's content beyond `RowIssue.value`;
  10. **wrong without a word**: small tables of your own whose columns a rule puts in the wrong field or type with nothing in `open`. Two are known from TIMPKS09E and get a decision
     (a proposal of yours under `Test findings:`, settled by the reviewer), not another postponement: **H7 on a column with a real header that the dictionary does not know** (the only
     address column `Revisorns mejl` fills the organisation's e-mail; weigh what H7 is good for, `Reach`, `Dial`, against it, on tables of your own), and a type decided by the wording of one label at a margin of 0.05;
  11. **foreign tables**, with the limits as they are: `proposePlan` with the fixture targets (test/fixtures/targets.ts) on at least 8 small tables of your
     own that are none of them: invoices, invoice lines, stock lists, time sheets, two each, one English and one Swedish, with their usual headers (`Customer`, `Date`,
     `Amount`, `Status` and `Name` among them). Each should be `type_unknown`. One that is open gets a test `edge: foreign …`; one that gets a type is
     listed under `Foreign tables:` with its headers, the type, the score, the margin and the fields given. It is not repaired by a limit or a word list.
  12. `types` of `proposePlan` (TIMPKS09E): hostile names and values, a type that fits no column, two tables of one name, one given type for every table;
- A repair keeps the settled rules. **If a rule itself is dangerous** (it imports something wrong without a word), or a test is
  wrong, leave the code as it is: tests pin the rule and you may not change them. Write under `Test findings:` the rule, the
  proof (input and answer), and the change you propose, towards leaving the column or value open.
- `Figures before:` and `Figures after:` in the report: the `READINGS` line of `pnpm exec tsx tools/kpi/intake.ts --print`. No figure, those of the
  fresh tables included, may be worse than in autobuild/reports/TIMPKS09E.md; the gate compares them. A figure under its limit since TIMPKS09E is no
  finding and not yours to raise: it stays reported as missed.

**Reviewer.** You have no list of protected files. Decide every line of `Test findings:`: where the rule is dangerous, change
the code, its tests and a fixture that expects it **together**, with a `docs/DECISIONS.md` line (rule, reason, the reading that leaves it
open); where it is not, say why. Never the fresh tables (a wrong one goes under `Fixture findings:`) and never O1's limits. A target less within reach but fewer wrong fields is the right side. If a figure of
KIMP2b falls for such a change, a met limit still met, write `Figures lowered:` and the reason in your report.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS10').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS10.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS10:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. The track session verifies the whole at closing.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `edge.test.ts` has at least 40 passing tests and `edge.node.test.ts` runs the date and money ones in node, titles `edge: …`; no test
  measures milliseconds (a slow pattern shows itself by the default time limit)
- `surface.test.ts` passes, at least 2 tests
- the date, transform and edge tests pass with `TZ=America/Sao_Paulo` and `TZ=Asia/Kathmandu`
- `pnpm exec tsx tools/kpi/intake.ts --print --gate` exits 0, no figure worse than TIMPKS09E's
- the report has `Probed:` (twelve points), `Foreign tables:` (each table: open, or what it got), `Repaired:`, `Test findings:`, `Figures before:` and `Figures after:`

## Out of scope

- New features, new formats, a new language; documents but `docs/DECISIONS.md`.
