# Review: the two K1 lines in the checks of TUI17S20

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

## Verdict

**Accepted with two repairs, both in autobuild/plan.json and only in these two entries.** As written, line 1 let 17 planted faults through (16 of them error or failure text before the cut); line 2 let one through. After the repairs every planted fault is red and the green cases are still green.

"Line 1" is the check that reads docs/acceptance/suites.json. "Line 2" is the check that runs `pnpm kpi:k1 --gate` to its end. Both were taken from plan.json by program and run with `spawn(cmd, { shell: true })`, as autobuild/ab.mjs does.

## Green case

| Line | Version | Result |
| --- | --- | --- |
| 1 | as written | exit 0, `kpi:k1 not met on time at 2026-12-24T23:01:18.121Z, 240.1 s` |
| 1 | repaired | exit 0, the same line |
| 2 | as written | exit 0 in 264.3 s |
| 2 | repaired | exit 0 in 276.5 s |

The K1 line of both full runs: `K1: 0 leaks (3620 cases, 0 failed; tenant tables covered 130 of 130; tenant procedures covered 307 of 307; tenant jobs covered 69 of 69)`.

## Planted leak (line 2, as written, a real run)

| Fault | Result |
| --- | --- |
| `authenticate` in packages/server/src/middleware/session.ts no longer refuses a user who is no member of the tenant | red: exit 1 in 270.2 s, many `K1 failed case:` lines (`tenant procedure me.get: a user signed in on B's host who is no member of B`, `knowledge.search` with facts of B), last lines `K1 IS RED (exit code 1).` and `K1 to its end: exit 1` |
| `w.tenant_id = t.tenant_id` taken out of the template query of packages/server/src/inbox/reply-options.ts; only the two TUI17 cases of isolation/inbox.test.ts were run | both cases still pass: row level security hides the rows of the other tenant, so this is no leak. Not run through line 2 |

The leak was planted before the repair of line 2. That repair only adds a condition after the exit code test that turned this run red, so the leak was not run again.

## Planted readings (line 1)

Each is a change of docs/acceptance/suites.json, put back afterwards. "Before" is the line as written.

| Fault | Before | After |
| --- | --- | --- |
| Exit code 1 with a red K1 reading | red | red |
| Exit code 1 with a tail like a time-out, `timedOut` absent | red | red |
| Time-out with exit code 1, with exit code 0, without `exitCode` | red | red |
| Stopped at 239.9 s, at 12 s, `seconds` missing | red | red |
| Tail names another limit (300 s) | red | red |
| `missed` (time-out or exit 0), `not built`, `skipped` | red | red |
| `timedOut` is the text "true" | red | red |
| Tail missing or empty | red | red |
| Read before the last code commit, `at` missing | red | red |
| No kpi:k1 reading | red | red |
| Reading of another command | **green** | red |
| Tail: `K1 failed case: ...`, with and without the word Error | red | red |
| Tail: `K1: 3 leaks`, `K1: not measured` | red | red |
| Tail: `Unhandled Rejection`, `TypeError:` | red | red |
| Tail: `Command failed with exit code 1`, `with signal` | red | red |
| Tail: `K1 IS RED` | **green** | red |
| Tail: `K1 failed:` a file failed to run, the runner's exit code, the runner ended by a signal (3 faults) | **green** | red |
| Tail: stack lines only | **green** | red |
| Tail: `Vitest caught 1 unhandled error` | **green** | red |
| Tail: `Error [ERR_MODULE_NOT_FOUND]`, `triggerUncaughtException` (2 faults) | **green** | red |
| Tail: PostgreSQL `error:`, `ERROR:`, `FATAL:`, `psql: error:`, `ECONNREFUSED` (5 faults) | **green** | red |
| Tail: heap out of memory | **green** | red |
| Tail: a log line with `"level":"error"`, a line that names a leak (2 faults) | **green** | red |
| kpi:k2 cut off or `missed` | red | red |
| test:e2e, test:a11y, check:selftest, frozen:reviewed, e2e-gate:reviewed, kpi:k6 cut off just like K1 | red | red |
| test:e2e, kpi:k2, kpi:k6 read before the last code commit | red | red |
| File cut short, empty, `{}`, `[]`, missing | red | red |

