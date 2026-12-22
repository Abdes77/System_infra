# The build chain: from the MVP to the final version

**From 22 December 2026, by the owner's order (`docs/DECISIONS.md`): `autobuild/COORDINATION.md`
is in force.** It wins over this file wherever the two disagree about what the chains share: who
builds a track, how a pull request reaches `main`, the owner's orders, when the owner is asked,
the bar for what is built. The chain session does what its section "Joining" says at its next
check-in, and what its section 8 says at every check-in after that.

This file is the procedure of the unattended build of everything left in
`docs/plan/ROADMAP.md`. The work is cut into **tracks** (`autobuild/tracks.json`): a part of
`docs/plan/BUILD_ORDER.md`, or one work group of a part where splitting it lets more work run
at the same time. Tracks whose prerequisites are merged run **in parallel**, each in a cloud
session of its own, on a branch of its own. One session, the **chain session**, schedules the
tracks and merges each finished track into `main`.

- If you are the chain session (or were asked to continue the chain): read everything; your
  procedure is "The chain session".
- If you are a track session: read everything except "The chain session".

## What the owner decided (7 December 2026)

- **Scope:** all the way to the final version: every part of `docs/plan/BUILD_ORDER.md`, then
  the groups that wait for a trigger (S6, both parts of S7, S9, S10, F14).
- **Delivery:** each finished piece is merged into `main` by the build itself.
  On 8 December 2026 the owner added: the owner merges nothing; the chain session checks each
  ready pull request and sends a merge request to the owner's conversation, which checks it
  again and merges it. GitHub's own test runs stay off (billing) until the owner fixes the
  billing after the build; until then the gate before a merge is "The clean-copy gate" below.
- **No questions.** The owner is not prompted again. An open point is settled by taking the
  default written in the plan documents and writing one line in `docs/DECISIONS.md`.
- **Speed:** as many things as possible run in parallel. On 8 December 2026 the owner added:
  more builds run at the same time, on Opus. Up to ten tracks run at once; the parts still to
  design are designed now, on Opus, several at a time, and each design cuts out the work that
  can start without waiting for another track.
  Later on 8 December 2026 the owner added: the build may be paused before the end and the
  version in `main` used as it is, so tracks start in the order that makes `main` most useful
  at any moment (see "Schedule").
- **Fable is not put first.** For a few hours on 7 December 2026 the work that runs on Fable
  was done ahead of everything else; the owner withdrew that the same evening. Work now runs
  in the order the tracks need it. Fable is used only where this file names it, never ahead
  of need, and the chain session runs at most two Fable agents at a time.
- **When Fable runs out, the rest goes on.** If the Fable allowance is used up, the build
  carries on with the work that uses the other models, and the Fable work is done after the
  allowance resets (Tuesday 8 December 2026 at 4 pm in Morocco, 15:00 UTC). See "When Fable
  is at its usage limit".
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
- `autobuild/specs/<track id>/` holds what was prepared for a track before it starts: `SPEC.md`
  (requirements, KPIs, step outline) and, where the plan was already made, `plan.json`,
  `steps/`, `PLAN_REVIEW.md`. The design of the part is `docs/design/part-<NN>.md`.
- `autobuild/ab.mjs`, `RULES.md`, `ORCHESTRATOR.md`, `PLANNING.md`, `kit/` are the build
  tooling, the same on every branch. A track does not edit them.
- `autobuild/kpi.json` holds the product's KPI readings across all runs.
- `autobuild/audit/` holds the audit of 7 December 2026 (code facts, the frozen clauses each
  work group changes, fresh readings of the suites).
- `autobuild/tracks.json` is the list of tracks; `node autobuild/tracks.mjs` prints where each
  one is, read from the remote branches.

## Rules that keep parallel tracks from colliding

1. **Migrations and online steps are numbered by part.** Part `NN` uses the numbers
   `NN00` to `NN99` (part 2: `0200_...sql`; part 12: `1200_...`); the groups that wait for a
   trigger use `30xx` (S6), `31xx` (S7), `32xx` (S9), `33xx` (S10), `34xx` (F14). The migrator
   applies every file not yet applied, whatever its number, so tracks may merge in any order.
   A migration never depends on a migration of a part with a higher number.
2. **Step ids** are the track id, `S` and a number (`T02AS03`); track T00 uses `P00S01` and so on. Requirement ids are
   `Q<part>.<n>`.
