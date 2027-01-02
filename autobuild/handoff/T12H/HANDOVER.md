# Hand-over of track T12H (2 January 2027, 05:50 UTC)

Chain E's session (01LiNex2PjHXpvggELkkWZx1) rests with it (order 1343); **chain F goes on from here** (order 1609): T12HS13 first, then T12HS10 if it claims it. Branch `claude/final-build-t12h-e`, draft pull request 390 (only for whole runs; base `claude/final-build-bundle-18-a`, contained here). No check-in, no agent and no local run is left.

## State

- **20 of 34 steps are closed by the run**, T12HS01 to T12HS09b; **T12HS15c and T12HS16a**, built and reviewed beside the run, are joined (`ab.mjs` still shows them open; their briefs say what the run does when it reaches them).
- **T12HS09b:** closing commit `3691439d8f`, main's repair of the `pg_restore` locks after it (c9c64a68a2, 965e70c05d, cherry-picked); the whole GitHub run of both is green in every job at the first try (53256771821 on 71db630816); the line stands in `autobuild/GITHUB_VERIFY.md`, so the gate of the next step is open.
- **Built, reviewed, NOT joined: T12HS15b**, `2e0b79ec46f5e668156b117bd2b554f6144eccf8` on `claude/final-build-t12h-e-2` (board order 1590). Join it first; the one conflict is `autobuild/FABLE_OWED.md` (both sides whole).
- **Main 5a021f0f7d** is merged and reviewed (`autobuild/reports/T12HmergeMain10.md`, `.review.md`). Not merged: everything since, 95b113c9f6 at the time of writing.
- The plan (34 steps) and the briefs are right for this head. The run is paused, nothing is issued.

## Next commands

1. On a copy of the branch: the copy's name into `"branch"`, your session's link into `"commit_trailer"` of `autobuild/plan.json`; commit. (The same session on the same branch: skip this.)
2. `pg_ctlcluster 16 main start`, `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`, then `--target test`, `--target split`, one after another.
3. `node autobuild/ab.mjs takeover --lean`, own check-in and `watchdog <id>`.
4. `git merge --no-ff 2e0b79ec46` (T12HS15b). Its reviewer's points for the next reader: two exports outside its list (`tellUnsafeOps` in `packages/db/src/index.ts`, `UNSAFE_TTL_MS` in `packages/server-admin/src/index.ts`) and sample rights
   in three ops-role tests (SELECT and DELETE in place of TRUNCATE and REFERENCES, which are refused now).
5. Push one commit without `[skip ci]`: the whole run that proves T12HS15b; then `replan`, `resume`, `next`: T12HS10.

## For chain F: T12HS13, then T12HS10

- **Who runs the run.** Only one session may drive `ab.mjs`. Going on alone with the whole track: a copy of this branch and steps 1 to 5 above. Only beside it (T12HS13 alone): as with T12HS15b, from the brief and its checks in `plan.json`, without `ab.mjs`.
- **T12HS13** needs nothing but this head. In the run it stands after T12HS12 in the plan; built earlier, it is joined, and the run confirms it when it gets there.
- **T12HS10** ("one-off upgrades run through the rollout tick; plan and rollbacks as staff tasks"): the brief is `autobuild/steps/T12HS10.md`, whole, with its sections "From the review of T12HS08d" and "The gate since 1 January 2027". What it may change stands under
  "Owns" and, as paths it may not touch, in `protect` of `plan.json`. It brings the three migrations the brief names. To be held:
  - the pattern is `packages/server-admin/src/staff-tasks/` as it stands now: `runStaffTask` for one tenant, `runStaffTasksOf` for several (T12HS08d); the request never opens a tenant, the runner does, by the reach; `perRequest` and the repeat with the header `x-staff-task` as in T12HS08c;
  - `rollouts.rollback` answers `rollout_busy` before it makes or joins any task; two calls at one moment do not both pass;
  - lists of rollouts, health, alerts and candidates leave one-offs out or mark them: today's numbers stay;
  - a request has 30 s on the hosting and a staff task waits at most 8 s in it; 500 tenants in one call are at the edge (T12HS17 makes the audit rows one statement);
  - it does not touch `lifecycle/` and `restore/` (T12HS09b), `procedures/reporting.ts` and the queue reads (T12HS11b).
- **T12HS15b (2e0b79ec46)** is joined before T12HS10's gate, not inside the step: step 4 above.
- **Main** is merged after T12HS10 is closed, as one join with one review (section below); not before T12HS13, which is small.

## The open steps, in the order proposed

1. **T12HS10** (big), then **the join with main** (next section), then 11, 11b, 12, **T12HS13** (needs only T12HS09b: it may be built on a second machine at any time; its files: the end of `lifecycle/export.ts`, a new handler and email in
   `packages/server/src`, one line in `cron.ts`, its two new test files, one case in `isolation/jobs.test.ts`), 14, 15, then 15b, 15c, 16a (confirm only), 16b, 17, 18, 19 and the closing.
2. All others stand on each other; a second machine helps with T12HS13 alone.
3. Time, measured: a build 25 to 170 minutes, the reading review 2 to 6, a short gate 5 to 12, a whole GitHub run about 40.

**The way of a step** (board order 1574): build; an independent reviewer (Opus, high) reads it and changes nothing (`READ.md` in this folder is the task); the builder repairs (SendMessage to the same agent); gate; formal review by the reader
(SendMessage, with the prompt `ab.mjs` prints); gate; push. Then one whole green GitHub run on the closing commit, its line in `autobuild/GITHUB_VERIFY.md`; the next step is built meanwhile, its gate stays shut until the line is there.
Runs that the gate of a build starts are cancelled (`gh api -X POST repos/abdes77/system_infra/actions/runs/<id>/cancel`); pull requests of the lane go first; a known chance red gets one `rerun-failed-jobs`.
The `--reviewed` checks (`tools/checks/frozen.mjs`, `tools/checks/e2e-gate.mjs`) run here, GitHub runs them for base `main` only.

## The join with main (after T12HS10, 95b113c9f6 or newer, one review)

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

- Reviews on Opus since order 1420; every one is a line in `autobuild/FABLE_OWED.md` (merge 10, T12HS08c, 08d, 09a, 09b, 15c, 16a; 15b's line comes with its join). Done on Fable: the owed merges 2 to 7, merges 8 and 9, the repairs after 8, T12HS08b.
- New step T12HS11b (the queue reads and `reporting.status` leave the request); T12HS12 is the guard and its test alone.
- T12HS10 must refuse a second `rollouts.rollback` before it makes or joins a task (its brief, from T12HS08d's review).
- For the release, T12HS17's `Deploy:` line: the admin project and the staff worker get this release together (T12HS09b: an older process that takes the first slice of a new export writes no row in the customer's log; older processes know neither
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
