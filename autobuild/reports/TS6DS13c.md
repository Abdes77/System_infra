STATUS: DONE

# TS6DS13c: the track's own acceptance suites, outside the full run

Part 3 of 3 of step TS6DS13c, on 31 December 2026 (UTC), on a8ca83b199. The reports of 13a and 13b are there, both `STATUS: DONE`. The full verify
has not been run on this tree: the coordinator runs it, adds its line here and the times of the copy tests in it to the table below.

## Built

- `pnpm accept:moves [--only <ids>]` (`tools/accept/moves.mjs`): the suites `copy`, `hosting-move` and `move-kpi`, one after the other, written to
  `docs/acceptance/moves.json`. Exit 1 when one fails, is cut off or is missing; the suites after it still run.
- A suite of tests needs a count of passed tests in Vitest's summary and none failed or skipped, and every path it names must exist: Vitest leaves out a
  path that matches no file without a word.
- `autobuild/kpi.json` is copied to `.tmp/` before `move-kpi` and put back after it, also after a failure, a cut-off, SIGINT, SIGTERM or SIGHUP. After a
  SIGKILL the copy stays, and the next run refuses to overwrite it and says how to put it back.
- `tools/accept/test/moves.test.ts` (22 tests), the script in `package.json`, two lines in `docs/DECISIONS.md`.

**These suites are not in the acceptance run yet** (order 764).

## The suites

| Suite | Measured | Timeout | Factor | Passed |
| --- | --- | --- | --- | --- |
| `copy` | 138.9 s | 480 s | 3.5 | 790 tests |
| `hosting-move` | 60.2 s | 300 s | 5.0 | 259 tests |
| `move-kpi` | 224.9 s | 600 s | 2.7 | KDB5 0 differing of 904,052 rows, 2,315 stored writes, 0 lost; KDB6 3 s of at most 60 s; KDB7 0 failed of 5,092 |

`pnpm accept:moves` ran all three once, exit 0. `hosting-move` had a limit of 900 s then (59.5 s); I lowered it to 300 s and ran that suite again with
`--only hosting-move`, which kept the other two entries.

## The copy tests: measured again, no further split

There is no `.tmp/verify/vitest.json` here, so **no time below is from a full verify**. "Alone" is `pnpm test packages/db/test/copy` (739 tests). "Beside others" is one
run with ten paths (142 files, 5,043 tests, 240 s), the nearest I have to a verify. "Unsplit" is today's code with `sharesOfTables` answering one share, three
files alone; `kit.ts` was put back after it, and `git diff` shows nothing under `packages/`.

Milliseconds, one number per share, the case's own hooks counted:

| Case over every table (split in TS6DS11a) | Shares | Unsplit | Alone | Beside others | In a full verify |
| --- | --- | --- | --- | --- | --- |
| `runner`, the copy beside writes | 4 | 4,271 | 2,050 / 1,658 / 1,874 / 1,643 | 2,250 / 2,987 / 2,944 / 1,548 | coordinator |
| `runner`, cut in the bulk copy | 4 | 2,885 | 1,687 / 1,634 / 1,700 / 1,716 | 1,872 / 1,640 / 1,839 / 1,829 | coordinator |
| `window`, waits for an open write | 3 | 2,612 | 1,668 / 1,480 / 1,348 | 1,537 / 1,479 / 1,329 | coordinator |
| `clean`, abort of a move back | 3 | 2,538 | 1,634 / 1,737 / 1,588 | 1,606 / 1,703 / 1,613 | coordinator |
| `clean`, the cleaning begins | 2 | 1,666 | 1,729 / 1,725 | 1,675 / 1,673 | coordinator |
| `clean`, abort from `scheduled` | 2 | 796 | 690 / 606 | 670 / 655 | coordinator |
| `clean`, abort from `copying` | 2 | 1,726 | 1,295 / 1,266 | 1,424 / 1,959 | coordinator |
| `clean`, abort from `ready` | 2 | 1,682 | 1,304 / 1,283 | 1,776 / 1,832 | coordinator |
| `clean`, abort from `read_only` | 2 | 1,491 | 1,161 / 1,197 | 1,339 / 1,181 | coordinator |
| `clean`, abort from `verifying` | 2 | 1,420 | 1,025 / 1,014 | 1,171 / 1,084 | coordinator |

- Cases over every table that are not split, alone: `engine` "is the same on both sides after the rounds" 1,455, `purge` "empties every table" 1,418, `verify` "in every
  copied table at once" 1,383, and "have no bucket that differs" 790; those of `bulk`, `catchup`, `plan` and `preflight` 533 at most.
