# Hand-over of track T12H (2 January 2027, 10:10 UTC)

Chain E's session 01LiNex2PjHXpvggELkkWZx1 builds on (woken again at 06:34 UTC); nobody else takes the run over while the board says so. Branch `claude/final-build-t12h-e`, draft pull request 390 (only for whole
runs; base `claude/final-build-bundle-18-a`, contained here).

## State

- **21 of 34 steps are closed by the run**, T12HS01 to T12HS10 (closing commit of T12HS10: 3a4d24723b). Built and reviewed beside it and **joined**: T12HS13 (a39d39838c), T12HS15b (2e0b79ec46), T12HS15c, T12HS16a; `ab.mjs` still shows
  these four open, and the run confirms them when it reaches them (T12HS15c and T12HS16a have the text for it in their briefs; for 13 and 15b the same holds).
- **The whole GitHub run** for T12HS10, 13 and 15b goes on the commit that brings this hand-over; green: three lines in `autobuild/GITHUB_VERIFY.md`.
- **Main 5a021f0f7d** is merged and reviewed (`autobuild/reports/T12HmergeMain10.md`, `.review.md`). Not merged: everything since, 9b0cbaafe0 at the time of writing. **The join with main is the next piece of work.**
- The plan and the briefs are right for this head. The run is paused, nothing is issued.

## Next commands

1. On a copy of the branch: the copy's name into `"branch"`, your session's link into `"commit_trailer"` of `autobuild/plan.json`; commit. (The same session on the same branch: skip this.)
2. `pg_ctlcluster 16 main start`, `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`, then `--target test`, `--target split`, one after another.
3. `node autobuild/ab.mjs takeover --lean`, own check-in and `watchdog <id>`.
4. `resume`, `next`: the open step.

## The open steps, in the order proposed

1. **The join with main** (below), then 11, 11b, 12, 13 (confirm only), 14, 15, then 15b, 15c, 16a (confirm only), 16b, 17, 18, 19 and the closing.
2. All of them stand on each other: a second machine does not help any more.
3. Time, measured: a build 25 to 170 minutes, the reading review 2 to 6, a short gate 5 to 12, a whole GitHub run about 40.

**The way of a step** (board order 1574): build; an independent reviewer (Opus, high) reads it and changes nothing (`READ.md` in this folder is the task); the builder repairs (SendMessage to the same agent); gate; formal review by the reader
(SendMessage, with the prompt `ab.mjs` prints); gate; push. Then one whole green GitHub run on the closing commit, its line in `autobuild/GITHUB_VERIFY.md`; the next step is built meanwhile, its gate stays shut until the line is there.
Runs that the gate of a build starts are cancelled (`gh api -X POST repos/abdes77/system_infra/actions/runs/<id>/cancel`); pull requests of the lane go first; a known chance red gets one `rerun-failed-jobs`.
The `--reviewed` checks (`tools/checks/frozen.mjs`, `tools/checks/e2e-gate.mjs`) run here, GitHub runs them for base `main` only.

## The join with main (next; 9b0cbaafe0 or newer, one review)

- Write the task after `MERGE.md`, the review after `MERGE-REVIEW.md` (this folder; commits, numbers and what main changed to be brought up to date). The last joins took about 3 hours each with the review.
- **The restore rule.** Our tenant 4583 runs behind main's 3817 (TWS8, `site_entries`) and 3818 (TWS3, `tenant.site_consents`) and would take their tables out again. The join that brings one of them makes `tenant_fn.rule_of_restore` once more from the
  newest body, with `staff_reach.staff_role()` in place of `erp_admin`, as tenant **4588** (4589 for a later one), and adds it to the lists of T12HS17. Used so far: tenant 4580 to 4587 and 4699.
- `packages/db/src/role-safety.ts` changed on both sides (TWS1's repairs, T12HS15b): keep both. `lookAt` and `withoutIdle` take `CheckedKind`; for kind `admin`, `databaseUsedAt` does not count a database in state B that only `erp_ops` used.
- Main repairs on the way in: the stand-in for Stripe in `lifecycle/stack.slow.test.ts` (its 8 reds here: `closingEnds` leaves its hour when the process cannot ask Stripe, a decision of this track and no fault), `ended-cost.test.ts` (platform 6004),
  the locks of `pg_restore` (965e70c05d).
- New tenant tables and new openings as `erp_admin` come with every join (websites, offers, layouts so far): merge 10's report shows what to look for.

## Traps

- **The plan and the briefs** change only while the run is paused and nothing is issued: `pause` before the gate of a review, then `replan`, `resume`, `next`. A new brief has to be `git add`ed.
- After each merge our `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` are there and `git diff --no-renames --stat <merged main> -- autobuild/archive` prints nothing. A step's printed diff range holds a merge that lies in it: name the step's own ranges to the reviewer.
- **Never run a test from a second worktree:** its migrations stay in the shared test databases. Repair, with no test running: drop `erp_test`, `erp_multi_*`, `erp_moved_*`, then `pnpm db:setup`, `pnpm db:migrate --target test`.
- A push without `[skip ci]` in its newest commit starts a whole GitHub run while 390 is open; `ab.mjs` writes no `[skip ci]`.
- The whole `pnpm verify` takes more than two hours here, longer than a background command may run: use GitHub's run, or the phases and `--only test --shard 1/2`, `2/2` of `tools/verify.mjs`.
- Stop hooks ask for a commit while a gate or a builder works: the gate commits; a commit in the middle breaks the run.

## Decisions of this session

- Reviews on Opus since order 1420; every one is a line in `autobuild/FABLE_OWED.md` (merge 10, T12HS08c, 08d, 09a, 09b, 10, 13, 15b, 15c, 16a). Done on Fable: the owed merges 2 to 7, merges 8 and 9, the repairs after 8, T12HS08b.
- New step T12HS11b (the queue reads and `reporting.status` leave the request); T12HS12 is the guard and its test alone.
- For the release, T12HS17's `Deploy:` line: the client side and its worker before the staff side (T12HS13); the admin project and the staff worker get this release together (T12HS09b: an older process that takes the first slice of a new export writes no row in the customer's log; older processes know neither
  `entryDue` nor `cancelDue`); the staff worker needs the hosting variables of the regions it makes workspaces in (T12HS09a); the credential `ops` of registry databases.

## Open findings

- KWS20 (`pnpm kpi:payments`) cannot run: T12HS17 repairs it.
- Main's own, passed on: the focus on the page of the portal's address (`apps/client/src/views/settings/domain-page.tsx:170-173`), a chance red of `e2e/portal/a11y-company.spec.ts:267`.
- T12HS17's brief collects the small open points of T12HS08d, 09a, 15c, 16a and the joins; T12HS19's the documents that are missing (`--revoke`, `--give-back`, `SWITCH_ADMIN_OPS_*`).
- Never tried: the hosted staff API's call of its own cron route between two real functions (T12HS07a); T12HS19 puts it on the list for the first release.
- T12I waits for T12H in main.

## For T12I (board 1395, from TWS8)

To erase a person: hold the record, call `eraseSitePerson` **before** the record is emptied or deleted, repeat the whole change on the code `entries_moved`, and call it once more after the commit
(head of `packages/server/src/sites/entries/erase.ts`).
