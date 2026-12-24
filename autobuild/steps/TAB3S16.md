# TAB3S16 · Documents

## Outcome

The next builder finds how the brake works and how to add a hard limit; staff find what to do when a version went back; the owner finds the one thing he can write. The documents say what the code does now, with the readings the gate of TAB3S15 recorded.

## Read

- autobuild/steps/TAB3-common.md; autobuild/kpi.json, the entries KTB1, KTB2, KTB2-results, KTB3, KTB4, KTB4-tick (when it is there), KTB7, KTB8, KTB9, K1, K2, K4 (**every figure you write comes from here**: the gate of TAB3S15 measured once more after its report was written); autobuild/reports/TAB3S15.md for `Deploy:` and `Not verified:`
- of autobuild/reports/TAB3S*.md the lines `Settled details:`, `For later steps:`, `Screen:`, `Findings:`, `Deviations:`, `Judged:`, `Merges:`, `TAB2 file:` (take them with grep); autobuild/reports/TAB3-merge-main.md and TAB3-merge-TAB2.md, what the merges decided
- packages/server/src/experiments/index.ts, packages/server-admin/src/experiments/index.ts, packages/experiment-rules/src/policy.ts, the comments at the head of arm.ts, apply.ts, watch.ts
- (TAB1's sections below are there; TAB2's are made by its step TAB2S12 and come with its closing: until then only its lines in other sections are there) docs/ARCHITECTURE.md: the section "Tests of everything (track TAB1)", what it says of the figures, and the list of `## ` headings; docs/HOWTO.md "Make a thing testable" and "Add an alert rule" (the form); docs/RUNBOOK.md, its last section; docs/HUMAN_TODO.md, its list of `## ` headings and one item; autobuild/UI_DEFERRED.md, "Track TAB1 (the test engine), added by TAB1S13" (the form) and its last section; docs/BUILD_REPORT.md, its last section

## Owns (added lines and sections only)

- docs/ARCHITECTURE.md: last section `## Tests of everything: limits, applying and going back (track TAB3)`, and the import line of `experiment-rules`
- docs/HOWTO.md: last section `## Add a hard limit`; docs/RUNBOOK.md: last section `## A version went back (track TAB3)`; docs/BUILD_REPORT.md: last section `## Final build, track TAB3`
- docs/HUMAN_TODO.md: item `43-1`; docs/DECISIONS.md: lines in `## Final build, track TAB3`; autobuild/UI_DEFERRED.md: last section `### Track TAB3 (limits and going back), added by TAB3S16`

## Do not change

- Any code, any line another track wrote.

## Interfaces: what each document says

