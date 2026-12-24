# TIMPAS08C1 · One table never pays for another's size

## Outcome

One broken or hostile header, map or table name can no longer push the fields of an ordinary table out of the plan, and whatever is cut is told in `open`. (Q40.64; the chain session's order of 24 December 2026, found by track TIMPP, which opens `packages/intake/src/propose.ts` for this repair too, and rule 6)

The case: three tables A, B and C with `Email`, `First name`, `Last name`, `Phone`; the first three headers of A and of B are padded with blanks to 100,000 signs (the readers keep the blanks). The plan reaches 500,882 bytes and six columns end as `column_unmatched`, some of ordinary tables. With 60,000 signs it still fits.

## Begin with the work that is there

TIMPAS08C built all of this and stopped on one test that its brief locked by mistake. Its work is in `autobuild/failed/TIMPAS08C.patch`: `git apply --3way autobuild/failed/TIMPAS08C.patch` (leave out what it holds under `autobuild/`). Its report is `autobuild/reports/TIMPAS08C.md`, or in that patch. Read the work as your own: check it against the rules below, then finish what is open:

- `packages/intake/test/edge.test.ts`, `edge: 20 of them make a plan that keeps its limits`: it expects a header of over 100,000 signs to become a new field, which rule 1 forbids. Correct it as that report proposes: names of 10,000 signs, 17 fields in the plan, 3 columns in `open`, the comment with it; at most four lines of the old file change. Add beside it a test of its own with the old 20 headers: no field in the plan, 20 columns in `open`. Name the change under `Tests corrected:`.
- `openOf` in packages/server/src/intake/ai-map-open.ts finds a padded header by its trimmed name, so for a header over `MAX_NAME` signs as written it can say `reference_unresolved` where `proposePlan` says `column_unmatched`. Prove or refute it with a test in packages/server/test/intake/ai-map-long-header.test.ts (new, titles starting `long header:`, at least 2; the other: such a header does not make the call ask twice), and repair it if it is so.
- The lines of docs/DECISIONS.md start `- TIMPAS08C1:`; then the full verify.

## Read

- packages/intake/src/propose.ts: `readColumns`, `findSourceId`, `tableCurrency`, `waysTo`, `referenceFor`, `placeFields`, `fitBytes`, `openColumns`, `proposePlan`; packages/intake/src/headers.ts: `MAX_NAME`, `normalizeName`
- packages/intake/test/propose.test.ts, `describe('O10, always valid'`; docs/DECISIONS.md, the line `- TIMPKS09: (O10)`
- packages/server/src/intake/ai-map-open.ts and ai-map-request.ts: how a column in `open` is found again by its name

## Owns

- packages/intake/src/propose.ts; packages/intake/test/plan-size.test.ts (new)
- packages/server/src/intake/ai-map-open.ts, packages/server/test/intake/ai-map-long-header.test.ts (new), packages/intake/test/edge.test.ts (the one test named above)
- for rule 6 only: packages/intake/src/shapes.ts (`headerCurrency`), packages/server/src/intake/ai-map-request.ts (`readHeader`), packages/intake/test/header-currency.test.ts and packages/server/test/intake/ai-map-header-currency.test.ts
- docs/design/part-40.md, docs/DECISIONS.md: added lines only

## Do not change

- Any other file of `packages/intake`: no export, no exported type or shape, no new kind in `OpenItem`, no change to `LIMITS`, `MATCH_TYPES`, `KEY_CASES`, the dictionary or a fixture. If it cannot be done without a new kind or another shape: `STATUS: BLOCKED`, saying which.
- Any other file of `packages/server/**`; `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- Existing tests, cases, checks, but for the lines rule 6 names and the one test of `edge.test.ts`: the gate refuses a removed or changed line in them. If one must change because of the rule, leave it, and name it with the reason under `Test findings:`; if that stops the step, `STATUS: BLOCKED`.
- **Never open** `packages/intake/test/fixtures/held-out/` or `fixtures/fresh/`, nor print a cell, header, id or miss of them: figures only. Nothing changes for a figure of these tables.

## The rule

1. **A header of over `MAX_NAME` (10,000) signs as it is written, blanks included, is no name.** The rule track TIMPP took for its functions. The column is treated as one without a name is today: never the source of a field, of a new field, of the source id, of a currency or of a reference; it stands in `open` as `column_unmatched` with its name as written. A header of exactly 10,000 signs is a name. Say in the report, under `Outer blanks:`, whether such a header should be matched with its outer blanks removed: try it on the existing tests and fixtures (figures only), and do not build it if any existing answer changes. The plan must name a column as the table does, so removing blanks in the plan itself is no way.
2. **The largest pays.** When the plan is still over its limit of bytes, what is cut comes from the object that takes the most bytes at that moment: its largest map first, then its last field; an object that is too large by its own names alone goes whole. An ordinary table keeps everything as long as a larger one can still give. For a single table the order stays as today. Equal sizes: the later one pays.
3. **References.** A field that refers to an object that went is not left in the plan: `reference_unresolved`. The plan always passes `planSchema`, and `planIssues` finds no error in it.
4. **Never silent.** Each column whose field was cut is in `open` as `column_unmatched`, each table whose object went as `type_unknown`, as today.
5. Time: 50 tables of 500 columns with names of 10,000 signs are cut in under 2 s; measuring the plan anew for each field would not be.
6. **A repair of TIMPAS08B, whose brief was wrong.** It said that a code which is also a word counts as a code when set apart by `_`. In headers written with `_` that sign is only a space, so `top_price` is read as Tongan pa'anga and `total_all_sites` as Albanian lek, silently. The chain session's decision is: a code that is also a word (`WORD_CODES`), in small letters or in a header all in capitals, is a question. So `_` no longer sets such a code apart, wherever it stands (`top_price`, `price_all`, `PRICE_ALL`); brackets round the code alone still do (`Price (all)`), and so do capitals in a header that is not all capitals (`Price ALL`). Codes that are no words stay as they are (`price_eur`). Change both readers alike. In `header-currency.test.ts` and `ai-map-header-currency.test.ts` change only the lines that hold the old rule, turning them into questions, and add `top_price`, `total_all_sites` and `price_all`; name each changed line under `Tests corrected:`. Loosen nothing.

## Documents

- docs/design/part-40.md, under "The proposal by rules": the two rules in two or three sentences.
- docs/DECISIONS.md, at the very end under `## Final build, track TIMPA`, lines starting `- TIMPAS08C1:`: what changes in O10, that rule 6 replaces a part of TIMPAS08B's line on `WORD_CODES`, and who allowed the change in the package. One line more: which expectation of `edge.test.ts` changed and why (the order of 24 December 2026 forbids what it held; the check that locked the file contradicted rule 1 of the same brief).

## Tests

`packages/intake/test/plan-size.test.ts`, titles starting `plan size:`, at least 11: the case above exactly (table C whole, the first three columns of A and B in `open`, their `Phone` in the plan); the same with 60,000 signs; headers of 10,000 and of 10,001 signs; the long header as source id, as currency column, as target of a reference; one table of long but allowed names beside ordinary ones (it alone pays); one table with large maps beside ordinary ones, before and after it in the file; a table with a name too long beside ordinary ones, one of which refers to it; everything cut is in `open`, counted; the time. Hold every plan against `planSchema`, `planIssues` and the limit of bytes.

## Working on this machine

- `packages/intake/test/kpi-mapping.test.ts` prints a list of misses with headers of held-out tables on every run. Send the output of every test run to a file and look only at its figures and failures (`grep -E 'Tests|FAIL|%'`), never at that list.
- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- Before you change the source, note the figures that `packages/server/test/ai-eval/intake-map-ceiling.test.ts`, `intake-map-fresh.test.ts` and the package's KPI tests print, and again at the end.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS08C1').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas08c1-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas08c1-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS08C1.md`.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave. Try at least three files of your own: one hostile table among ordinary ones.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- the new test file passes, and all of `packages/intake`, `packages/server/test/intake` and `packages/server/test/ai-eval`; `node tools/kpi/intake-map.mjs --print --gate` exits 0
- the report has `Tests corrected:`, `Exports changed:` (none is the aim), `Outer blanks:`, `Figures:` (before and after, a difference with its cause), `Test findings:` ("none" if none) and `For the chain session:`

## Out of scope

- The readers (they keep the blanks), the limit of 524,288 bytes, the functions of track TIMPP.
