# TIP8 at rest (30 December 2026)

Rest until Tuesday 5 January 2027, 21:03 UTC (the chain session wakes the track). Branch `claude/final-build-tip8-d`, track session of chain D.

**Closed and pushed, 6 of 21:** S01, S03, S04, S02, S05, S06b (in place of S06, whose brief was wrong). Milestones M0 and M1. Main c7222eda3e is in the branch.

**Half built, open:** S08 (one plan for all changes of pins). Its code is complete and its own tests pass; the builder's report says BLOCKED. The gate was **not** run, so the step's one rescue is not used. Work and report: `autobuild/handoff/TIP8S08-unfinished.patch`.

**What blocks S08:** `apps/admin/test/wave.test.tsx`, "has words for every kind of issue of a configuration", is red every time. It came with main (TUI19, merged as c84cb16999) and wants a text `wave.issue.<code>` for each code; the eight codes of TIP8S01 have none: `invalid_order`, `two_bases`, `already_pinned`, `not_a_pack`, `pin_removed`, `older_version`, `layer_has_data`, `requires`. They belong in `packages/i18n/locales/en.json` and `ar-XB.json`, which S08 may not touch. Every whole verify of this branch is red until they are there. The wording is proposed in the builder's report.

**First thing on waking:** run the gate (it records the block), then replan S08 as S08b: the same step with the two catalog files taken out of `protect` for these eight texts alone, `apps/admin/test/wave.test.tsx` added to its gate's test run, the patch as its start (as was done for S06b). Then one whole verify and the review. After each merge of main, run the tests of `apps/admin` and `packages/i18n` beside the static checks: they would have shown this at once.

**Owed**
- S08b: whole verify, gate, independent review. The reviewer looks by itself at the line changed in `packages/config/src/delegation-check.ts`: it is outside "Owns" and helps to decide which rights a person may hand on.
- S17's review of rights and isolation goes to an unseen Opus at high, with a line in `autobuild/FABLE_OWED.md`.
- `portal-users.test.ts` ("hold the portal user id and never an address") can go over 5 s in a whole run (TIP8-F06-4, sent to the chain session).

**To go on:** in a new container `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`; then `node autobuild/ab.mjs status`, `resume`, `next`. In a new container the working tree has none of S08: `next` issues it from the start, and its patch is the work. Main is merged between two steps, with the run paused; own `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `steps/TIP8*`, `reports/TIP8*` stay, `docs/DECISIONS.md` keeps both sides.

**To tell all tracks when it lands**
- A company's pins start with a base; an upgrade never takes a pinned template out (`pin_removed`). A test with a template of its own starts its workspace on it.
- The text of a layer is read through `layersOf` alone; the check `one-layer-door` refuses `template_version(`, `layer_versions(` and a read of `platform.template_versions.doc` elsewhere.
- Module tracks (parts 49 to 57) start when S09 is pushed. Until S07 a rollback of a module is not guarded; until S09c an install by a user is refused when it changes a role somebody holds; until S09b only the same command ends a crashed install.
- Installing does not judge `archived_at` or `offered_to` of a layer: whoever lets a company choose (TIP4) asks both.
