# TIMPD1S04 · Gate and comparison

## Outcome

`judgeRun` stops a run of changes that looks like a vendor's fault before anything is written, with the numbers of design D13
as named constants. `compareObject` accounts for every row read at the cut-over and shows what is unexplained. A speed test
holds that deciding 100,000 rows takes under 2 s.

## Read

- autobuild/steps/TIMPD1-CONTRACT.md: C1, C2, C3 (from `GateObjectCounts` on), C4 (`judgeRun`, `compareObject`), C7 points 6, 8 and 9
- autobuild/SPEC.md, "Corrections of the design review", points 1 and 3 (they change D13 and 5.4)
- docs/design/part-40-changes.md: D13, D14 (its first four sentences), D16, 5.4
- packages/server/src/intake/decide/types.ts, candidates.ts, fields.ts, keys.ts (the last three for the speed test)
- packages/server/test/intake/decide/suites/gate.ts, suites/compare.ts and their files in cases/; fixtures/random.ts

## Owns

- packages/server/src/intake/decide/gate.ts, compare.ts (new)
- packages/server/test/intake/decide/gate.test.ts, compare.test.ts, speed.test.ts (new)
- vitest.config.ts: at most one entry in `ALONE_FILES` for speed.test.ts, only under the condition below
- docs/DECISIONS.md: `- TIMPD1S04:` lines at the end of the section `## Final build, track TIMPD1`, only for a decision of your own

## Do not change

- types.ts and the fixtures/, cases/, suites/, fixtures.test.ts, pure.test.ts of S01 and S01b: they are the specification of this step, for the builder and
  for the reviewer (the gate compares them with the commit that closed S01b). If one
  contradicts the contract or the design, report `STATUS: BLOCKED` with the case.
- S02's and S03's files and everything else outside "Owns". If the speed target cannot be met without a change in one of them, report
  `STATUS: BLOCKED` with the measurement.

## Interfaces

- `gate.ts` exports `judgeRun` and `GATE_LIMITS`, deeply frozen: per rule the number and the share as the whole number it is compared
  with (`updates: { over: 200, oneIn: 4 }`, `cleared: { over: 50, oneIn: 10 }`,
  `mostCleared: { atLeast: 10, oneIn: 2 }`, `creates: { over: 500, oneIn: 4 }`,
  `problems: { over: 50, oneIn: 5 }`, `openHolds: 20_000`). No number of D13 stands anywhere else in the file. TIMPD2 reads `openHolds`
  for `too_many_questions` of `load.start`: say so in its comment.
- The comment of `judgeRun` says that a share alone never stops a run, so a small workspace is not stopped by it; that 10 emptied values which are
  more than half of all do stop it, because a small workspace would otherwise have no limit for them; that emptied values and problems are
  judged per object and for the run, with the reason (C7.6); and that the counts may cover the last 24 hours, which is the caller's choice.
- `compare.ts` exports `compareObject` and `MAX_MONEY_FIELDS = 10`. It goes over `rows` once and keeps no row, so a caller can hand over
  250,000 rows page by page.
- `notHere` counts linked rows whose record is not here for this person. Its comment says why deleted and unreadable are not told apart: the
  number would tell a person of records they may not read.
- A comment at `goneThere` says: rows deleted there; an id that came both as deleted and as a row in one run is a row and is not
  counted there (D14).
- `judgeRun` judges counts only. Its comment says that `plan_changed`, `needs_new` and `quota_exceeded` are asked by the job (TIMPD; C7.6).
- `gate.test.ts` and `compare.test.ts` call the suites with the real functions.
- `speed.test.ts`, title `Q40.614 speed`: 100,000 rows of one object with 2 match keys each (already hashed) against 100,000 records, through
  `matchRows`, then `decideRecord` with 5 fields each (text, e-mail, number, money, list; a mix in which every line of D5 occurs). The input is
  made before the clock starts. The time is the CPU time of the process (`process.cpuUsage()`), the best of 3 runs, under 2,000 ms: other work
  beside the suite then does not decide the result. The test also prints wall time, CPU time and, for information, the time of `matchKey`
  for 100,000 addresses and 100,000 numbers, in one line that begins `Q40.614`. It checks that the counts of answers are what the mix must
  give, so the work is really done. The whole file stays under 15 s; give the test an explicit time limit of 30 s, as input and three runs
  can take longer than the default 5 s under load.
- **`ALONE_FILES`** (`vitest.config.ts`) takes a speed measurement that "meets its target alone and misses only under the load of a full run". Read the line `Q40.614` in
  the log of the full verify. Up to 1,000 ms of CPU time there: add nothing. Above it, or red: add the one entry for
  `packages/server/test/intake/decide/speed.test.ts` at the end of the list, with a comment that gives both readings (alone, in the full run) as the entries beside it do, a
  `- TIMPD1S04:` line with the reason (`docs/HOWTO.md` asks for it), run `pnpm test tools/test/vitest-projects.test.ts`, and the full verify again. Nothing else in that file changes; the target is never moved.

## How to work

Slow commands finish sooner **without dropping any test or check**: independent parts (typecheck, lint, check, this track's tests) run at
the same time in one call, as far as 4 CPUs and 15 GB bear it; a full `pnpm verify` runs alone, in the background, with the
exact commands of contract C1 (waiting in calls under 10 minutes); a script that checks or
measures finishes in about a minute unless a reliable answer needs longer; the speed test (Q40.614) never runs beside other heavy work.
Contract C1, "Time", has the commands. Stop only processes you started.

## Done when

- `pnpm test packages/server/test/intake/decide/gate.test.ts packages/server/test/intake/decide/compare.test.ts packages/server/test/intake/decide/speed.test.ts` passes
- the plan's count of passing tests per title holds (the titles of S01 and S01b and `Q40.614 speed`, none skipped), run without a database
- the report has a line that begins `Q40.614:` with the reading of a run with nothing heavy beside it and the one in the full verify
- the plan's type check of the test folder passes; nothing outside "Owns" changed
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- last: a full `pnpm verify` that exited 0, run with the commands of contract C1 ("A full verify and its report line"), so that `.tmp/timpd1/verify-TIMPD1S04.json`
  and `.exit` are there and newer than every file of the track; the report has exactly one `Verify:` line, `Verify: exit 0`

## Out of scope

- Counting rows and records, stopping a run, the watch, storing the comparison (TIMPD). Keys, rows and fields (S02, S03).