Every cut position of two real logs was also put through the condition of line 1. Cut before the first line starting with `K1`: accepted (1,440 positions of the green log, 538 of the log with the leak). Cut after it: refused (2 and 4,549). Both versions give the same counts.

## Planted runs (line 2, a stand-in `pnpm` first in PATH)

An old green log and a green autobuild/kpi.json were in place for each.

| Fault | Before | After |
| --- | --- | --- |
| `pnpm` cannot start (127), killed by a signal, exit 1 with a green reading | red | red |
| Exit 0 without a reading (the old log is overwritten) | red | red |
| Red reading with exit code 0, kpi.json red or old and green | red | red |
| `0 leaks` with 1 failed case; a test file that failed to run | red | red |
| 3,619 cases | red | red |
| Tables 129 of 129, 129 of 130, 130 of 131 | red | red |
| Procedures 306 of 307, 306 of 306, 307 of 308 | red | red |
| Jobs 68 of 69, 68 of 68, 69 of 70 | red | red |
| Two K1 lines; a K1 line not at the start of its line | red | red |
| kpi.json: `pass` false, `value` null or "0", no K1, broken | red | red |
| kpi.json: a green reading of an older run with other counts | **green** | red |
| The log cannot be written | red | red |

Controls: the full reading, and a reading with higher counts, are green before and after.

## Repairs

1. Line 1: the list of forbidden words became a list of allowed lines. Every line of the tail must be one a healthy K1 run prints: the listener warning of Node, the set-up and migration lines, pnpm's `Command failed.` without a code, and the time-out line. Anything else is red. The reading must also be of the command `pnpm kpi:k1`.
2. Line 2: the reading in autobuild/kpi.json must have the same details as the K1 line of this run's log.

My first form of repair 1 refused the real time-out reading, because pnpm writes thin spaces (U+2009) around `ELIFECYCLE`. The untouched control showed it. The pattern now takes any white space, and all rows above were run again with it.

## Quoting and other suites

- No quoting fault was found. The text was read as `sh` (dash) hands it to node, and both lines give green and red as they should.
- Nothing is loosened for another suite: the exception holds only for the id `kpi:k1`.

## What the lines cannot prove

- A cut run cannot show a leak by itself: failed cases are printed only at the end. The log with the planted leak was accepted by line 1 at every cut before its first K1 line. Only line 2 finds the leak.
- The runner keeps the last 20 lines of a reading. An error further up is not in the file, so line 1 cannot see it.
- The list of allowed lines comes from the logs of this machine. A new harmless line in the output of K1 near the cut makes line 1 red.
- A stale kpi.json with exactly the same details as the new log is not told apart. K1 writes the file before it prints the line.
- The gate runs a red check a second time. A leak that shows only now and then can be red once and pass on the second run; the gate then lists the check as flaky.
- Line 2 tests the files as they are in the working tree; it does not check that they are the commit.

## What was run

| Command | Result |
| --- | --- |
| Line 1 as written, real reading | exit 0 |
| Line 2 as written, no fault | exit 0, 264.3 s |
| Line 2 as written, membership check taken out | exit 1, 270.2 s |
| `vitest run packages/server/test/isolation/inbox.test.ts -t TUI17`, tenant condition taken out | 2 passed |
| Line 1 with the planted readings, before and after | 17 of 60 faults green before, 0 after |
| Line 2 with the stand-in `pnpm`, before and after | 1 of 27 faults green before, 0 after |
| Line 1 repaired, real reading | exit 0 |
| Line 2 repaired, no fault, product code as committed | exit 0, 276.5 s |
| `node autobuild/ab.mjs validate` | no errors, no warnings |
| `git status --short` before this report | only autobuild/plan.json |

`pnpm verify` and `node tools/accept/run.mjs` were not run.

## What was read

- CLAUDE.md, autobuild/RULES.md (rules for reviewers), `git diff HEAD~1 HEAD`
- autobuild/plan.json (step TUI17S20), autobuild/ab.mjs (how the gate runs a check)
- tools/accept/run.mjs, the kpi:k1 and kpi:k2 entries of tools/accept/suites.json, docs/acceptance/suites.json
- tools/kpi/k1.mjs, k1-selftest.mjs, k1.vitest.config.ts, parts of lib.mjs
- packages/server/test/isolation/faults.ts, parts of inbox.test.ts
- packages/server/src/inbox/reply-options.ts, parts of packages/server/src/middleware/session.ts
