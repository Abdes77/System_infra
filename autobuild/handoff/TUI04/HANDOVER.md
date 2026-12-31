# Hand-over of track TUI04, 31 December 2026, 20:05 UTC (chain F)

Branch: `claude/final-build-tui04-f`, with a draft pull request of its own that takes the place of 308.

## Where it stands

- **28 of 28 steps closed and reviewed**; the run is archived in `autobuild/archive/TUI04/`. The rights reviews: `reports/TUI04S17.review.md` there.
- **To do:** the closing: main merged once, the checks, GitHub's full run on that head, "ready" to the chain session, which merges.

## Traps

- A gate judges every change of a protected file since the step was issued as the builder's. The track session's own corrections go in before the step is issued; if one was issued already and its agent never ran, `ab.mjs takeover` issues it again (S16 lost two attempts to this).
- The gate writes `autobuild/state.json` while it runs and commits it itself: never `git restore` or commit in between.
- `tui04-checks.mjs keys` reads the tests of `tools/seed` as well.
- After every merge of main: `git diff --stat origin/main HEAD -- autobuild/archive` shows nothing that is not ours, and our own `SPEC.md`, `plan.json`, `state.json`, `PLAN_REVIEW.md` are still there.
- `docs/contracts/configuration.md`: `frozen.mjs` refuses a merge line whose parent main also names. Then the older line becomes a change record; see the last two in `docs/DECISIONS.md`.
- The top groups of `packages/i18n/locales/en.json` stand in the order of `packages/i18n/src/init.ts`; `workflowEditor` before `sharing`.
- `packages/server/test/shell/entries.test.ts` and `apps/client/test/shell-of.ts` list every settings entry; main adds one now and then.
- `protect` lists hold git pathspecs with wildcards; compare with git (`git diff --name-only <commit>^ <commit> -- <pathspec>`), not by prefix.
- A failed gate deletes the step's report: commit it before.
- The browser files have 60 s in all; the scans wait 14 to 17 s for the worker on a fresh stack.

## Open, for whoever goes on

- For the chain session: `limit-names.ts` of TUI08 says "The platform's own limit" for an unset workflow limit without the figure (`TUI04S15.md` has the exact change); `docs/HOWTO.md` still says "once that screen is built" of the incoming addresses (S19); the signature recipe does not say that 429 also means the month's runs are used up; the close cross of every dialog is 16 px (`packages/ui`).
- In `autobuild/FINDINGS.md`: TUI04S08-F1 (a workflow cannot fill `json` inputs of a connector, medium), TUI04S09a-F1 (the kind of an action cannot be switched in the page editors, medium), TUI04S01f-F1; and tests of main that were red by chance: `shell-other-user`, `billing-change`, `lock-order`, `ads-wire-google/media`.
- `docs/HUMAN_TODO.md`: TUI04-1.
- `Deploy: no new variable, no migration, no new secret; all workflows.* keys stay off.`

## Closing, 31 December 2026

All steps closed, archived, the owed Fable review of TUI04S01d closed. Main `2efc83bb8f` and bundle 21
(`cd8892af03`) are merged. The track waits for its place in bundle 22: no push while it waits. After
"merged": delete the check-in `trig_01EB8SYBPbwQxhC7ArGndxHU` and stop.
