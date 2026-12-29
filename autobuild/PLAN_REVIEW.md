# Review of the plan of track TPREP1

One round, 29 December 2026: three critics that did not write the plan. Each finding was checked against the code at 4117a9995 before it was applied. "Settled" is a decision of the track session. The plan now has 22 steps (S07b and S11a are new).

## Critic 1: completeness and architecture

| # | Finding | Answer |
| --- | --- | --- |
| 1 | An old `base` can match an answer given after a restore | right (`versions.ts` says it of fixed keys; `record-version.test.ts` wants a line for `checklist_answers`). Settled: an answer takes its version from its checklist's row, which the restore raises. S02 owns the `HARMLESS_KEYS` line with that reason, S05 the rule and three restore cases |
| 2 | `REMOVALS` is added too early | right: the last test of `record-version.test.ts` compares it with literal `delete from tenant.…`. Moved to S06, the test is in the gates of S06 and S09 |
| 3 | "30 days after the last record went" is not what the job does | right; applied: `recordsGone` answers the time of deletion, the job removes only 30 days after the latest one; both cases are tests of S09, S10b uses the same |
| 4 | A second frozen clause (records.md 1.8) is broken | right (line 65); S07 changes 1.8 and 6.8 with one record, S17 names both |
| 5 | Unlocked reports survive an erasure | right; settled: `removeChecklistRows` (S06) takes them, so erase, removal by age, removed draft and the restore hook do; a job that finishes later stores nothing (S11, tests before, during and after) |
| 6 | `print_outputs` cannot take a third source as assumed | right (`page_id` not null, `z.enum` in `contract/print.ts`, `refuseTooMany`). Settled as rows of their own: `checklist_reports`, migration 5008, made in S02 so that S06 and S09 know it; nothing of `print.*` changes and all of it is protected in S11 |
| 7 | A stored report can show a record's title; `export` | right; no title, type or link of any record on any report, test with two readers who share none. permissions.md 3.11 demands `export` for a server PDF and for giving it again, so both procedures ask it (the design says read): `Decision:` line |
| 8 | The order of locks leaves out the record's row | right (`rights.ts` `for key share`, `write.ts` `for update`). Settled: records by type and id, then checklists by id, then files; in the common page, with `mayWrite` on the transaction's own handle; test in S06 |
| 9 | A second erasure of an address is forgotten | right; `at` is part of the key of `preparation_erasures`, so the table stays insert-only; test in S10 |
| 10 | Starting a template that is not offered | right (Q50.104); `not_offered` for a template by id or origin, an exact version stays allowed; test in S04 |
| 11 | A photo the virus check refused counts | right; `incomplete` leaves out refused ones (S01), `lockChecklist` asks again under the lock (S06) |
| 12 | `claimable` in `inbox/media.ts` repeats the claim | right (line 316); S07 owns it with a test |
| 13 | S09 does not own `assistant/index.ts` and `NEVER_REACTS` | right; owned, and the reviewer judges the line by name |
| 14 | `test/restore/after-restore.test.ts` does not exist and nobody owns it | **the reason is wrong**: the file exists and is another track's (record versions after a restore). The point is right: our proof was missing on a green check. New file `checklists-after-restore.test.ts`, owned by S10b, in its gate and in `TESTS`; the old one is protected there. The helper also refuses a path without a test |

## Critic 2: step design