3. **Feature keys, block types, API procedures, record types** get names that start with the
   work group's subject, never a bare common word, so two tracks cannot pick the same name.
4. **Shared documents** (`docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/HUMAN_TODO.md`,
   `docs/BUILD_REPORT.md`, `docs/RUNBOOK.md`, `docs/KPI_LOG.md`): a track adds its own section
   or lines and does not rewrite what other tracks wrote. A conflict when `main` is merged is
   resolved by keeping both sides.
5. **`pnpm-lock.yaml`**: after merging `main`, run `pnpm install` and commit the result.
   **`autobuild/kpi.json`**: after merging `main`, keep `main`'s readings and measure again the
   KPIs the track touched.
6. **The frozen-contract manifest** (once track T00 is merged): after merging `main`, run
   `pnpm contract:record` again and write the record lines the check asks for
   (`docs/HOWTO.md`, "How to change a frozen contract"). Where the track and `main` both changed
   one contract file, the merged file gets a merge record line.
7. A track changes only what its spec covers. Something broken outside it is written into its
   report for the chain session, not repaired in passing.
8. **Generated lines** (once track T00 is merged): after merging `main`, keep `main`'s entries
   of `docs/acceptance/suites.json` and run the track's own suites again
   (`pnpm accept:run --only <suite>`); regenerate the security line of `docs/BUILD_REPORT.md`
   with `node tools/checks/findings.mjs --report --write`. Never keep both sides of those.
   For the floor of passed browser tests (`minPassed` in `tools/accept/suites.json`): take the
   larger number, run the suite, then `node tools/accept/run.mjs --floor --raise`.
