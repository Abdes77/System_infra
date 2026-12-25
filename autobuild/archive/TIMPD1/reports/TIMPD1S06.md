STATUS: DONE

# TIMPD1S06 · Acceptance and documents

Added the section `## Final build, track TIMPD1` to `docs/BUILD_REPORT.md`, one `TIMPD1S06` row each for KIMP50 and KIMP51 in `docs/KPI_LOG.md`, and two `- TIMPD1S06:` lines in `docs/DECISIONS.md`. `docs/acceptance/suites.json` is as `pnpm accept:run` wrote it. No code or test changed.

KIMP50: target met (pure half). Seed 40: 2,743 of 2,743 certain pairs found; seed 50: 2,766 rows with one record, 0 wrong (books of 5,000 rows and 5,000 records).

KIMP51: target met. 10,000 histories (seed 51): losses 0, unexplained 0; takes 19,878, asks 13,945, takes by a decision 1,221, refilled 1,923. Refilled means: a person emptied the field, its base is not known, and the source filled it again (line 8 of D5, the one exemption; 27 of them after a decision for the value here).

Q40.614: 1,178 ms of CPU (wall 1,119 ms), best of 3, with nothing heavy beside it; in the full verify 1,353 ms (wall 1,298 ms). Limit 2,000 ms. Keys: 100,000 e-mail addresses 48 ms, 100,000 telephone numbers 1,264 ms.

The tests print no KIMP50 or KIMP51 numbers, so they were read with a throw-away script under `.tmp/timpd1/` that calls the track's own `matchBook` and `playHistories`.

Verify: exit 0

Verify time: 1781 s, 1468 files (1442 passed, 26 skipped), 52469 tests (52421 passed, 48 skipped). One full run to its end. A run started before a usage-limit pause was cut off without an exit code (the container slept) and was started again from the beginning; it is not counted as a red run.

## Done when

- Documents: the plan's checks for the sections and lines, the two KPI rows (`node tools/checks/kpi-log.mjs KIMP50` and `KIMP51`: "row for ..." ok) and "no line removed" (`git diff --numstat`): exit 0.
- `pnpm test packages/server/test/intake/decide`: 9 files, 531 tests passed. The plan's count per title without a database: "531 tests passed without a database", exit 0. Type check of the test folder: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; the same phases passed inside the full verify, which ran after the documents were written (only the verify row of BUILD_REPORT was filled in afterwards).
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: exit 0 (`check:selftest` 43.9 s, `frozen:reviewed` 1.1 s, `e2e-gate:reviewed` pass), after `git fetch -q --unshallow origin` (the clone was shallow).
- Full `pnpm verify` with the commands of contract C1: exit 0; `.tmp/timpd1/verify-TIMPD1S06.json` and `.exit` are there, and the plan's check of the copy exits 0.

Deploy: nothing

Deleted files: none

For the chain session:

- D3's table needs lines for: a web address with a query, or with a page after its `#`, has no key; a telephone number with an extension has none. A plain fragment (`team#anna`) and a user (`anna@example.com`) are still left out of a web address, so two people can share a key.
- D5: a required field that was empty at the source and is filled again asks (C7.7). Line 8 fills a field again after a decision `here` when the base is lost. After an `ask`, typing the old value here lets the next run take the source's without asking.
- D13: its text lists `many_questions` among the reasons asked by the job, while contract C4 and the code give it to `judgeRun`. Many small objects, each wholly changed or new, are not stopped.
- TIMPD2: reordering the options of a `multiChoice` field changes its hash; see the BUILD_REPORT section.
- One red run in TIMPD1S03 was `packages/server/test/isolation/oauth.test.ts` (TOAU attack 10); it passed alone and later, its cause was not looked for, and it is a tenant isolation test.
- `origin/main` is at 1071cf86; this step merged nothing.

Ready message:
TIMPD1: steps S01, S01b, S02-S06 done; none blocked or skipped.
KIMP50 (pure half) 2,743/2,743, 0 wrong; KIMP51 10,000 histories, 0 losses, 0 unexplained; Q40.614 1,178 ms (limit 2,000).
Not verified: the closing verify, pnpm test:e2e (not run by this track), GitHub's checks; KIMP50 over real records (TIMPD2).
pnpm verify: exit 0 (1781 s, one full run in TIMPD1S06).
Deploy: nothing. Deleted files against origin/main: none.

Deviations: none.

Skipped: none.
