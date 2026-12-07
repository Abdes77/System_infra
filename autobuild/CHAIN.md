# The build chain: from the MVP to the final version

This file is the procedure of the unattended build of everything left in
`docs/plan/ROADMAP.md`. The work is cut into **tracks** (`autobuild/tracks.json`): a part of
`docs/plan/BUILD_ORDER.md`, or one work group of a part where splitting it lets more work run
at the same time. Tracks whose prerequisites are merged run **in parallel**, each in a cloud
session of its own, on a branch of its own. One session, the **chain session**, schedules the
tracks and merges each finished track into `main`.

- If you are the chain session (or were asked to continue the chain): read "What the owner
  decided", "The chain session" and "Where the chain is".
- If you are a track session: read everything except "The chain session".

## What the owner decided (7 December 2026)

- **Scope:** all the way to the final version: every part of `docs/plan/BUILD_ORDER.md`, then
  the groups that wait for a trigger (S6, both parts of S7, S9, S10, F14).
- **Delivery:** each finished piece is merged into `main` by the build itself.
- **No questions.** The owner is not prompted again. An open point is settled by taking the
  default written in the plan documents and writing one line in `docs/DECISIONS.md`.
- **Speed:** as many things as possible run in parallel.
- **Fable is not put first.** For a few hours on 7 December 2026 the work that runs on Fable
  was done ahead of everything else; the owner withdrew that the same evening. Work now runs
  in the order the tracks need it. Fable is used only where this file names it, never ahead
  of need, and the chain session runs at most two Fable agents at a time.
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
   track's branch, `verify` `pnpm verify`, `verify_timeout_s` 900, `max_attempts` 4, `models`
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
   e. Wait until every check of the pull request has succeeded (read them with
      `gh api repos/Abdes77/System_infra/commits/<head sha>/check-runs`; the log of a failed
      job: `gh api repos/Abdes77/System_infra/actions/jobs/<job id>/logs`). If one fails,
      repair as in c, push, wait again; after three failed rounds go to step 7.
   f. Send the chain session (`session_016VpDmoj9LKrAA4t9znidnm`) one message with
      `send_message`: the track id, the pull request number, "ready to merge", and at most six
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

## The chain session

- **Schedule.** A track starts when every track in its `needs` is merged, its prepared
  material is in `autobuild/specs/<track id>/` on `claude/final-build`, and fewer than the
  allowed number of tracks are running (start with 6; lower it when sessions keep hitting the
  usage limit). To start one: push `claude/final-build` to the new branch
  `claude/final-build-<track id>`; create the session (title
  `Final build <track id>: <name>`, model the current Opus id, effort `medium`, `source_url` the
  repository, `source_revision` and `outcome_branch` the track's branch, tags
  `["autobuild", "final-build"]`, prompt: "You are a track session of an unattended build in
  this repository. Your track id is <track id>. Nobody is watching this session and nobody can
  be asked anything. Read autobuild/CHAIN.md and do what its section "A track session, step by
  step" says, to the end."); write the session id and the state into `autobuild/tracks.json`.
- **Prepare in time.** A part is designed shortly before its first track can start (the
  tracks it needs are running or merged), not earlier: one agent per part (`fable`, `high`,
  the brief is `autobuild/kit/design-brief.md`) writes `docs/design/part-<NN>.md` and
  `autobuild/specs/<track id>/SPEC.md`. At most two designers run at a time. A design that
  was interrupted is taken up again when its turn comes.
- **Merge.** Track T00 is merged before any other track. When a track reports "ready to
  merge": check that every check of its pull request
  succeeded and that it merges cleanly; merge it with a merge commit (not squash); answer the
  track "merged"; merge `origin/main` into `claude/final-build`; update `autobuild/tracks.json`
  and "Where the chain is"; start the tracks this unblocks; tell the owner in at most six lines
  what is new, the KPI readings, what is not met, what they must do themselves. If the pull
  request does not merge cleanly, answer the track "main moved, merge again".
- **Keep `main` whole.** After every merge, `main`'s own `verify` check must be green. If it is
  red, the next thing that runs is a repair track.
- **Check-in.** A scheduled task fires into the chain session every three hours. On a
  check-in: `node autobuild/tracks.mjs`. For a running track with no commit for three hours:
  look at its session (`get_session`, `list_events` with kinds `["result"]`); send it one
  message asking it to continue from `autobuild/CHAIN.md`; if it is dead, start a new session
  on the same branch with the same prompt plus "The track was started before; continue it:
  `node autobuild/ab.mjs takeover`, then carry on." Start every track that can start. Delete
  the task when the last track is merged.
- Other sessions of the owner may change `main`. Tracks pick the changes up when they close.

## Where the chain is

See `autobuild/tracks.json` (the list and state of every track) and `node autobuild/tracks.mjs`.
Designs (7 December 2026, 20:45 UTC): parts 0 to 5 and the languages group (part 34) are
written. Part 7 is being written. Parts 6, 12 and 14 were interrupted by the usage limit and
are taken up again when their turn comes (part 6 next); a partly written `docs/design/` file
of theirs is not a design yet.
The MVP run is `autobuild/archive/mvp/` (111 steps, merged with pull request 1). The plan
documents were corrected on 7 December 2026 (pull request 3).
