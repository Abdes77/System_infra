# TAS1 · hand-over

Branch `claude/final-build-tas1`, run in `autobuild/` (`state.json`, `plan.json`, `steps/`, `reports/`). Between two steps everything is pushed; what a builder had not reported is only on its machine and is built again.

## Go on

1. `pg_ctlcluster 16 main start`; `git status` must be clean; `node autobuild/ab.mjs status`, then `takeover --lean` when another session goes on, `resume` when paused, `next`.
2. A brief or the plan is changed only between two steps: `ab.mjs pause` while the review's gate runs, copy, `ab.mjs replan` (it commits), push, `resume`, `next`.
3. A full verify takes 40 to 45 minutes here. `limits/status.test.ts` was red once by the order of files.

## Where it stands (25 December 2026, 23:55 UTC)

- **Paused for the account's weekly limit: no agent before Thursday 31 December, 13:00 UTC.** After it: `pg_ctlcluster 16 main start`, `ab.mjs resume`, `ab.mjs next`, which gives **the review of TAS1S04c** (opus, high). S04c is built, its gate passed, it is pushed; its full verify ended with exit 0 in 4,708 s and is the first one on the merge of main c235e15c79. The first run was red in three files: two were tests of this step, `restore/swap.test.ts` was green alone and in the second run.
- 15 of 31 steps are done. Then S04b, S03d, and S05 when main has pull request 272.
- For the review of S04c: a `continue` that takes a waiting turn before its count is refused can make one model request that is not counted; both limits refuse also while a workspace's limits are only observed, unlike `docs/HOWTO.md`.
- **Between S04c and S04b, before `replan`**: in `steps/TAS1S07.md`, paragraph `permitSchemaOf`, add: `readOnly` is also every field the store fills itself (`readonly`, `computed`, `autoNumber`, and system columns the store drops on a write; finding `T15Dcards-S2`), asked of the one place T15D's repair of `recordCard` uses, no second list; tests: over every field of the CRM and finance types, whatever the store does not keep from a create or an update is `readOnly` here, and an order that names such a field is asked.

- 26 December: T15D's two card repairs are in main (pull request 272, merge `f8100f0f8`), so S05 no longer waits; merge that main between S04c and S04b. The rule for `readOnly` in S07 is `filled` of `assistant/names.ts` (`CardType`).

## Open

- **S05 waits for T15D's repairs of two cards** (`T15Dmerge9-S1`, `-S2` in `FINDINGS.md`) before `use_action` calls `runAction`: approved, they come to main with pull request 272; chain F's chain session or T15D's session says when.
- **S07 repairs TAS8's reader itself** (F-94, a longer name beside the typed one); TAS8 changes that file no more.
- **S13's review** is the one Fable review of the track: after its build passes, before its review is issued, add `fable` to `models` and set its review to fable, high.
- `assistant.autosave` stays off outside the test tenant while KAS11 is missed (0 of 40 free requests are saved unasked).
- Owner: `46.TAS1-1` (live check with an AI key) in `docs/HUMAN_TODO.md`; `46.TAS1-2` comes with S12b.
- Closing: `CHAIN.md` step 6; migrations 4610 to 4613; the pull request is a draft first.
