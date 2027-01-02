# The build chain: from the MVP to the final version

`autobuild/COORDINATION.md` is the rule between the five chains and wins over this file about
everything they share: who builds a track, how a pull request reaches `main`, the owner's orders,
when the owner is asked, the bar for what is built. This file is the procedure inside a chain:
chain A follows all of it; the other chains follow the parts their own files name.

The work is cut into **tracks** (`autobuild/tracks.json` and `autobuild/tracks/part-<NN>.json`): a
part of `docs/plan/BUILD_ORDER.md`, or one work group of a part where splitting it lets more work
run at the same time. Tracks run **in parallel**, each in a cloud session of its own, on a branch
of its own. One session per chain, the **chain session**, starts the tracks, looks after them and
lands their pull requests.

- If you are the chain session (or were asked to continue the chain): read everything; your
  procedure is "The chain session".
- If you are a track session: read everything except "The chain session".

## What the owner decided

- **Scope:** all the way to the final version: every part of `docs/plan/BUILD_ORDER.md` and the
  parts added later. What chain A builds is under "Scope from 17 December 2026".
- **Delivery:** each finished piece is merged into `main` by the build itself, through the lane.
- **No questions.** Questions are asked once, when a part is planned (`COORDINATION.md` section 9).
  After that an open point is settled by taking the default written in the plan documents and
  writing one line in `docs/DECISIONS.md`. What only the owner can do goes from the track to the
  chain session, which writes it on the board (order 10).
- **Speed:** as many things as possible run in parallel. The build may be paused before the end
  and the version in `main` used as it is, so tracks start in the order that makes `main` most
  useful at any moment (`priority` in the catalog).
- **Keep going** (18 December 2026). Tracks do not pause, and are not moved to new containers, for
  small things. Flaky tests outside the track, timings near a limit and minor review notes go to
  `autobuild/FINDINGS.md` and the step report, and the track goes on; a gate that timed out is
  simply run again. Limits are unchanged.
- **Existing code first** ("Reuse before port" below), and **screens are built with their
  feature** (section "Screens are built with their feature").
- **Frozen contract tests:** standing consent (`docs/DECISIONS.md`, `OWNER:` line D11). A change
  is recorded in `docs/DECISIONS.md` (file, clause, reason) and independently reviewed.
- **Branches:** the chain session works on `claude/final-build`; a track works on
  `claude/final-build-<track id>`. Nothing else is pushed, except through a pull request into
  `main`.
- `docs/REQUIREMENTS.md` wins over every other document; the `OWNER:` lines of
  `docs/DECISIONS.md` come next.

## What never happens

- No deploy, no DNS change, no migration or seed against a hosted database, no paid resource.
  The build touches the repository only. A missing account or key means: build against a
  stand-in, skip the live check, list it in `docs/HUMAN_TODO.md` with the command that runs it.
- No table or column is dropped or renamed. A table is replaced by a new table plus a reviewed
  online step that can be stopped and resumed; the old one stays.
- No test or check is weakened to get a pass (`CLAUDE.md`).
- No write to `.claude/settings.json`.
- A tool call the permission system refuses is not retried in another form.
- Nobody is asked anything.

## Folders

- `autobuild/` on a **track branch** is that track's run: `plan.json`, `state.json`, `steps/`,
  `reports/`, `failed/`, `SPEC.md`, `PLAN_REVIEW.md`. These files exist only on the track's
  branch and only until the track closes; they never reach `main` at these paths.
- `autobuild/archive/<run>/` holds each finished run (`mvp`, then one per track).
  `tools/kpi/lib.mjs` (`isBuilt`) reads every archived run, so a step that was done stays built.
- `autobuild/specs/<track id>/` holds what was prepared for a track before it starts, and is
  deleted when the track closes (step 6 a): `SPEC.md`
  (requirements, KPIs, step outline) and, where the plan was already made, `plan.json`,
  `steps/`, `PLAN_REVIEW.md`. The design of the part is `docs/design/part-<NN>.md`.
- `autobuild/ab.mjs`, `RULES.md`, `ORCHESTRATOR.md`, `PLANNING.md`, `kit/` are the build
  tooling, the same on every branch. A track does not edit them.
- `autobuild/kpi.json` holds the product's KPI readings across all runs.
- `autobuild/audit/` holds the audit of 7 December 2026 (code facts, the frozen clauses each
  work group changes, fresh readings of the suites).
