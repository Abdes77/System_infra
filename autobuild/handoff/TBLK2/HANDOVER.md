# TBLK2: hand-over, 1 January 2027

Part 60, a module's own data as a source for the blocks. Steps 1 to 8 of 16 are built, reviewed and ready to land by
themselves (called part A). Steps 9 to 16 are not begun. The track rests by order 1343 until 5 or 7 January 2027.

Read: CLAUDE.md, your chain's file, autobuild/CHAIN.md ("A track session"), this file, then the run in
`autobuild/archive/TBLK2A/` (plan, SPEC, briefs, reports). Never name the archive `TBLK2` before all 16 steps are done:
that name says the whole track is merged.

## Take it up again

On a new branch from `main` once part A is in it (or on `claude/final-build-tblk2-f` after a merge of `main`):

    git mv autobuild/archive/TBLK2A/{plan.json,state.json,SPEC.md,PLAN_REVIEW.md} autobuild/
    git mv autobuild/archive/TBLK2A/reports/* autobuild/reports/ && git mv autobuild/archive/TBLK2A/steps/* autobuild/steps/

Set `branch` in `autobuild/plan.json`, commit, then `node autobuild/ab.mjs takeover` (another session) and
`node autobuild/ab.mjs resume`. Edit briefs only while the loop is paused, then `replan`, `resume`, push.
Merge main with `keep-own` as the head of `steps/tblk2.sh` (in the archive until it is moved back) says, never with a plain `git merge`
that is committed unseen. Measure the first load after every merge.

## What stands

- Nine views, each with exactly the rights of the procedure beside it: `members.all`, `members.invitations`,
  `members.seats`, `roles.all`, `people.all`, `audit.entries`, `inbox.leads`; for staff `tenants.all`, `plans.all`.
- The makers `sqlView`, `listView`, `oneView`, `recordView` and those for staff; the browser side with `useRows` and reading
  ahead. No page and no block uses a view yet, so nobody sees a change. No migration, no variable, no feature key.
- The required independent rights review was done early, on steps 1 to 8, on ffc68400fb. One must and one should, both
  repaired (fcd3edea8b) and checked by another reader: `reports/TBLK2.rights.md`, test `review-60.test.ts`.

## What changes in the steps that are left

- **S09 attack cases:** as briefed. The review says what rests on reading and the twin tests only until then: a cursor, an
  id and a param of another tenant; a user of the portal; a support session.
- **S10 speed:** as briefed. Nothing is measured yet.
- **S11 review:** part A is reviewed. What is left to review is what changes after 4321c84b0e in rights or isolation; a small
  change needs an independent reader, not the whole examination again. The brief says "whole": cut it first.
- **S12 repairs,** open low points:
  1. `packages/server/src/module-views/sql.ts`, `givenRequest`: an async `where` or `hidden` (only with a cast) is refused, but
     leaves a rejected promise nobody waits for. Give it an empty `catch` and throw a plain error.
  2. `packages/runtime/src/data/modules.ts`, `unread`: after the code or the catalogue failed to load, a block shows `error`
     while the next load runs, and a block that stays on screen never tries again by itself. Drop `failed` when a new
     load begins, after the render and not in it; if wanted, one timed retry.
  3. Comments say, and nothing checks: values of `order` go into a readable cursor; `lookups` and subqueries must name the
     tenant themselves; nothing ties a view's feature and grant to those of its twin; a `staffListView` or `staffOneView`
     of one customer must call `customerDb`.
- **S14:** `mergedAmong` in `procedures/views/inbox.ts` is a copy of a statement in `inbox/leads.ts`; take an export if there is one.

## For other tracks

- TUI02: `detail` is no column of `audit.entries`. Main's rule of 1 January for the details of a posted invoice
  (`procedures/audit.ts`) therefore needs nothing in the view; whoever adds `detail` must bring all of `auditDetailsFor`.
- TBLK7 adds role ids for its form. TBLK11: `tenants.all` has no search by free text.
- TBLK5, TBLK6: `useRows` over records answers `unavailable` on an assistant's screen until `readingRuntime` passes
  `recordTypes`; system fields are no columns.
- Who changes the hooks in `runtime/src/data/modules.ts` changes `modules/access.ts` too.
- Who changes a procedure named as a twin above changes its view; `packages/server/test/module-views/twins.test.ts` and
  `packages/server-admin/test/module-views/views.test.ts` compare them.