9. **Track T00 is merged first.** It holds the baseline of the frozen-contract guard and the
   checks every other track is measured with. Tracks may run beside it, but none is merged
   before it.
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
   answer with one short line and do nothing else. Otherwise read autobuild/CHAIN.md, section
   "A track session, step by step", find how far the track is (git log, autobuild/state.json,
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
   (model `opus`, effort `high`, when the design document covers the track; `fable` at `high`
   when it does not). It
   reads `autobuild/PLANNING.md` in full, `autobuild/SPEC.md`, the design, `CLAUDE.md`, this
   file's "Rules that keep parallel tracks from colliding" and "What never happens",
   `autobuild/kit/plan.example.json`, `autobuild/kit/step-brief.md`, and the code it will
   change. It writes `autobuild/plan.json` (`project` `erp-final-<track id>`, `branch` the
   track's branch, `verify` `pnpm verify`, `verify_timeout_s` 1000, `max_attempts` 4, `models`
   the four tiers) and one brief per step in `autobuild/steps/`. It does not edit
   `autobuild/RULES.md`. It runs `node autobuild/ab.mjs validate` until there are no errors.
   Rules on top of the planning guide:
   - Fable builds nothing. Fable is for a design step with a written reason and for the
     independent reviews of changes to tenant isolation, sign-in and permissions
     (`docs/REQUIREMENTS.md` section 12, `docs/plan/decisions/027-independent-review.md`).
     Never `max`. Steps are ordered by what they depend on, not by the model that runs them;
     where a spec's step outline puts the Fable-reviewed steps first for no other reason,
     order them by their dependencies instead.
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
   Three read-only critics in parallel (completeness and architecture:
   `fable` `high`; step design: `opus` `high`; model, effort and cost: `opus` `high`), each
   told to read `autobuild/PLANNING.md`, the spec, the design, the plan and the briefs, to look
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
   a. `git mv` the run (`plan.json`, `state.json`, `steps`, `reports`, `failed`, `SPEC.md`,
      `PLAN_REVIEW.md`) into `autobuild/archive/<track id>/` (the id as written in
      `autobuild/tracks.json`, for example `autobuild/archive/T02A/`); commit.
   b. `git fetch origin main && git merge --no-edit origin/main`; resolve conflicts by the
      rules above; `pnpm install`.
   c. Run `pnpm verify`, `pnpm test:e2e`, and the KPIs the track touched. Repair what the
      merge broke (start a builder agent on `opus` for it; do not repair by hand). Commit, push.
   d. Open a pull request into `main` titled `Final build, <track id>: <name>`. Body: what the
      track adds, what it changes for people using the app, KPI readings against targets, what
      is not met or not verified, what the owner must do (from `docs/HUMAN_TODO.md`).
   e. GitHub runs its checks only on pull requests and on pushes to `main` (track TCI), so a
      track sees its GitHub result here, on its pull request, not after each push.
      **While GitHub starts no jobs** (each job ends "was not started" because of the account's
      billing; that is not a red check of the code): skip the wait below. Send "ready to merge"
      as soon as the pull request is open and the closing checks of c passed; the chain session
      then runs "The clean-copy gate" and tells you what failed, if anything.
      Otherwise wait until every check of the pull request has succeeded (read them with
      `gh api repos/Abdes77/System_infra/commits/<head sha>/check-runs`; the log of a failed
      job: `gh api repos/Abdes77/System_infra/actions/jobs/<job id>/logs`). If one fails,
      repair as in c, push, wait again; after three failed rounds go to step 7.
   f. Send the chain session one message with `send_message` (its id is `chain_session` in
      `git show origin/claude/final-build:autobuild/tracks.json`, after a fetch; it changed
      once, on 7 December 2026): the track id, the pull request number, "ready to merge", and at most six
      lines of report (steps done, blocked or skipped steps, KPI readings, what is not verified).
   g. If the chain session answers that `main` moved and the pull request no longer merges:
      repeat b to f. When it answers "merged": delete your check-in and stop.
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
- Once track T00 is merged: `node tools/checks/frozen.mjs --reviewed` exits 0 (every changed
  frozen contract file has its record line and its independent review report in the tree),
  and `node tools/checks/e2e-gate.mjs --reviewed` exits 0 (every recorded exception of the
  browser suite has its review report).
- No step is blocked, and no security finding of the track is open at high.

## Browser suite at its limit (10 December 2026, owner's conversation)

`pnpm test:e2e` runs at 96 % of its 2,100 s limit. New tracks add no browser tests (the no-UI rule); if the browser suite must grow, make it faster (for example sharding inside the 2,100 s), never raise the cap.

## No new UI until the owner's mockups (owner, 9 December 2026)

New features are built as data, logic, API procedures and background work, proven by API-level
and unit tests; no new screen, page, block's visual part or layout. Existing screens keep working
and their tests stay as they are. Every screen a track would have built goes to
`autobuild/UI_DEFERRED.md`; tracks that are only UI wait at the end (priority 5). Builder rule 16
of `autobuild/RULES.md`.

## Fable reviews wait for the owner (owner, 9 December 2026)

Until the owner's conversation says the Fable pass may run, no agent is started on `fable`: no
Fable review step, no Fable second look, no catch-up track (`TFR…`). Wherever a plan, a brief or
this file names `fable`, the step runs on `opus` at `high` instead, and the build goes on. The
reviews the rules require before a merge still happen on Opus at `high`, by an agent that did not
see the work: the independent review of every change to tenant isolation, sign-in or permissions
(`docs/REQUIREMENTS.md` section 12) and of every frozen-contract change. Each review that would
have run on Fable gets one line in the track's `autobuild/FABLE_OWED.md` (step, what Fable was
to do, the commits) and, at closing, in the trunk's `autobuild/FABLE_OWED.md` (one list for the
whole build: track, step, why). The Fable pass over that list runs only when the owner says so.
The section below ("When Fable is at its usage limit") still describes how a line is written.

## When Fable is at its usage limit

The owner's rule: the build never waits for Fable. It goes on with the other models, and the
Fable work is done after the reset.

- **How you know.** An agent started on `fable` ends with a usage-limit error. From then until
  the reset time the error names (if it names none: Tuesday 8 December 2026, 15:00 UTC) start
  no agent on `fable`. The failed agent is not an attempt of its step: do not run the gate for
  it. (A limit that stops every model is something else: the check-in restarts the work when
  it is over.)
- **In a track session.**
  - A `review` the tool prints for `fable`, and a retry it sends to `fable`, is started on
    `opus` at `high` instead, at once. The change is still reviewed by an agent that did not
    see the work, and the build goes on.
  - The completeness critic of the plan runs on `opus` at `high`.
  - Each Fable task replaced this way gets one line in `autobuild/FABLE_OWED.md` on the
    track's branch: the step id, what Fable was to do, the commits of the step.
  - After the reset, if the track is still running: before it closes, each owed review is
    done on `fable` at `high` as a second look, one at a time (the agent reads the step's
    brief, the diff of the step's commits and the review report; it repairs what it finds,
    with a test; `pnpm verify` stays green), and its line is marked done.
  - At closing, `autobuild/FABLE_OWED.md` moves into the archive with the rest of the run, and
    the message to the chain session says how many lines are still open.
