# The build chain: from the MVP to the final version

This file is the procedure of the session that drives the whole build (the "chain session").
Everything left in `docs/plan/ROADMAP.md` is built as a chain of runs, one run per part of
`docs/plan/BUILD_ORDER.md`. Each run is a normal autobuild run (plan, plan review, build
session, report). Nobody is asked anything between the first run and the last.

If you are the chain session and your context was summarized, or you are a session asked to
continue the chain: read this file in full, then "Where the chain is" below, and carry on.

## What the owner decided (7 December 2026)

- **Scope:** all the way to the final version: every part of `docs/plan/BUILD_ORDER.md` in
  order, then the on-demand groups (S6, the standby region of S7, S9, S10, F14).
- **Delivery:** each finished part is merged into `main` by the build itself, without the owner.
- **No questions.** The owner is not prompted again. An open point is settled by taking the
  default written in the plan documents and writing one line in `docs/DECISIONS.md`.
- **Frozen contract tests:** standing consent (`docs/DECISIONS.md`, `OWNER:` line D11). A change
  is recorded (clause, reason, commit) and independently reviewed.
- **The build branch** is `claude/final-build`. No other branch is pushed, except through a
  pull request into `main`.
- Earlier answers are in `docs/REQUIREMENTS.md` (section 14 lists them) and the `OWNER:` lines of
  `docs/DECISIONS.md`. `docs/REQUIREMENTS.md` wins over every other document.

## What never happens

- No deploy, no DNS change, no migration or seed against a hosted database, no paid resource.
  The build touches the repository only. A missing account or key means: build against a
  stand-in, skip the live check, list it in `docs/HUMAN_TODO.md` with the command that runs it.
- No table or column is dropped or renamed. A table is replaced by a new table plus a reviewed
  online step; the old one stays.
- No test or check is weakened to get a pass (`CLAUDE.md`).
- No write to `.claude/settings.json`.
- A tool call the permission system refuses is not retried in another form.

## Folders

- `autobuild/` is the run in progress: `ab.mjs`, `RULES.md`, `ORCHESTRATOR.md`, `PLANNING.md`,
  `plan.json`, `state.json`, `steps/`, `reports/`, `failed/`, `PLAN_REVIEW.md`, `SPEC.md` (the
  spec of the part being built).
- `autobuild/kpi.json` holds the product's KPI readings across all runs. It is never archived.
- `autobuild/archive/<run>/` holds each finished run (`mvp`, `part-00`, `part-01`, ...).
  `tools/kpi/lib.mjs` (`isBuilt`) reads the state of every archived run, so a step that was
  done stays "built".
- `autobuild/kit/` holds the planner's examples (`plan.example.json`, `step-brief.md`,
  `kpis.md`).
- `autobuild/audit/` holds the audit of 7 December 2026: what is true in the code, which frozen
  clauses each work group changes, the fresh readings of the suites. Planners read the parts
  about their work groups.

## One run, step by step

Before the first run of a session: `pg_ctlcluster 16 main start`.

1. **Bring the branch up to date.** `git fetch origin main claude/final-build`, check out
   `claude/final-build`, `git merge --no-edit origin/main`. If the branch is missing on the
   remote (it can be deleted when its pull request is merged), push it again.
2. **Archive the previous run** if `autobuild/state.json` exists and is finished:
   `git mv` `plan.json`, `state.json`, `steps`, `reports`, `failed`, `PLAN_REVIEW.md` and
   `SPEC.md` into `autobuild/archive/<run>/`. Restore `autobuild/RULES.md` to the kit's version
   only if the planner asks; its "Environment" section normally carries over.
3. **Write the spec of the part**, `autobuild/SPEC.md`, yourself. It stands on its own:
   - the work groups and checklist items of the part, taken from `docs/plan/BUILD_ORDER.md`,
     `docs/plan/ROADMAP.md`, `docs/HUMAN_TODO.md` and the decision records they cite, as
     numbered requirements (ids `Q<part>.<n>`, so they never collide with R1 to R63 of
     `docs/SPEC.md`);
   - the KPIs (below) with targets and how each is measured;
   - what the part changes for people using the app, and how the change is made without losing
     data (`docs/plan/BUILD_ORDER.md`, "What interrupts people using the app");
   - the frozen clauses the part changes (`autobuild/audit/code-facts-and-contracts.md`,
     section B3) and the steps that must record and review each change;
   - repairs carried over from the previous run (blocked steps, missed targets);
   - what is out of scope.
