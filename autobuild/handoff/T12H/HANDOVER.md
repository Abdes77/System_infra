# Hand-over of track T12H (1 January 2027, 06:10 UTC)

Chain E builds it: branch `claude/final-build-t12h-e`, session 01LiNex2PjHXpvggELkkWZx1 (its chain session: 01LiNex3EWvEKm6pVDSwp3dq).
Pull request 281 is the old draft of this track; the new one is opened for the first whole GitHub run. **18 of 34 steps are done**, T12HS01 to T12HS08d.

## State

- Main 2efc83bb8f is merged, reviewed on Fable and repaired (`autobuild/reports/T12HmergeMain8.md`, `.review.md`, `T12Hrepair8.md`, `.review.md`). Whole `pnpm verify` exit 0 on 55f20eaebf (5,442 s).
- The Fable reviews owed for the five merges before it are done: `autobuild/reports/T12HmergesOwed.review.md`.
- T12HS08b: closed, both gates green. Its whole run is owed together with T12HS08c and T12HS08d (`autobuild/GITHUB_VERIFY.md`, order 1263).
- Main 4321c84b0e and ebd0f9b280 are merged (c2869d855c, 4b9ce65c83) and repaired (3e5b39cf11, `autobuild/reports/T12HmergeMain9.md`). Its independent review on Fable
  (`T12HmergeMain9.review.md`) is done: approved. The run goes on with T12HS08c.
- T12HS08c: closed, both gates green; its review ran on Opus and is owed on Fable (`autobuild/FABLE_OWED.md`), as every review from now on while Fable stands near 70 percent (order 1420).
- `autobuild/ab.mjs` holds the keeper's short gate after a review (order 1469, cherry-picked 59ac544988).
- Main 5a021f0f7d is merged, repaired and reviewed (8372ec6540, a2930e671e, a1b434b9e0; `autobuild/reports/T12HmergeMain10.md`, `.review.md`; owed on Fable).
- The plan has shared gates (orders 1214, 1454): T12HS08d with 09a; 11, 11b and 12; 13 with 14; 15 with 15b. T12HS08d is closed. **Under way:** the whole run for T12HS08b, 08c and 08d on GitHub, in the track's own draft pull request (base `claude/final-build-bundle-18-a`, whose head is contained here: a draft against main cannot run while it conflicts). Green: three lines in `autobuild/GITHUB_VERIFY.md`, then the gate of T12HS09a opens.
- The next join: main a068347301 (bundle 7) or newer, between two steps. **The restore rule:** our 4583 runs behind main's 3817 (TWS8, `site_entries`) and 3818 (TWS3, `tenant.site_consents`) and would take their tables out again.
  The join that brings one of them makes the rule once more from the newest body, with `staff_reach.staff_role()`, as tenant 4588 (4589 for a later one), and adds it to the lists of T12HS17.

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
- A gate takes 77 to 86 minutes: repeat `gate --wait 540` in the background until it is no longer `running`.

## Open findings

- Chain F builds on `claude/final-build-t12h-e-2` (order 1471): T12HS15c is joined (1757c3f619); T12HS16a is being built there, join it between two steps. `ab.mjs` still shows T12HS15c as open: the brief says what the run does when it reaches it.
- KWS20 (`pnpm kpi:payments`) cannot run: T12HS17 repairs it.
- `packages/server-admin/test/lifecycle/stack.slow.test.ts`: known reds, T12HS17.
- `packages/server/test/auth/signin-second-factor.test.ts`, "an altered, expired, foreign-keyed or malformed value reads as none": red once in the gate of T12HS08b, green in the repeat; the file is main's.
- T12H-F2 (`startFundsPort` in the staff worker): T12HS08c. T12HS19 renumbers F1 and F2 to F7 and F8.
- When T12HS08d is closed: tell the chain session which steps of T12I touch nothing that is still changed here.
- Never tried: the hosted staff API's call of its own cron route between two real functions (T12HS07a); T12HS19 puts it on the list for the first release.

## For T12I (board 1395, from TWS8)

To erase a person: hold the record, call `eraseSitePerson` **before** the record is emptied or deleted, repeat the whole change on the code `entries_moved`, and call it once more after the commit
(head of `packages/server/src/sites/entries/erase.ts`).