- None of these cases took over 3 s, so nothing was split. The machine is faster today than in the times of TS6DS11a, so do not compare the two reports' numbers.
- **Over 3 s beside others: three cases of `archive-beside-move.test.ts`** (3,759, 3,719 and 3,358 ms; at most 2.2 s alone, 2.5 s in the last run). They plant a few audit rows,
  not every table, so `sharesOfTables` cannot split them, and I left them. Watch them in the full verify.
- **Hooks are counted.** A trial case with 700 ms in a nested `beforeEach`, 200 ms of its own and 100 ms in an `afterEach` was reported as 1,003 ms (the file was removed).
- **Nothing was lost.** This step changes no file of `packages/`. `sharesOfTables` asserts that the shares together are the whole list: 159 copied tables, in shares of 80 + 79, 3 x 53
  and 40 + 40 + 39 + 40. TS6DS11a names the assertions that read differently since its split.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| The suites pass | `pnpm accept:moves` | exit 0; three entries `pass`, all after the commit `TS6DS13c: 13b built` (14:54:37) |
| Red, cut off, missing: non-zero, never `pass` | `pnpm test ... tools/accept` (last row but one) | the cases "a red suite", "a suite that is cut off at its limit", "a missing suite" (its script; one of its files) |
| The full reading of 13b stays | `sha256sum autobuild/kpi.json` | the same before and after every run (`13d1e563...`), no `git diff` |
| `tools/accept/suites.json` unchanged | `git diff --stat HEAD` on it and on `docs/acceptance/suites.json` | empty; `accept.test.ts` is unchanged and passes |
| Copy tests | `pnpm test packages/db/test/copy` | exit 0, 24 files, 739 tests |
| Every factor at least 1.5 | table above | lowest 2.7; `moves.test.ts` compares the limits with the recorded times |
| Static checks, at the same time | `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0, 0, 0 |
| Copy tests and the tests of reviewed lists, one run | `pnpm test packages/db/test/copy packages/db/test/write-path packages/db/test/contract packages/server-admin/test/coverage.test.ts packages/i18n tools/checks tools/test tools/accept` | exit 0, 77 files, 3,401 tests, none over 3 s |
| No process left | `ps -ef \| grep -c "[v]itest"` | 0 |

**A real cut-off, tried once:** `move-kpi` with a limit of 100 s was stopped in the bulk copy. Exit 1, result `fail`; `kpi:move` put its three databases back in 2.5 s (migrated, no tenant), and
`autobuild/kpi.json` was the same. Not tried with the real command: a signal to `accept:moves` itself (a test with small suites covers the stop), and a cut-off inside the read-only window.

Deviations:
- `tools/accept/run.mjs`, outside "Owns": `runCommand` takes `graceMs` and an AbortSignal. Its fixed 5 s between SIGTERM and SIGKILL is about what `kpi:move` needs to put its databases back, and
  a stopped run has to end its suite first. The default stays 5 s, so `accept:run` waits as before. One more change there: the SIGKILL timer is cleared once the command has ended.
- "Before" in the table is measured today without the split. TS6DS11a recorded only the slowest case of each file.
- Rule 14: nothing was searched for; the command is small glue around `run.mjs`.

Skipped: none.

## The full verify, run by GitHub

Verify: exit 0

Order 1031: every job green on the pushed head of the draft pull request 344, commit e71595a278, run 53007679513 of 31 December 2026 (17:22 to 18:18 UTC): static
(typecheck, lint, check), the eight test shards (3,844 test files passed, 175,052 tests, none failed), three browser jobs, second factor. It ran on that commit merged with main
833fdb67bb. Two runs before it were red, each repaired at its cause: run 52992295527 on one case (no staff text for two codes of this track, `baa2caeceb`), run
53006019008 on a type in `tools/perf/seed.ts`, which main began to check that hour (`e71595a278`, types only).

**The copy tests in this run** (vitest's lines in the shards' logs, 382 cases): none over every table over 4 s. Slowest: `runner`, the copy beside writes 3,851 / 3,443 / 3,098 / 3,069 ms,
an online step half done 3,604, cut in the bulk copy 3,097 / 3,014 / 2,995 / 2,850; `json-values` 3,143; `archive-beside-move` 2,777 at most; `engine` 2,330; `clean` 2,275 at most.
Everything else is faster. The rows of the table that read "coordinator" are these.