4. **Plan.** One subagent, model `fable`, effort `high`. It reads `autobuild/PLANNING.md` in
   full, `autobuild/SPEC.md`, `CLAUDE.md`, `docs/ARCHITECTURE.md`, the decision records the spec
   names, `autobuild/kit/plan.example.json`, `autobuild/kit/step-brief.md`, and the code it will
   change. It writes, in this order: the design of the part as a section of
   `docs/ARCHITECTURE.md` or a file `docs/design/part-<NN>.md` (its choice, one home);
   `autobuild/plan.json` (`project` `erp-final-part-<NN>`, `branch` `claude/final-build`,
   `verify` `pnpm verify`, `verify_timeout_s` 900, `max_attempts` 4, `models` the four tiers);
   one brief per step in `autobuild/steps/`; the "Environment" section of `autobuild/RULES.md`.
   Step ids are `P<NN>S<nn>` (`P02S07`), never an id used by an earlier run. It runs
   `node autobuild/ab.mjs validate` until there are no errors and returns a short summary.
   Rules the plan follows on top of `autobuild/PLANNING.md`:
   - Fable builds nothing. Fable is for the design steps that carry a written reason and for
     the independent reviews of changes to tenant isolation, sign-in and permissions
     (`docs/REQUIREMENTS.md` section 12, `docs/plan/decisions/027-independent-review.md`).
     Fable at `xhigh` only for a design step with a written reason; never `max`.
   - Every change to tenant isolation, sign-in or permissions has a review step by an agent
     that did not see the work.
   - Every change to a frozen contract test has a step that writes the `docs/DECISIONS.md`
     line (clause, reason, commit).
   - Every migration is additive and passes `pnpm db:migrate` and the migration check; work on
     existing data is an online step that can be stopped and resumed, rehearsed by `pnpm kpi:k4`
     where it runs under load.
   - The last steps of every plan: the acceptance run of the part (the commands of "A part is
     finished when"), then the refresh of `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`,
     `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md` and the status table of
     `docs/plan/BUILD_ORDER.md`.
5. **Review the plan.** `node autobuild/ab.mjs validate` shows no errors. Three read-only
   critics in parallel (completeness and architecture: `fable` `high`; step design: `opus`
   `high`; model, effort and cost: `opus` `high`), each at most fifteen findings marked MUST or
   SHOULD. Send the findings to apply to the planning agent; it fixes and validates. Two rounds
   at most. Write `autobuild/PLAN_REVIEW.md`. Then `node autobuild/ab.mjs agents`,
   `node autobuild/ab.mjs init`.
6. **Hand off.** Create the build session: title `Autobuild run: final build, part <NN>`,
   model the current Opus id, effort `medium`, `source_url` the repository, `source_revision`
   and `outcome_branch` `claude/final-build`, tags `["autobuild", "final-build"]`, and the
   prompt of the skill: "You are the build session of an unattended autobuild run in this
   repository. The plan is already made and reviewed. Your job is to run it to the end without
   asking anyone anything; nobody is watching this session. Read autobuild/ORCHESTRATOR.md and
   follow it exactly, beginning with its section "Start"." Then
   `node autobuild/ab.mjs handoff <session id>` and do what it prints, except that the chain's
   own check-in (below) is kept. Set a 20-minute timer to see that the build session started;
   if it failed twice, `interrupt_session`, `node autobuild/ab.mjs takeover`, and run the build
   in the chain session as `autobuild/ORCHESTRATOR.md` describes.
7. **When the build session reports** (or the check-in finds the run finished): go to
   "Closing a part".

## A part is finished when

All of these hold on `claude/final-build`, read from the files, not from a report's words:

- `pnpm verify` exits 0.
- `pnpm test:e2e` and `pnpm test:a11y` pass (from part 0 on they are part of the gate).
- K1: 0 isolation leaks, every tenant table and every tenant procedure covered.
- K2: 100 % of the permission matrix.
- K3: filtered, sorted list page p95 at most 300 ms and grouped total at most 1,000 ms at
  2,000,000 records in one tenant among 1,000 tenants (missed in the MVP at about 570 ms; its
  repair is in part 1, checklist item 1.3).
- K4: 0 failed requests of at least 5,000 during the upgrade rehearsal, run again in every
  part that adds a migration or an online step.
- K5, K6, K7 at their targets (`tools/kpi/lib.mjs`).
- The part's own acceptance commands, named in its spec, pass.
- No step is blocked, and no security finding of the part is open at high.

## Closing a part

1. Read `node autobuild/ab.mjs status --remote` and `autobuild/kpi.json`. Do not read the
   agents' work.
2. If something of "A part is finished when" does not hold: plan one repair run for the same
   part (steps only for what failed; same procedure, short). At most two repair runs. What
   still fails after that is written into `docs/BUILD_REPORT.md` and `docs/HUMAN_TODO.md`,
   carried into the next part's spec as its first requirements, and the chain goes on.
3. **Merge into `main`.** Only when `pnpm verify` is green and no KPI is worse than on `main`:
   push `claude/final-build`; open a pull request into `main` titled
   `Final build, part <NN>: <name>` (body: what the part adds, what it changes for people using
   the app, KPI readings, what is not verified); wait for the `verify` check to succeed; merge
   it with a merge commit (not squash, so the build branch stays a part of `main`'s history).
   If the check fails, fix it with a repair run; never merge red. If the branch was deleted by
   the merge, push it again.
4. Update "Where the chain is" below, commit, push.
5. Tell the owner in at most six lines (in the chain session's conversation): the part, what
   is new, KPI readings against targets, what was not met or not verified, what they must do
   themselves (from `docs/HUMAN_TODO.md`), and that the next part has started. No question.
6. Start the next run.

## Check-in

One scheduled task fires into the chain session every three hours for the whole chain. On a
check-in: run `node autobuild/ab.mjs status --remote`. If a build session is running and has
made progress since the last check-in, answer in one line and stop. If the run is finished and
no report came, go to "Closing a part". If the build session is dead or stuck on the same step
for two check-ins, take the run over. If no run exists, continue this procedure from where
"Where the chain is" says. Delete the task when the last on-demand group is merged.

## Other sessions

Other sessions of the owner may change `main` (documents, launch work). The chain picks their
changes up at step 1 of each run. Nobody but the chain and its build sessions pushes to
`claude/final-build`.

## Where the chain is

| Part | Run | State | Merged into `main` |
| --- | --- | --- | --- |
| MVP | `mvp` | finished (111 steps) | yes (pull request 1) |
| 0 | `part-00` | being planned (checks and CI only; the plan documents were corrected and merged with pull request 3 on 7 December 2026) | |