- **ARCHITECTURE**: the way of one act (read, guard, draw, check, touch) and what is given when something cannot be read; modes and who may apply; the list, its one writer, revisions and what an old revision does; the start's confirmation; apply, watch, undo in both homes with their transactions; the ticks and their order as `PLATFORM_TICK_STEPS` and `TENANT_TICK_STEPS` have it, with TAB2's steps where the merge put them and why; that a watched winner stands in for an old version a limit stops, and when nothing is given all the same; where TAB2's verdict comes in (which function, over which connection, with which clock; what an apply does when the figures change meanwhile), without describing the figures themselves: that is TAB2's section; tables with their restore treatment; what a tenant's staff alerts can and cannot see; the measurements.
- **HOWTO "Add a hard limit"**, at most 40 lines: a limit of the code and one of the staff with a worked example of a kind that does not exist (marked as such); the fact is shipped together with the limit; every act needs one, because an act that no limit names is refused for the version in use too; `per: 'currency'` needs the fact `currency`; `per: 'currency'` and `currencies`; `subjects` and `amounts`; `registerPlatformApply` and `registerTenantApply` with a safe `undo` and `finish`; the tests and KPIs to run; that a condition never stands outside `packages/experiment-rules`.
- **RUNBOOK "A version went back"**, for staff, in plain words: each of the seven alerts (TAB2's `experiment_figures_missing` has its own text: name it, do not repeat it), what already happened by itself, what to look at, and what can be done; for `experiment_none_allowed` its two meanings (nothing was given, or a watched winner stood in and there is nothing to go back to); an undo that was blocked; how to switch testing off for all, a kind, a tenant (`experiments.switch`), and that nothing can be started until it is on again.
- **HUMAN_TODO 43-1** (no condition for anything): the owner or his staff write the hard limits of `price`, `offer` and `plan` (`experiments.limits.save`; the price floor follows C10), once TAB5 has registered these kinds. Until then the AI applies nothing there, and each test of a price or an offer asks a staff member to confirm its amounts. Say how to confirm that it is done (`experiments.kinds.list` says `complete`).
- **UI_DEFERRED**, rows in the file's columns: *Limits and modes*: `experiments.kinds.list`, `experiments.kinds.setMode`, `experiments.limits.get`, `.save`, `.history`; *One test*: `experiments.decide`, `experiments.undo`, `experiments.applies.list`, `experiments.start` with `confirm`.
- **DECISIONS**, one line each, unless a step or the merge of TAB2 wrote it already, checked against the code: what the `Judged:` lines of TAB3S14a and S14b decided; `p_never`; `experiment_touch_counts`; no caller hands over a verdict; a stop of a watched winner takes it back first; `in_test` for an apply or undo beside an open test of the subject; the start compares `a` with what is in use; nothing starts while it is switched off (`switched_off`), and every act asks the switch all the same; the AI's two limits also bind a test it only started or rewrote; codes of at most 80 characters and what `defineTestKind` refuses for it; `rev` of a mode or list starts at 0; `return_wanted` in 4323 and 4324; the added functions of `packages/experiment-rules`; a touch while `waits` drops (taken by default; TAB3S03a wrote it); the one lock order; a stop with `applied` finishes and every other outcome undoes first; a list is checked against the old version of a watched test too; the nil id of a touch without a test; the two reserved `engine.` codes; the start sets `watched_until`; the confirmation changes no `rev`; `platformApiIn` and why a platform transaction takes no second connection; the start takes the subject's lock before the test's row; `by` of a tenant's functions, and closing acts as `watch`; a draft the AI only started is one of the AI; the two checks and two indexes on the applies; a touch never counts on another owner's row; a visitor and the person noted at the very same moment may both count; the seam `kinds` of the tick; the order of the steps of both ticks with those of TAB2; `no_guard` now means an act without a limit; `subjects`, `currencies`, `amounts` of a kind; a tenant kind never confirms amounts; the engine's two limits count in parts of 10,000; a blocked undo ends the test as `stopped`, `undo_blocked`; the mode of a tenant's apply is read in another database; `off` and `on` events give `offMs`; acts are not counted, units stand for them; a silent watch of a tenant has no alert; `watchTenantTest`; a watched winner stands in for an old version that a limit stops (TAB3S09b, taken by default, it changes design 5.1); `defineTestKind` refuses a key `automation:…` of another family; new shares cannot take a watched winner to 0; the order of the steps of this track; KTB 7 to KTB 9 are not in the acceptance list.
- **BUILD_REPORT**: what was built, that nothing changes for people using the app, steps with status, KPIs with target, reading and verdict, what is not verified, the `Deploy:` line of TAB3S15.

- From TAB3S07 and its review: ARCHITECTURE and HOWTO name `Confirm.amounts`, that `allowed` of a page may come without `a`, that a kind of the platform needs `subjects`, `engineLimitsHold` among the rules, that a save of a list asks every act a limit names (not only the kind's `acts`), and that a key `automation:…` belongs to the family `automation`.

## Done when

- every section above is there under exactly its heading; every file, function, procedure and command named in the new text exists (search each)
- `git diff` shows only added lines in the seven files
- `node tools/verify.mjs --only check` exits 0; `pnpm test tools/checks` passes
- the report has `Documents:` (the seven files), `For the chain session:` (at most twelve lines: what TAB2, TAB4, TAB5, TAB6, TWS and part 44 must know, first of all: that the verdicts of TAB2 are connected here and where, that KTB 7 and KTB 8 ran with stored figures, that a kind's hand changes take `lockSubject`, and what of `main` this branch has not seen), `Not verified:`, `Rule 14:`
- one full `pnpm verify` exits 0, last; the report has `Verify: exit 0 in <n> s`

## Out of scope

- Measurements, repairs, the archive, the message "ready".
