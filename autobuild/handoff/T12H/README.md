# Hand-over of track T12H (chain F)

Written 25 December 2026, 02:12 UTC. Pull request 221 (draft). Check-in trig_01ASCpkdMoH1kVLoAZGyJw7S.

- **Done:** plan (three rounds of review), two held test files, `ab.mjs init`.
- **Open:** T12HS01 is being built (attempt 1); nothing of it is reviewed.
- **Next commands:** when the builder of S01 has ended, `node autobuild/ab.mjs gate --wait 540`, then
  its review (`fable`, `high`) and the gate again. Then install the corrected plan:
  `rm autobuild/steps/T12HS02.md`, copy `plan.json`, `steps/`, `INVENTORY_T12H.md` and
  `PLAN_REVIEW.md` from `autobuild/handoff/T12H/plan3/` over `autobuild/`, `node autobuild/ab.mjs
  replan`, delete `plan3/`. A last adversarial reading of S02a to S07a and S16a was running when
  this was written; its findings go into the briefs first.
- **Verify:** GitHub's job `verify` on exactly the step's commit closes a step; write the line in
  `autobuild/GITHUB_VERIFY.md`. Push once per step (a push cancels the run before it).
- **Never** count KINB9's red as green (ruling of the chain session, 25 December 2026).