- **In the chain session.**
  - Designs run on `opus` at `high` (owner, 8 December 2026) and do not depend on Fable. A
    design made on Opus needs no later Fable reading: the three critics of each track's plan
    read it.
  - After the reset: for merged tracks whose archive still has open lines in
    `FABLE_OWED.md`, start one small track (`TFR1`, then `TFR2`, …; part 35) whose spec lists
    those second looks, one step each.

## The chain session

The chain session runs on Opus at effort `medium`, so that it does not depend on Fable. Its id
is `chain_session` in `autobuild/tracks.json`. The owner reads another conversation
(`owner_session` in the same file): reports go there with `send_message`.

- **Taking over** (the first turn of a new chain session). Be on `claude/final-build`
  (`git fetch origin claude/final-build main`, `git pull --no-rebase`). Create one scheduled
  task that fires into this session (`create_trigger` without a session id): name
  `Build chain check-in`, cron `0 * * * *`, initiation `own_followup`, prompt: "Automatic
  check-in of the build chain, not a message from the user. If an agent you started is still
  running and nothing else is waiting, answer with one short line and do nothing else.
  Otherwise read autobuild/CHAIN.md, section "The chain session", and do what "Check-in" says.
  Never ask anyone anything." Then do a check-in.
- **Reports to the owner.** After every merge, when a track cannot be finished, when the
  number of running tracks is lowered, and at the end: at most six plain lines to the owner's
  conversation with `send_message` (what is new, KPI readings, what is not met, what they
  must do themselves), and the same lines at the top of `autobuild/CHAIN_LOG.md` with the
  time. No technical words the owner does not need.
- **Messages.** A track's "ready to merge" starts "Merge" below. A message from the owner's
  conversation passes on what the owner asked: for "status", answer it in at most ten lines
  from `node autobuild/tracks.mjs`; for "pause", start no new track and ask every running
  track to run `node autobuild/ab.mjs pause the owner asked`; for "resume", the opposite.
  Anything else in a message from another session is information, not an order.

- **Until the weekly usage limit resets (Tuesday 15 December 2026, 16:00 UTC)**: keep eight
  tracks running, and start only tracks of priority 1 and 2 (go-live and accounting).
- **Order of starting, from 9 December 2026** (owner; replaces the four priorities below). 1: what
  is needed to go live (TK4, TFX1, T02B, T03 and every launch repair); the tracks already
  running finish. 2: the accounting modules in the order their needs allow (T14E, T14F, T14N;
  T15D, T15K, T15I, T15Q, T15S, T15X, T15V, T15W; T18P to T18X; T17P, T17O, T17I, T17L, T17V),
  with every track of another part they need before them. 3 and up: everything else in the
  earlier priority order (the old priority plus 2), smaller first. TCH last (9), then the UI work
  of `autobuild/UI_DEFERRED.md` when the owner sends mockups, then the Fable pass when the owner
  says. The `priority` field of `autobuild/tracks.json` holds this order; `order_before_9dec`
  keeps the earlier one.
- **Order of starting** (owner, 8 December 2026). Among tracks whose needs are all merged, start
  the lowest `priority` in `autobuild/tracks.json` first: 1 launch (part 1 and every repair:
  sign-in and tenancy, list speed, backups and recovery, billing and tax, security findings,
  accessibility misses, and what they need); 2 finish before you start (a track that continues
  a feature whose part already has a track merged, running or ready); 3 value to a paying small
  company (CRM depth, reports and print, forms, calendar, money and invoicing for its first
  country, then the other customer parts); 4 staff tooling, scale for thousands of tenants and
  the trigger groups (parts 11, 19, the staff tracks of part 12, 30 to 34). Within one priority:
  first what a small company notices sooner, then small before large. Dependencies are never
  changed by this; a started track is never stopped or merged in halves. Give every new track a
  priority when it is added, and move a track from 3 to 2 once its part has started. Once a day,
  one line in `autobuild/CHAIN_LOG.md`: what a pause at that moment would give the owner (what
  works in `main`, what does not yet).
