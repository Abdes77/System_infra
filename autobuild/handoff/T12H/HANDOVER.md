# Hand-over of track T12H (2 January 2027, 00:20 UTC)

Chain E builds it: branch `claude/final-build-t12h-e`, session 01LiNex2PjHXpvggELkkWZx1 (its chain session: 01LiNex3EWvEKm6pVDSwp3dq).
Pull request 281 is the old draft of this track; the new one is opened for the first whole GitHub run. State below.

## State

- **19 of 34 steps are closed by the run**, T12HS01 to T12HS09a. T12HS15c (1757c3f619) and T12HS16a (5542712fcc), built and reviewed beside the run on chain F's machine, are joined; `ab.mjs` still shows them
  as open, and their briefs say what the run does when it reaches them. T12HS15b is being built there too (`claude/final-build-t12h-e-2`, from 5542712fcc): join it between two steps.
- Main 5a021f0f7d is merged and reviewed (`autobuild/reports/T12HmergeMain10.md`). **The next join comes after T12HS10:** a87690a442 or newer (TWS12, TOF2, TAB3, TUI26 and others), with one review. **The restore rule:** our tenant 4583 runs behind
  main's 3817 (TWS8, `site_entries`) and 3818 (TWS3, `tenant.site_consents`) and would take their tables out again. The join that brings one of them makes the rule once more from the newest body, with
  `staff_reach.staff_role()`, as tenant 4588 (4589 for a later one), and adds it to the lists of T12HS17.
- **The way of a step since order 1574:** build; an independent reviewer (Opus, high) reads it without a change; the builder repairs; gate (own checks, typecheck, lint, check, minutes only); review; gate; push. Then one whole
  GitHub run on the closing commit, in the track's draft pull request 390; green: its line in `autobuild/GITHUB_VERIFY.md`. The next step is built meanwhile; its gate stays shut until the line is there. Runs the gate of a build starts are cancelled;
  pull requests of the lane go first. Every review is owed on Fable (`autobuild/FABLE_OWED.md`).
- **Under way:** the whole run on the head that closes T12HS09a with T12HS16a joined; T12HS09b is being built.

## Next commands

1. On a copy of the branch: the copy's name into `"branch"`, your session's link into `"commit_trailer"` of `autobuild/plan.json`; commit.
2. `pg_ctlcluster 16 main start`, `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`, then `--target test`, `--target split`, one after another.
3. `node autobuild/ab.mjs takeover --lean`, own check-in and `watchdog <id>`, `resume`, `next`.

## A second machine (answer to the chain session, 1 January)

Two steps can be built beside the line, on one branch from the head of this one, one after the other: **T12HS15c, then T12HS16a.** No other open step before T12HS16b
owns their files; both forbid migrations. Not `ab.mjs` on a copy of `state.json`: build from the briefs and the checks in `plan.json`, each with its Fable review; the line joins the branch between two steps
and lets its own gate pass them. All other open steps stand on each other.

## Traps

- **The plan and the briefs** change only while the run is paused and nothing is issued: `pause` before the gate of a review, then `replan`, `resume`, `next`.
- A merge of main inside an open step is allowed since the repaired `ab.mjs` (order 1216); between two steps is still simpler, and the review's printed diff range then holds main too: name the step's own ranges to the reviewer.
- After each merge our `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` are there and `git diff --no-renames --stat <merged main> -- autobuild/archive` prints nothing.
- **Never run a test from a second worktree:** its migrations stay in the shared test databases. Repair, with no test running: drop `erp_test`, `erp_multi_*`, `erp_moved_*`, then `pnpm db:setup`, `pnpm db:migrate --target test`.
- A push without `[skip ci]` in its newest commit starts a GitHub run once a pull request is open (order 1031: one run per track).
- **The whole `pnpm verify` takes more than two hours here** (about 4,440 test files), longer than a background command may run: `node tools/verify.mjs --only typecheck|lint|check`, then `--only test --shard 1/2` and `2/2`, as GitHub splits it, on one commit.

## Open findings

- KWS20 (`pnpm kpi:payments`) cannot run: T12HS17 repairs it.
- `packages/server-admin/test/lifecycle/stack.slow.test.ts`: known reds, T12HS17.
- `packages/server/test/auth/signin-second-factor.test.ts`, "an altered, expired, foreign-keyed or malformed value reads as none": red once in the gate of T12HS08b, green in the repeat; the file is main's.
- T12H-F2 (`startFundsPort` in the staff worker): T12HS08c. T12HS19 renumbers F1 and F2 to F7 and F8.
- When T12HS08d is closed: tell the chain session which steps of T12I touch nothing that is still changed here.
- Never tried: the hosted staff API's call of its own cron route between two real functions (T12HS07a); T12HS19 puts it on the list for the first release.

## For T12I (board 1395, from TWS8)

To erase a person: hold the record, call `eraseSitePerson` **before** the record is emptied or deleted, repeat the whole change on the code `entries_moved`, and call it once more after the commit
(head of `packages/server/src/sites/entries/erase.ts`).