| # | Finding | Answer |
| --- | --- | --- |
| 1 | `test:e2e` is stopped at 2,400 s, and the floor check fails with it | right (`docs/acceptance/suites.json`, 25 December). Applied: three parts one after another, `e2e-sum` (every listed test passed, 0 failed, flaky, skipped or left out, at least 217 and ours), floor without the entry of `test:e2e`; the parts also run in S15. No limit or floor lowered |
| 2 | `Verify: exit 0` passes without a run | right. Applied: `verify <step>` keeps log and JSON report, `report` asks exit 0 in the log's last line, the same seconds in the report, a green JSON from after the start, and an unchanged hash of the code until the review is written. The least number of files is 99 % of the count baseline (3,318), not 1,300 |
| 3 | Answer versions after a restore | as critic 1, finding 1 |
| 4 | The report through `print_outputs`; `buildDocument` is in `@erp/print/html` | right; own rows instead (critic 1, finding 6); the import path is corrected |
| 5 | S07 and S11 are two steps each | applied: S07 files and clauses, S07b photos; S11a small pictures, S11 report. Only S07 is owed on Fable |
| 6 | "Done when" of S11 and S04 | applied: one bullet for photos set aside, refused, unchecked, unreadable and `no_photos_here`; the filler is judged by `access.ts` in S04 and through `.save` in S05 |
| 7 | `origin/main` is not in this checkout | right; the helper's `base` answers the last `main` merged in, else the start commit, without `origin/main`; used in S15, S16b and S17 |
| 8 | S16 forbids code but does not protect it | applied: all product paths and `tools` protected; `acceptance.test.ts` moved to S15, so S16 adds no test and no count baseline |
| 9 | Gaps in `protect` and in the code the proof covers | applied: all of `tools` but `tools/accept/suites.json`, the configurations and the lock file |
| 10 | A missing Fable line cannot be repaired in S16b | applied: S16 checks and adds it, S16b confirms |
| 11 | The `docs` check can be met without the work | applied: it reads the track's own sections, asks a least length, and in S16b no `reading:` mark may be left |
| 12 | `gallery.test.ts` compares the feature list | right (line 86); owned and in the gate of S12b; `e2e/signin.spec.ts` in S14 |
| 13 | `depends_on` is one line | applied with the real dependencies; the steps are still built one at a time in this tree (settled) |
| 14 | Files that must change are protected or only read | applied: S09 owns them; S12 and S07 report `BLOCKED` with the clause when a contract test would need a change |

## Critic 3: model, effort, cost and run time

| # | Finding | Answer |
| --- | --- | --- |
| 1 | A retry can climb to Fable | right (`ladder`, `reviewer`); settled: haiku, sonnet, opus and 3 attempts |
| 2 | Browser suite and floor | as critic 2, finding 1 |
| 3 | S01 on a dearer model than the table gives | applied: sonnet, medium, opus review; how an option key keeps its meaning is decided in the brief |
| 4 | S08 the same | applied |
| 5 | The whole-track review is done twice | applied: S17's reviewer judges only that step's own diff and the table of attacks |
| 6 | KPREP11 has no sample size | applied: 1 round to warm up, 7 rounds, 100 requests a page and side, the median of the ratios |
| 7 | KPREP1 is longer than needed | applied as settled: 2,000 histories stay; 300 timed saves only when three blocks agree (same side of 300 ms, at most 1.2 times apart), else 1,000; plants at most 100 histories |
| 8 | No full verify in S01, S08 and S16 | **rejected** (settled): every build step keeps its own full run to its end |
| 9 | S08 waits for S11 without need | the dependency is dropped; no worktree beside it (settled) |
| 10 | Tests and static phases in turn | applied: `both` runs the tests beside one lane of typecheck, lint, check and the step's small checks, prints every exit code and fails when one fails. K2 in S16b runs beside that lane too. Everything that measures time, browser suites and a second vitest run stay alone |
| 11 | S15's gate runs isolation and matrix twice | settled: both stay; the order is prune, K1, K2, then the tests |
| 12 | Checks that `--only check` already runs | **rejected** (settled): they stay, in the lane of `both` |
| 13 | Builds and browser starts done twice | applied: one `pnpm test:e2e` per step; "before" from the previous report only when made at the same commit |
| 14 | S10b is owed on Fable without a rule | right (COORDINATION section 13); dropped; S10's line names its commits, S17's line covers the track |

`ab.mjs` guards only the briefs (`.md`) by itself, so every step also protects `autobuild/steps/tprep1-checks.mjs`, which the gates rest on.

The helper's failure cases were tried once in a copy: missing log, log that did not end, red log, code changed since the run, red JSON, JSON older than the run, part of the tests, a missing report line, tests red, static side red, a path without a test, a timed command in `both`, a missing or flaky browser part. Each exits 1; the good cases exit 0. `both` also ran once in the real checkout (tests of `packages/units`, typecheck, lint, check): exit 0. `verify`, `prune` and `e2e` with the real suites were not run.