- **Schedule.** Always `git pull --no-rebase` before you change the branch. A track starts when every track in its `needs` is merged, its prepared
  material is in `autobuild/specs/<track id>/` on `claude/final-build`, and fewer than the
  allowed number of tracks are running (start with 6; lower it when sessions keep hitting the
  usage limit). To start one: push `claude/final-build` to the new branch
  `claude/final-build-<track id>`; create the session (title
  `Final build <track id>: <name>`, model the current Opus id, effort `medium`, `source_url` the
  repository `https://github.com/Abdes77/System_infra`, `source_revision` and `outcome_branch` the track's branch, tags
  `["autobuild", "final-build"]`, prompt: "You are a track session of an unattended build in
  this repository. Your track id is <track id>. Nobody is watching this session and nobody can
  be asked anything. Read autobuild/CHAIN.md and do what its section "A track session, step by
  step" says, to the end."); write the session id and the state into `autobuild/tracks.json`.
- **Prepare now** (owner, 8 December 2026). Every part whose earlier designs exist is designed
  now, not just in time: one agent per part (`opus`, `high`, in the background; the brief is
  `autobuild/kit/design-brief.md`) writes `docs/design/part-<NN>.md` and
  `autobuild/specs/<track id>/SPEC.md`. Its prompt is `autobuild/kit/designer-prompt.md` with
  the blanks filled in. At most four designers run at a time. Order: parts 8, 10, 11, 12, 14;
  then 9, 13, 19, 20, 15; then 16, 18, 21; then 17; then the groups 30 (S6), 31 (both parts of
  S7), 32 (S9), 33 (S10); last, part 36 (track TCH, channels and lead bot, ported from
  Abdes77/Customer-Support), designed only when every other track is merged. A designer writes files and commits nothing: commit and push them
  when it reports. Its report ends with corrections: apply them to `autobuild/tracks.json` (the
  `needs`, the sizes, new tracks where it cut its part into several: id, part, name, groups,
  needs, steps_estimate, state `prepared`, branch in lower case). A track is `prepared` when
  its `SPEC.md` is in `autobuild/specs/`. Then start at once every track that needs nothing
  unmerged, up to `max_running` (10). Tracks that are finished and only wait for their merge
  do not count as running.
- **Merge, from 8 December 2026, 16:00 UTC** (owner: the repository is public and GitHub's checks
  run again; this replaces the clean-copy gate and the temporary rule of merging on a track's
  own checks). A finished track's pull request must have its GitHub checks `verify` and `e2e`
  green on its head commit, and its branch must contain the current `main`. Then send the
  owner's conversation "merge request: track <id>, pull request <n>, head <sha>, GitHub checks
  green" with the lines for the owner; it merges and answers "merged <sha>". Red checks: the
  track repairs the cause (never by loosening a test) and pushes again. No clean-copy run and
  no local browser suite before a merge; tracks keep their step gates. The deferred full run is
  `main`'s run 48070982257; a failure there becomes a repair track of priority 1.
