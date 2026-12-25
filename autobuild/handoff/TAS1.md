# TAS1 · hand-over

Branch `claude/final-build-tas1`, run in `autobuild/` (`state.json`, `plan.json`, `steps/`, `reports/`). Between two steps everything is pushed; what a builder had not reported is only on its machine and is built again.

## Go on

1. `pg_ctlcluster 16 main start`; `git status` must be clean; `node autobuild/ab.mjs status`, then `takeover --lean` when another session goes on, `resume` when paused, `next`.
2. A brief or the plan is changed only between two steps: `ab.mjs pause` while the review's gate runs, copy, `ab.mjs replan` (it commits), push, `resume`, `next`.
3. A full verify takes 40 to 45 minutes here. `limits/status.test.ts` was red once by the order of files.

## Open

- **S05 waits for T15D's repairs of two cards** (`T15Dmerge9-S1`, `-S2` in `FINDINGS.md`) before `use_action` calls `runAction`; chain F's chain session or T15D's session says when.
- **S07 repairs TAS8's reader itself** (F-94, a longer name beside the typed one); TAS8 changes that file no more.
- **S13's review** is the one Fable review of the track: after its build passes, before its review is issued, add `fable` to `models` and set its review to fable, high.
- `assistant.autosave` stays off outside the test tenant while KAS11 is missed (0 of 40 free requests are saved unasked).
- Owner: `46.TAS1-1` (live check with an AI key) in `docs/HUMAN_TODO.md`; `46.TAS1-2` comes with S12b.
- Closing: `CHAIN.md` step 6; migrations 4610 to 4613; the pull request is a draft first.
