# Hand-over of track TUI04, 31 December 2026, 20:05 UTC (chain F)

Branch: `claude/final-build-tui04-f`, with a draft pull request of its own that takes the place of 308.

## Where it stands

- **26 of 28 steps closed and reviewed**, S16, S16b and S17 on one full run (exit 0, 175,295 tests, `d026716458`). The rights review on Fable is done (`autobuild/reports/TUI04S17.review.md`).
- Main `ebb138158a` is merged on top. The code has not changed since that merge.
- **To do:** S18 acceptance (GitHub's run on the draft pull request takes the place of its full verify; the readings of the browser suite, the scans and K1, K2, K6 are taken on the session's machine), S19 documents, the closing (`autobuild/CHAIN.md`, "A track session", step 6).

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
