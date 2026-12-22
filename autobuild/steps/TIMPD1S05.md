# TIMPD1S05 · Harden: independent review

## Outcome

An agent that did not see the work has compared the code with the design line by line and looked for the two things that must
never happen: a value a person typed here is lost, or two people become one. What it found is repaired, each with a test that
failed before. You are that agent. Do not read the reports or review reports of TIMPD1S01 to S04, nor their commit messages,
before your findings are written: judge code, tests and design.

## Read

- docs/design/part-40-changes.md: D2 to D8, D12, D13, D14, D16, 4.2, 5.1, 5.2, 5.4, and in section 10 KIMP30 and KIMP31 (here KIMP50 and KIMP51)
- autobuild/steps/TIMPD1-CONTRACT.md (what was settled where the design is open; a settlement may be wrong too)
- autobuild/SPEC.md, above all "Corrections of the design review" (it wins over the design's text); docs/DECISIONS.md, section `## Final build, track TIMPD1`
- packages/server/src/intake/decide/*.ts, packages/server/test/intake/decide/** (all)
- packages/server/src/inbox/leads-resolve.ts lines 70 to 95; docs/contracts/records.md 2.1 and 2.2

## Owns

- packages/server/src/intake/decide/**, packages/server/test/intake/decide/** (new tests in review.test.ts)
- autobuild/reports/TIMPD1S05.trials.json (new; item 6)
- docs/DECISIONS.md: `- TIMPD1S05:` lines at the end of the section `## Final build, track TIMPD1`

## Do not change

- packages/server/src/inbox/** and everything else outside "Owns". A case of S01 is corrected only when it contradicts the design; then
  a `- TIMPD1S05:` line says which and why. No case, no assertion, no floor and no number of histories is taken away or lowered. The gate reads
  every line removed from the test folder since S04 closed and wants a `- TIMPD1S05:` line that names the file.

## Interfaces

Write the examination into the report under `Examined:`, one line per item with what you did and the result:

1. D5, line by line: for each of the 9 lines, the branch of the code, the case that holds it, and an input a neighbouring line would
   answer if the order were changed.
2. A person's value lost: a base that happens to equal the value here; a base from an earlier `ask`; line 3 and then a filled source;
   a base that is lost; an edit after a decision; an emptied field that comes back; the same value in two stored forms (money members, lists, `-0`, text in another Unicode form); a field id or
   project id that lets two hashes meet.
3. Two people as one: a row whose record is also a candidate of an undecided row (C4), a web address with a query (C7.12), shared addresses, a key held by a taken and a free record (correction 2: `several_records` with the free one, in the first
   field and in a later one), one key in two rows of which one is undecided, holders that are taken, one record reached by two
   fields, `www.`, ports, upper case in a path, Turkish and Arabic letters, text that is only spaces or marks, hidden characters, a phone
   number with an extension, a web address whose person stands after `#`, keys of different fields that are equal. And the growth of
   `matchRows` when thousands of rows and records share one or two keys: time and memory must not grow with the square.
4. The gate: each number and share against D13 and correction 1 at its edge, per object and for the sum; a run it should stop and does not (many small objects; an object without
   links); numbers that are not whole or are negative.
5. The comparison: a row counted twice, not at all, or not in the first group that fits (correction 3); a sum that agrees by rounding; a currency missing on one side.
6. The tests: does each fail when its rule is broken? Break the code in at least 12 places, one after another, with a throw-away script in
   `.tmp/timpd1/`: it changes one place, runs only this track's tests with `.tmp/timpd1/plain.config.mjs` (without speed.test.ts) and `--reporter=json`, restores the file (also when it fails), and
   writes `autobuild/reports/TIMPD1S05.trials.json` from vitest's own output: `[{ "file": "packages/server/src/intake/decide/…", "change": "<old> → <new>", "failing": ["<fullName of a failing test>", …] }]`,
   about a minute in all. Spread them: each of the five files, and at least two in the two rules that matter most (item 2, item 3).
   A change nothing catches is a finding: add the test, then run the script again. `git diff` shows only your repairs.
7. Purity: imports, and nothing given to a function is changed by it.

- `Findings:` in the report: each with severity, file and line, the input that shows it, what was changed, and the test. "None" is a
  valid answer only with item 6 done.
- A finding that would need another track's file or a change of the design is not repaired here: name it under `For the chain session:`.
- This review would have run on Fable (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). Its line is already in
  `autobuild/FABLE_OWED.md`; the orchestrator fills in the commits. You do not edit that file.

## How to work

Slow commands finish sooner **without dropping any test or check**: independent parts (typecheck, lint, check, this track's tests) run at
the same time in one call, as far as 4 CPUs and 15 GB bear it; a full `pnpm verify` runs alone, in the background, with the
exact commands of contract C1 (waiting in calls under 10 minutes); a script that checks or
measures finishes in about a minute unless a reliable answer needs longer; the speed test (Q40.614) never runs beside other heavy work.
Contract C1, "Time", has the commands. Stop only processes you started.

## Done when

- `pnpm test packages/server/test/intake/decide` passes, with every title and least number of S01 to S04 (the plan's count, run without a database)
- the report has `Examined:` with the 7 items and `Findings:`; `autobuild/reports/TIMPD1S05.trials.json` has at least 12 different changes, each with a failing test that exists
- each repaired finding has a test in review.test.ts (no such file is needed when there is no finding)
- the plan's type check of the test folder passes; nothing outside "Owns" changed
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- last: a full `pnpm verify` that exited 0, run with the commands of contract C1 ("A full verify and its report line"), so that `.tmp/timpd1/verify-TIMPD1S05.json`
  and `.exit` are there and newer than every file of the track; the report has exactly one `Verify:` line, `Verify: exit 0`

## Out of scope

- New functions, other tracks' work (TIMPD2, TIMPD), documents beyond the lines above.
