# The bundle on the branch of TUI17 (pull request 226), 25 December 2026

For whoever brings pull request 226 to main. The track's own work is closed (`autobuild/archive/TUI17/`).

## The parts, in the order of their merges

| Part | Head | Merge commit |
|---|---|---|
| Track TUI17 (inbox, conversation, meetings screens) | f458b1eac | the base |
| Main, T15K (tax settings) | d4c2ca2bc | 9d3f24494 |
| Keeper's repairs 3 (restore of one tenant) | 8a5ee93c0 | a3b494bc6 |
| Keeper's repairs 2 (K1, K2, self-test faster) | 5bfb1b7f8, then c0a94b01e | c37f7af04, dae047232 |
| Keeper's repairs 6 (the month's AI quota) | 458f41bda | 41b18dd80 |
| Main, chain D's bundle (pull request 189) | 8bd90d915 | the commit that adds this file |

Not in it: the keeper's repairs 7.

Conflicts were in record files only, both sides kept. One join was broken without a conflict: the restore did not know T15K's tables `tax_registrations` and `tax_entity_settings`. Repaired in c37075a6f, dbf084aa4 and ec56f2b4a (`docs/DECISIONS.md`, "TUI17, the bundle").

## What was run, and on which head

| Check | Head | Result |
|---|---|---|
| typecheck, lint, frozen `--reviewed` | ec56f2b4a | 0 |
| `pnpm check`, e2e-gate `--reviewed` | 41b18dd80 | 0 |
| The track's suites | ec56f2b4a | 1,212 of 1,212 |
| The restore's 22 files together | ec56f2b4a | 206 of 206 |
| Repairs 6's own tests, `inbox/ai`, `procedures/audit` | the files of ec56f2b4a | 529 of 529; KINB9 p95 5,527 ms |
| Repairs 2's tests, without the slow standby test | ec56f2b4a | 410 of 410 |
| Browser: the track's 3, two-users 9 | the files of ec56f2b4a | green |
| K1 `--gate`, databases rebuilt | c37075a6f (before repairs 6) | 0 leaks, 3,900 cases, 133 tables, 316 procedures, 69 jobs |
| `pnpm rehearse:tenant-restore` | c37075a6f | ok |
| typecheck, lint, check, frozen, e2e-gate | the merge of 8bd90d915 | 0, before the push |

Review: `autobuild/archive/TUI17/reports/TUI17-bundle.review.md`. The joins up to 41b18dd80 and the repair ec56f2b4a are read and sound.

## What is not proven

- The wide run of repairs 6 (`packages/server/test/ai`, `limits`, `inbox`, `workflows`, `knowledge` whole) hit a limit of 500 seconds here and gave no result. GitHub's run on the head must show it.
- No test makes two real restores of one tenant with a tax registration removed between them.
- When this file was pushed, K1, the restore's suites, the rehearsal and the reviewer had not yet seen the merge of 8bd90d915. They were started right after; the result goes to chain C's session, and into this file if another push is needed.
- No whole `pnpm verify` ran here, and neither K2 nor the self-test's KPI.