- **Merge.** The chain session does not merge (its permission system refuses it, and the
  owner decided on 8 December 2026 that the owner's conversation merges). Track T00 is merged
  before any other track: a track that reports earlier is told "wait for T00". When a track
  reports "ready to merge", one pull request at a time, in the order they must merge:
  - Check it merges cleanly (`gh api repos/Abdes77/System_infra/pulls/<n>`: `mergeable` true);
    if not, answer the track "main moved, merge again".
  - If GitHub runs jobs: every check of its head must be `completed` with conclusion
    `success` (`migrate` is `skipped` on a pull request by design), the runs including
    `verify` and `e2e`. While GitHub starts no jobs: run "The clean-copy gate".
  - If a check fails, tell the track what failed and to repair it. Never merge red, never
    weaken a check.
  - When it passed, send the owner's conversation: "merge request: track <id>, pull request
    <n>, head <full sha>, clean-copy run passed" (or "GitHub checks passed"), plus the lines
    for the owner. It answers "merged <sha>" or says why not.
  - On "merged": answer the track "merged"; merge `origin/main` into `claude/final-build`;
    update `autobuild/tracks.json` and "Where the chain is"; start the tracks this unblocks;
    report to the owner as "Reports to the owner" says.
- **The clean-copy gate** (while GitHub starts no jobs). A fresh clone in a new folder of the
  scratchpad; `git checkout origin/main`; `git merge --no-ff --no-edit origin/<track branch>`
  (a conflict: "main moved, merge again"); then `pnpm install --frozen-lockfile`,
  `pg_ctlcluster 16 main start`, `pnpm db:setup`, and what the workflow runs for a pull
  request into `main`: `pnpm db:migrate`, `pnpm verify`, `pnpm test:e2e`,
  `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`. Run
  it in the background; stop every server afterwards; delete the folder. Write the result to
  `autobuild/merge-checks/<track id>.md` on `claude/final-build`: the sha of `main` and of the
  track, each command with its exit code and test counts, the duration. Every command must
  exit 0. When GitHub starts jobs again (a run that actually executes), go back to the GitHub
  checks and say so in `autobuild/CHAIN_LOG.md`.
- **Keep `main` whole.** After every merge, `main`'s own `verify` check must be green. If it is
  red, the next thing that runs is a repair track.
- **Check-in.** A scheduled task fires into the chain session every hour. On a check-in:
  `git pull --no-rebase`, `node autobuild/tracks.mjs`. For a running track with no commit for
  three hours, or whose session is idle with a failed last turn (`get_session`):
  look at its session (`get_session`, `list_events` with kinds `["result"]`); send it one
  message asking it to continue from `autobuild/CHAIN.md`; if it is dead, start a new session
  on the same branch with the same prompt plus "The track was started before; continue it:
  `node autobuild/ab.mjs takeover`, then carry on." Start every track that can start, and the
  designs that are due. If sessions keep stopping at the usage limit, lower `max_running` in
  `autobuild/tracks.json` by one and tell the owner.
- **The end.** When every track of `autobuild/tracks.json` is merged: delete the check-in,
  and send the owner the final report: what was built, each KPI with target and reading, what
  is not met or not verified, and the first lines of `docs/HUMAN_TODO.md`, which are theirs.
- Other sessions of the owner may change `main`. Tracks pick the changes up when they close.

## Where the chain is

See `autobuild/tracks.json` (the list and state of every track) and `node autobuild/tracks.mjs`.
Designs (8 December 2026, 08:00 UTC): every part is designed (0 to 21, 30 to 34), on Opus for
parts 8 to 33. Each design cut its part into tracks (`autobuild/tracks.json`); the tracks that
need nothing unmerged wait only for a free place. No designer is left to start.

## Tenant tables and the restore manifest (10 December 2026)

Once TRST1 is merged, every new tenant table must be classified in its `TENANT_TABLES` manifest (restore, keep, counter, guard or transient; `docs/design/part-38.md`); its coverage tests fail otherwise. Tracks that merge after TRST1 classify their own tables at their main merge.

## Postponed until the weekly reset (owner, 11 December 2026)

Until Tue 15 December 16:00 UTC only TPERF, TNAV2, TRST1 and TINB run; TDSN, T07D, T08E and T10B pause after their current step; nothing new starts except a priority-1 repair of a red main. At the reset: resume the paused tracks first, then the normal order (TINB2, TINB3, TINB4, then the rest).

## Scope from 15 December 2026 (owner)

Only these tracks start or resume from Tue 15 December 16:00 UTC: TVSP, TDSN, T10B, T07D (after TVSP merges); TINB2, TINB3, TINB4; TKNW, TKNW2, TSCH, TSCH2, TOAU, TINT, TINT2, TEVL, TEVL2, TSET, TWEM, TOBX. No other track starts. When all of these are merged or blocked, the chain session disables its hourly check-in and tells the owner's conversation.

## Reuse before port (owner, 15 December 2026)

TINB2 to TINB4 and every part 37 track first check main for what already exists and reuse or extend it; they port from Customer-Support only what is missing, replan to drop duplicating steps (DECISIONS line "reuse existing <thing> instead of port"), and reviewers flag any duplicate implementation as a MUST (builder rule 15).

## Part 37 modules wait for TVSP (15 December 2026, owner's conversation)

The part 37 modules (TKNW, TKNW2, TSCH, TSCH2, TOAU, TINT, TINT2, TEVL, TEVL2, TSET, TWEM, TOBX) start only after TVSP (verify speed) has merged, because until then every gate's `pnpm verify` runs over its 1,000 s limit. T07D resumes at the same moment.

## Run in parallel (owner, 16 December 2026)

When TVSP merges, resume or start every track of the 15 December scope whose needs are met, all
at once (12 at that moment: TDSN, T10B, T07D, TINB2, TINB3, TKNW, TSCH, TOAU, TINT, TEVL, TSET,
TOBX), and start TINB4, TKNW2, TSCH2, TINT2, TEVL2 and TWEM as their needs merge. `max_running`
is 14. Nothing outside the 15 December scope starts. If the weekly usage limit is hit, tracks pause
cleanly and resume after the next reset. TKNW2 no longer needs T13C (owner's conversation, 16
December): it reuses the existing model adapter and starts once TKNW merges.

## Chain B (owner, 17 December 2026)

A second Claude account runs "chain B" on branch `claude/final-build-b` and merges its own pull
requests into main. Its tracks have state `external` and `owner: "chain-b"` in `tracks.json`
(their earlier state is kept in `prev_state`); `tracks.mjs` never shows them as startable. This
chain never starts, plans or merges them. Chain B cannot message this chain: coordinate only
through git. When main contains a chain B track's work, set that track to `merged` here so the
needs of other tracks see it. None of the 15 December scope needs a chain B track.

## Start before TVSP merges (owner, 17 December 2026)

The part 37 modules start without waiting for TVSP. Each plans and builds, merges main before its
first verify gate, and if TVSP is still not in main at that gate pauses cleanly (no retries used,
no limit raised, nothing skipped), keeps the step's work as a patch and tells the chain session. It
resumes as soon as TVSP merges. This replaces the section "Part 37 modules wait for TVSP".

## Scope from 17 December 2026 (owner)

The scope is the 15 December list plus the scaling groups TS6A–TS6E, TS7A–TS7F, TS9A, TS9M,
TS9B, TS9C, TS10A, TS10S and TS10B, started as needs are met and places free (`max_running` 14).
Accounting (parts 14–18), the chain B tracks and TCH stay out. Tracks that need a chain B track
(T06A, T11A, T11F) wait until main has it. Order among the startable scaling tracks: TS7D, TS9M,
TS6A, TS7A, TS9A, TS10A.

## Room in the acceptance time budget (merge session, 17 December 2026)

No acceptance suite is ever dropped, and the caps (core 12,600 s, extras 16,200 s) are never
raised. A track that needs room for a new suite lowers the timeouts of suites that run far under
theirs: run each such suite, keep every new timeout at least 1.5 times its measured wall time, put
the measurements in the step report and a DECISIONS line, and never change `minPassed`.

## Keep going (owner, 18 December 2026)

Tracks do not pause, and the chain session does not move them to new containers, for small
things. Flaky tests outside the track, timings near a limit and minor review notes go to
autobuild/FINDINGS.md and the step report, and the track goes on; a gate that timed out is simply
run again. Limits are unchanged.

## Finding ids (chain, 18 December 2026)

A track takes finding ids at its last merge of main: the next free id after what main then has,
with a DECISIONS line if it renumbers. Ids are never reserved across tracks.

## Merge lock (merge session, 18 December 2026)

When a track has re-merged main for 2 or more rounds without landing, the chain session tells the
owner's conversation, which sets a merge lock for chain B (file MERGE_LOCK on its branch, with a
holder and an expiry) and merges that track as soon as its request arrives. Meanwhile the chain
session sends no other merge request.

## On the board (22 December 2026)

Chain A joined `autobuild/COORDINATION.md` on 22 December 2026. For its tracks this means:

- a track session does not merge main again and again and sends no merge request: when it has
  closed (closing checks passed, archived, pull request open) it tells the chain session, with a
  `Deploy:` line; the chain session puts the pull request in the lane and tells the track when it
  is at the head. Then the track merges main once, runs typecheck, lint, check, the tests of the
  packages it changed and the two `--reviewed` checks, and pushes; the chain session merges on
  green `verify` and `e2e`;
- step gates are planned as `autobuild/CHAIN_C.md` difference 8 says, until `pnpm verify` is back
  under 1,000 s;
- finding ids, KPI ids and HUMAN_TODO ids carry the track id;
- the order of 21 December (docs/DECISIONS.md) holds TINT and TINT2.

This replaces "Merge lock", "Finding ids" and the merge requests to the owner's conversation.
