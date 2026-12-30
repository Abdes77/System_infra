# TIP8 at rest (30 December 2026)

Rest until Tuesday 5 January 2027, 21:03 UTC (the chain session wakes the track). Branch `claude/final-build-tip8-d`, track session of chain D.

**Closed and pushed, 6 of 21:** S01, S03, S04, S02, S05, S06b (in place of S06, whose brief was wrong). Milestones M0 and M1. Main c7222eda3e is in the branch.

**Half built:** S08 (one plan for all changes of pins). Its code is built; its work as a patch is `autobuild/handoff/TIP8S08-unfinished.patch` until its gate has passed. When `git log` shows a commit "TIP8S08: One plan for all changes of pins", the gate has passed and the patch is gone.

**Owed**
- S08: the gate if it has not run, then its independent review. The reviewer looks by itself at the line changed in `packages/config/src/delegation-check.ts`: it is outside "Owns" and helps to decide which rights a person may hand on.
- S17's review of rights and isolation goes to an unseen Opus at high, with a line in `autobuild/FABLE_OWED.md`.
- `portal-users.test.ts` ("hold the portal user id and never an address") can go over 5 s in a whole run (TIP8-F06-4, sent to the chain session).

**To go on:** in a new container `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`; then `node autobuild/ab.mjs status`, `resume`, `next`. With S08 not committed: `git apply` its patch first, then one whole verify and the builder's report. Main is merged between two steps, with the run paused; own `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `steps/TIP8*`, `reports/TIP8*` stay, `docs/DECISIONS.md` keeps both sides.

**To tell all tracks when it lands**
- A company's pins start with a base; an upgrade never takes a pinned template out (`pin_removed`). A test with a template of its own starts its workspace on it.
- The text of a layer is read through `layersOf` alone; the check `one-layer-door` refuses `template_version(`, `layer_versions(` and a read of `platform.template_versions.doc` elsewhere.
- Module tracks (parts 49 to 57) start when S09 is pushed. Until S07 a rollback of a module is not guarded; until S09c an install by a user is refused when it changes a role somebody holds; until S09b only the same command ends a crashed install.
- Installing does not judge `archived_at` or `offered_to` of a layer: whoever lets a company choose (TIP4) asks both.