- `autobuild/tracks.json` and `autobuild/tracks/part-<NN>.json` are the catalog of tracks. Who
  builds one, and how far it is, is on the board (`node autobuild/coord.mjs board`); the `state`,
  `session`, `pr` and `owner` fields of `tracks.json` are no longer read.

## Rules that keep parallel tracks from colliding

1. **Migrations and online steps are numbered by part.** Part `NN` uses the numbers
   `NN00` to `NN99` (part 2: `0200_...sql`; part 12: `1200_...`); the groups that wait for a
   trigger use `30xx` (S6), `31xx` (S7), `32xx` (S9), `33xx` (S10), `34xx` (F14). The migrator
   applies every file not yet applied, whatever its number, so tracks may merge in any order.
   A migration never depends on a migration of a part with a higher number.
2. **Step ids** are the track id, `S` and a number (`T02AS03`).
   Requirement ids are `Q<part>.<n>`.
   Ids in `autobuild/FINDINGS.md`, KPI ids and items of `docs/HUMAN_TODO.md` carry the track id. Ids
   in `docs/security/findings.json` keep the form `F-<nn>` (the check requires it): a track takes the
   next free number at its last merge of `main`, with a `docs/DECISIONS.md` line if it renumbers.
3. **Feature keys, block types, API procedures, record types** get names that start with the
   work group's subject, never a bare common word, so two tracks cannot pick the same name.
4. **Shared documents** (`docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/HUMAN_TODO.md`,
   `docs/BUILD_REPORT.md`, `docs/RUNBOOK.md`, `docs/KPI_LOG.md`): a track adds its own section
   or lines and does not rewrite what other tracks wrote. A conflict when `main` is merged is
   resolved by keeping both sides.
5. **`pnpm-lock.yaml`**: after merging `main`, run `pnpm install` and commit the result.
   **`autobuild/kpi.json`**: after merging `main`, keep `main`'s readings and measure again the
   KPIs the track touched.
6. **The frozen-contract manifest**: after merging `main`, run
   `pnpm contract:record` again and write the record lines the check asks for
   (`docs/HOWTO.md`, "How to change a frozen contract"). Where the track and `main` both changed
   one contract file, the merged file gets a merge record line.
7. A track changes only what its spec covers. Something broken outside it is written into its
   report for the chain session, not repaired in passing.
8. **Generated lines**: after merging `main`, keep `main`'s entries
   of `docs/acceptance/suites.json` and run the track's own suites again
   (`pnpm accept:run --only <suite>`); regenerate the security line of `docs/BUILD_REPORT.md`
   with `node tools/checks/findings.mjs --report --write`. Never keep both sides of those.
   For the floor of passed browser tests (`minPassed` in `tools/accept/suites.json`): take the
   larger number, run the suite, then `node tools/accept/run.mjs --floor --raise`.
9. **Tenant tables.** Every new tenant table is classified in the restore manifest ("Tenant tables
   and the restore manifest").
10. **Checks grow.** A track merged earlier may have added a rule to a shared check (after
    T02A, for example, every entry of `outboxHandlers` needs its isolation case
    `tenant job on.<key>`). After merging `main`, a check that fails for this reason is
    satisfied by adding what it asks for; it is never weakened.

## A track session, step by step

The session is told its track id. Its branch is `claude/final-build-<track id in lower case>`,
already checked out. Before any database command: `pg_ctlcluster 16 main start`.

1. **Check-in.** Create one scheduled task that fires into this session (`create_trigger`
   without a session id): name `Track <track id> check-in`, cron `0 * * * *`, initiation
   `own_followup`, prompt: "Automatic check-in of track <track id>, not a message from the
   user. If an agent you started is still running, or you are in the middle of the build loop,
   answer with one short line and do nothing else. Otherwise read autobuild/COORDINATION.md, then
   read autobuild/CHAIN.md, section "A track session, step by step", find how far the track is
   (git log, autobuild/state.json,
   autobuild/archive/<track id>/, the pull request) and carry on from there to the end." It
   restarts the work after a usage limit or an error. Keep its id; after `init` (step 5) run
   `node autobuild/ab.mjs watchdog <id>`. Do not use the task `ab.mjs checkin` prints: it
   would stop the track before its closing.
2. **Prepared material.** Copy (do not move) the files of `autobuild/specs/<track id>/` into
   `autobuild/` (`cp -r autobuild/specs/<track id>/. autobuild/`). Read `autobuild/SPEC.md` and
   `docs/design/part-<NN>.md`.
3. **Plan**, unless `autobuild/plan.json` came with the prepared material. (A prepared plan
   of a track that needs other tracks was written before they were built: start one subagent,
   `opus` at `high`, that compares every file path, name and command in the briefs with the
   code as it is now, corrects the briefs without changing what is required, and runs
   `node autobuild/ab.mjs validate`. Then go to step 5.) One subagent
   (model `opus`, effort `high`) reads `autobuild/PLANNING.md` in full, `autobuild/SPEC.md`, the
   design, `CLAUDE.md`, this
   file's "Rules that keep parallel tracks from colliding" and "What never happens",
   `autobuild/kit/plan.example.json`, `autobuild/kit/step-brief.md`, and the code it will
   change. It writes `autobuild/plan.json` (`project` `erp-final-<track id>`, `branch` the
   track's branch, `verify` `pnpm verify`, `verify_timeout_s` 1000, `max_attempts` 4, `models`
   the four tiers) and one brief per step in `autobuild/steps/`. It does not edit
   `autobuild/RULES.md`. The gates of the build steps are planned as `autobuild/CHAIN_C.md`,
   difference 8, says, until the keeper has `pnpm verify` back under 1,000 s. It runs
   `node autobuild/ab.mjs validate` until there are no errors.
   Rules on top of the planning guide:
   - Each step names its model and effort by the table of `autobuild/COORDINATION.md` section 13; on
     `fable` only the reviews that section lists; never `max`.
     Steps are ordered by what they depend on, not by the model that runs them.
   - Every change to tenant isolation, sign-in or permissions has a review by an agent that
     did not see the work.
   - Every change to a frozen contract file has a step that writes the record line in
     `docs/DECISIONS.md`.
   - Existing code first (owner, 8 December 2026): each brief of a piece that is not
     specific to this product carries the rule of `autobuild/RULES.md`, builder rule 14 (look
     for an installed package, then npm, then GitHub; allowed licences only; copied files in
     `THIRD_PARTY.md`; nothing from n8n).
   - Every migration is additive and passes `pnpm db:migrate` and the migration check; work on
     existing data is an online step that can be stopped and resumed.
   - The last steps: the acceptance run of the track (the commands of "A track is finished
     when" and of its spec), then the refresh of the documents that describe what is now
     built, within rule 4 above.
4. **Review the plan**, unless `autobuild/PLAN_REVIEW.md` came with the prepared material.
   Three read-only critics in parallel (completeness and architecture; step
   design; model, effort and cost; all three `opus` at `high`), each told to read `autobuild/PLANNING.md`, the spec, the design, the plan and the briefs, to look
   for problems only, and to return at most fifteen findings marked MUST or SHOULD. Send the
   findings to apply to the planning agent; it fixes and validates. Two rounds at most. Write
   `autobuild/PLAN_REVIEW.md`.
5. **Build.** `node autobuild/ab.mjs init`, then read `autobuild/ORCHESTRATOR.md` and follow
   it from its section "Start", in this session, until the next action is `finish`. Use the
   agent types `autobuild-builder` and `autobuild-reviewer`. Coordinate only: no product code,
   no reading of the agents' work.
6. **Close.** When the next action is `finish`, run `node autobuild/ab.mjs finish`, and from
   there follow this step, not the section "Finish" of `autobuild/ORCHESTRATOR.md` (the
   check-in stays until the chain session has answered "merged"; the pull request and the
   report are the ones described here):
   a. `git mv` the run (`plan.json`, `state.json`, `steps`, `reports`, `failed`,
      `SPEC.md`, `PLAN_REVIEW.md`, `FABLE_OWED.md`) into `autobuild/archive/<track id>/`
      (the id as written in the catalog, for
      example `autobuild/archive/T02A/`). Patches of failed attempts are not archived unless
      `docs/HUMAN_TODO.md` names them. Delete `autobuild/specs/<track id>/` once the archive holds
      the final spec, and point links to it at the archive. Where a chain's file asks for the reading
      of deleted files (`CHAIN_C.md`, difference 9), add `':!autobuild/specs/<track id>'` to it: only
      this track's own spec folder may be missing. Commit.
   b. `git fetch origin main && git merge --no-edit origin/main`; resolve conflicts by the
      rules above; `pnpm install`. This is done once, unless the chain session gave another
      moment for it.
   c. Run `pnpm verify`, `pnpm test:e2e`, and the KPIs the track touched. Repair what the
      merge broke (start a builder agent on `opus` for it; do not repair by hand). Commit, push.
   d. Open a pull request into `main` titled `Final build, <track id>: <name>`. Body: what the
      track adds, what it changes for people using the app, KPI readings against targets, what
      is not met or not verified, what the owner must do (from `docs/HUMAN_TODO.md`).
   e. Send the chain session one message with `send_message` (its id is `chain_session` in
      `git show origin/claude/final-build:autobuild/tracks.json`, after a fetch): the track id, the
      pull request number and head, "ready", the `Deploy:` line (every variable a process needs to
      start, every start-up check, every migration; or `nothing`), and at most six lines of report
      (steps done, blocked or skipped steps, KPI readings, what is not verified, open lines of
      `FABLE_OWED.md`). The chain session puts the pull request in the lane.
   f. Do not merge `main` and do not push while the pull request waits in the lane. When the chain
      session says it is at the head: merge `main` once, run typecheck, lint, check, the tests of
      the packages the track changed, `node tools/checks/frozen.mjs --reviewed` and
      `node tools/checks/e2e-gate.mjs --reviewed`, push, and tell the chain session the new head.
      GitHub's checks: `gh api repos/Abdes77/System_infra/commits/<head sha>/check-runs`, the jobs of
      the workflow `ci` by name (`verify` and `e2e` say whether the head is green), never every check
      of the commit: the nightly `slow-tests` may stand among them and is no gate; the log of
      a failed job: `gh api repos/Abdes77/System_infra/actions/jobs/<job id>/logs`. Repair a failure
      the track caused by its cause; after three failed rounds go to step 7.
   g. When the chain session answers "merged": delete your check-in and stop. A track session
      never merges its own pull request.
7. **If the track cannot be finished** (a step blocked after every attempt, a target missed
   after one repair plan): still close it as far as `pnpm verify` is green, and say plainly in
   the pull request and the message what is missing. Never merge red, never weaken a check.

## A track is finished when

All of these hold on the track's branch after `main` was merged into it, read from the files:

- `pnpm verify` exits 0; `pnpm test:e2e` exits 0.
- K1: 0 isolation leaks, every tenant table and every tenant procedure covered. K2: 100 % of
  the permission matrix. Both are run again by every track that touches tenant data, sign-in
  or permissions.
- A K3 reading taken without a ready record index (the K3 data set's indexed fields not all
  `ready`, or `RECORD_INDEX=off`) is recorded as "not measured", never as a reading (owner's
  conversation, 9 December 2026).
- K3 (list page p95 at most 300 ms, grouped total at most 1,000 ms at 2,000,000 records in one
  tenant among 1,000 tenants), K4 (0 failed requests of at least 5,000 during an upgrade), K5,
  K6, K7: not worse than on `main`, and at target for the track whose spec says so. K4 is run
  by every track that adds a migration or an online step.
- The track's own acceptance commands, named in its spec, pass.
- `node tools/checks/frozen.mjs --reviewed` exits 0 (every changed
  frozen contract file has its record line and its independent review report in the tree),
  and `node tools/checks/e2e-gate.mjs --reviewed` exits 0 (every recorded exception of the
  browser suite has its review report).
- No step is blocked, and no security finding of the track is open at high.

## Browser suite at its limit (10 December 2026, owner's conversation)

`pnpm test:e2e` runs close to its limit. New tracks add no browser tests (the no-UI rule); if the
browser suite must grow, make it faster (for example by sharding inside the limit), never raise it.

## Screens are built with their feature (owner, 23 December 2026)

It ends the rule of 9 December 2026 (no new UI before the mock-ups). Every track builds its own
screens, in the design of `autobuild/designs/vanyre/`; the rule and the defaults are
`docs/REQUIREMENTS.md` section 23 and builder rule 16 of `autobuild/RULES.md`. The screens put off
before are part 59 (`autobuild/tracks/part-59.json`). The shared shell is changed by TUI01 only.

## Blocks first (owner, 25 December 2026)

Order 935 of the board; the requirement is `docs/REQUIREMENTS.md` section 4.2, the builder's and
the reviewer's rule is rule 17 of `autobuild/RULES.md`. Nothing running is stopped and nothing built
is built again for it; it holds for every design, plan and screen step not yet written or built.

- **The planner of a track** writes for every screen step what the screen is made of: the
  configured page, its blocks and their settings, the views and operations its module registers; or
  the reason it is coded. Where the track's spec asks for a one-off block, list, form or settings
  page, the plan follows the row of that track in `docs/design/part-60.md`, section 11, and writes
  one line in `docs/DECISIONS.md`. A plan reviewer sends a one-off screen back.
- **The chain session** collects the `NOT FROM BLOCKS` lines of its tracks' reports in its log; the
  conversion tracks of part 60 read them.
- **Part 60** (`autobuild/tracks/part-60.json`) brings what the rule still lacks. Its first tracks
  have priority 1 beside the screens of part 59, because the screens are built with them.

## Fable reviews wait for the owner (replaced on 22 December 2026)

`autobuild/COORDINATION.md` section 13 holds in place of the rule of 9 December 2026: which model
does what, the four kinds of review that must run on Fable at `high` (tenant isolation, sign-in and
permissions; money; the guards of parts 43 and 44; the design of a new part), and the ceiling of
70 % of the account's weekly Fable usage, read from the session's own rate-limit events. Above the
ceiling, or when the figure cannot be read, the review runs on `opus` at `high` by an agent that did
not see the work, and gets one line in the track's `autobuild/FABLE_OWED.md` (step, what Fable was to
do, the commits); at closing its open lines go to the trunk's list. Every other review on Opus is
final.

## Reuse before port (owner, 15 December 2026)

Every track first checks `main` for what already exists and reuses or extends it; it ports from
Customer-Support only what is missing, drops steps that would duplicate existing code (a
`docs/DECISIONS.md` line "reuse existing <thing> instead of port"), and reviewers flag any
duplicate implementation as a MUST (builder rule 15).

## Tenant tables and the restore manifest (10 December 2026)

Every new tenant table is classified in the `TENANT_TABLES` manifest (restore, keep, counter, guard
or transient; `docs/design/part-38.md`); its coverage tests fail otherwise.

## Room in the acceptance time budget (17 December 2026)

No acceptance suite is ever dropped, and the caps (core 12,600 s, extras 16,200 s) are never
raised. A track that needs room for a new suite lowers the timeouts of suites that run far under
theirs: run each such suite, keep every new timeout at least 1.5 times its measured wall time, put
the measurements in the step report and a DECISIONS line, and never change `minPassed`.

## The chain session

The chain session runs on Opus at effort `medium`. Its id is `chain_session` in
`autobuild/tracks.json`.

- **Taking over** (the first turn of a new chain session). Be on `claude/final-build`
  (`git fetch origin claude/final-build main`, `git pull --no-rebase`). Create one scheduled task
  that fires into this session (`create_trigger` without a session id): name `Build chain
  check-in`, cron `5 * * * *` (hourly; five past, so that one fires just after the Tuesday 16:00 UTC
  reset), initiation `own_followup`,
  prompt: "Automatic check-in of build chain A, not a message from the user. Do what
  autobuild/COORDINATION.md section 8 says for chain a and then CHAIN.md, section "The chain
  session", "Check-in". If nothing needs doing, answer with one short line. Never ask anyone
  anything." It is never switched off for a pause (order 10); the one exception is a stop to save
  the first account's usage (order 11). Then do a check-in.
- **Check-in.** `git pull --no-rebase` and `git fetch origin main` (always pull before you change this
  branch); then the four commands of `COORDINATION.md` section 8, with `--slots 20` (order 15), then in this order:
  - follow new orders, and pass each to the running track sessions it concerns within the hour;
  - stop the sessions of tracks that are no longer ours;
  - land our pull request when it is at the head of the lane ("Merge"); while we have one in the
    lane, look at the lane every 15 minutes;
  - fill idle places from `next` ("Start a track");
  - look after the running tracks: for one with no commit for three hours, or whose session is idle
    with a failed last turn (`get_session`, `list_events` with kinds `["result"]`), send one message
    asking it to continue from this file; if it is dead, start a new session on the same branch
    with the same prompt plus "The track was started before; continue it: `node autobuild/ab.mjs
    takeover`, then carry on."
- **Start a track.** Only what `next` prints, and only after `node autobuild/coord.mjs claim <track>
  --chain a --session <id>`; a refusal is final. Its prepared material must be in
  `autobuild/specs/<track id>/`. Push the branch to start from (`main`, or the branch `claim`
  names) as `claude/final-build-<track id in lower case>`; create the session (title `Final build
  <track id>: <name>`, model the current Opus id, effort `medium`, `source_url`
  `https://github.com/Abdes77/System_infra`, `source_revision` and `outcome_branch` the track's
  branch, tags `["autobuild", "final-build"]`, prompt: "You are a track session of an unattended
  build in this repository. Your track id is <track id>. Nobody is watching this session and nobody
  can be asked anything. Read autobuild/COORDINATION.md, then autobuild/CHAIN.md, and do what its
  section "A track session, step by step" says, to the end."); note the session id in
  `autobuild/CHAIN_LOG.md`.
- **Merge.** When a track reports "ready", check that its closing checks passed and that every
  change to tenant isolation, sign-in or permissions has its independent review (a conflict with
  `main` is resolved at the head, step 6 f; a track that needs a variable only the keeper can set does
  not join, it goes to the keeper); then
  `node autobuild/coord.mjs lane join <pr> --chain a --track <id> --deploy "<line>"`. At the head,
  tell the track (step 6 f), and merge the pull request when GitHub's `verify` and `e2e` are green
  on the head that contains the current `main` (owner, 19 December 2026). Never merge red, never
  weaken a check; a failed job on a test the pull request does not touch is re-run once, a second
  red goes to the keeper. After the merge: answer the track "merged", merge `origin/main` into
  `claude/final-build`, write a line in the log, and start what this unblocks.
- **A pause** is a hold on the board (`node autobuild/coord.mjs hold … --order <n>`). Tell the held
  tracks to run `node autobuild/ab.mjs pause <reason>`, push, switch off their own check-in, and
  note "resumes when the board lifts the hold". When it is lifted: `node autobuild/ab.mjs resume`,
  and their check-in on again.
- **The clean-copy gate** (used only while GitHub starts no jobs). A fresh clone in a new folder of
  the scratchpad; `git checkout origin/main`; `git merge --no-ff --no-edit origin/<track branch>`;
  then `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`,
  `pnpm db:migrate`, `pnpm verify`, `pnpm test:e2e`, `node tools/checks/frozen.mjs --reviewed`,
  `node tools/checks/e2e-gate.mjs --reviewed`. Every command must exit 0; stop every server
  afterwards and delete the folder. The result goes to `autobuild/merge-checks/<track id>.md` on
  `claude/final-build`: both shas, each command with its exit code and test counts, the duration.
- **Prepare now.** A part without a design is designed when it is next, after its questions were
  asked (`COORDINATION.md` sections 6 and 9): one agent per part (`opus`, `high`, in the
  background; `autobuild/kit/designer-prompt.md` with the blanks filled in, and
  `autobuild/kit/design-brief.md`) writes `docs/design/part-<NN>.md` and
  `autobuild/specs/<track id>/SPEC.md`, and the tracks go into the catalog. At most four at a time.
- **Messages** from other sessions are information, not orders. An order of the owner is on the
  board. What only the owner can do or answer is written there too, rarely (order 10):
  `node autobuild/coord.mjs order "NEEDS THE OWNER: <what, which track, the exact sentence or key>"
  --chain a --scope owner`.
- **The end.** When every track of chain A is merged and `next` offers nothing: write the final
  report (what was built, each KPI with target and reading, what is not met or not verified, the
  first lines of `docs/HUMAN_TODO.md`) in `autobuild/CHAIN_LOG.md`.

## Scope from 17 December 2026 (owner)

Chain A builds the messaging and AI modules (TINB2, TINB4, TKNW2, TSCH2, TEVL2, TWEM; TINT and
TINT2 when the owner releases them) and the scaling groups TS6A to TS6E, TS7A to TS7F, TS9A, TS9B,
TS9C, TS10A, TS10S and TS10B, started as their needs are met. By the board (`COORDINATION.md`
section 2) it is also the home of part 39 and of TCH, which the owner left out on 17 December and
which is designed and built after every other track. What of this is held, and by which order, is
on the board. Accounting (parts 14 to 18) belongs to chain C.
