# TUI05A: independent review of the archive and of the merge with main

**Verdict: both checks pass, but do not land d04883e18 yet.** The archive is right and the merge lost nothing. The full browser suite of the same commit is red (finding 1), and the cause comes with step S00.

Commit d04883e18 (parents 70d9b4019 and main 42dad6d6b, merge base cc4631227), 24 December 2026.

## Check 1: autobuild/

- The branch adds 14 files over main, all in `autobuild/archive/TUI05A`: plan, spec, plan review, 4 briefs, 4 reports, 3 reviews. All 14 are byte-identical to 8b8b649. S01 has no review file because its plan asks for none.
- No brief, report, patch, state, hand-over or script of a later step. No `archive/TUI05`; `tracks.json` and `tracks/` equal main's. The step reports say DONE for their own steps only.
- `coord.mjs`: a track is merged only by its exact id. `rows` on the board's real state gives TUI05 "claimed" and TUI25 "waiting for 24", the same with and without TUI05A. `history` skips a folder without `state.json` (TIMPCO on main has none either).
- `isBuilt` reads state files only: false for S00, S01, S04, S06, S03 and S30. No suite in `suites.json` names a TUI05 step.
- `frozen.mjs` and `e2e-gate.mjs` look in the archive only for the review a record names; no record names a TUI05 review.

## Check 2: the merge

- Outside autobuild, by blob: 7,092 files unchanged, 313 changed by main only (all main's), 30 by the track only (all the track's), 4 by both.
- The 4 (`docs/DECISIONS.md`, `en.json`, `ar-XB.json`, `tools/seed/platform.test.ts`): the added and removed lines of each side are the same before and after the merge. DECISIONS: 24 + 358 lines added, none removed. Catalogs: 2,617 texts each (2,587 of main + 30), no key twice, every value as expected.
- merge-base..8b8b649 and 42dad6d6b..HEAD: 34 files, 2,669 insertions, 218 deletions each, the same changed lines; only context lines differ.
- `world.ts`, with `fingerprint`, is main's. No docs/research file, no PDF document, no conflict marker.

## Commands

- `pnpm typecheck`: exit 0, 47 of 47 tasks, all from the cache (1 s); again with `--force`: exit 0, 47 of 47, none cached, 45 s.
- `pnpm exec vitest run packages/ui packages/builder packages/records`: exit 0, 4,200 passed, 0 failed, 4 skipped (161 files passed, 1 skipped), 119 s. The 5 new test files are in it.
- `frozen.mjs` and `e2e-gate.mjs` (also `--reviewed`): ok. `frozen.mjs --reviewed`: exit 1, 36 old merge lines "no merge commit holds", none about a review file. This clone is shallow, the likely cause; all 36 lines are above the track's lines.

## Findings

1. **High, blocks landing.** The browser suite (not run by me; its log and exit file read): exit 1 in 1,768 s, 195 passed, 1 failed: `e2e/rtl.spec.ts:142`, "the admin tenants page in the test language", text `basic` outside the markers. Cause, from the code and the page snapshot: "Create tenant" preselects the first plan by key (`apps/admin/src/views/tenants/create.tsx:37`, `order by key` in `packages/server-admin/src/procedures/tenants.ts:211`). S00's new plan `basic` now comes before `standard`, so `e2e/admin/tenants.spec.ts` makes its company on `basic`, and rtl.spec knows only `standard`. That test also no longer covers a `standard` workspace, and the sentence "no workspace is offered it" in `e2e/README.md` is not true for this form. Repair the preselection or choose the plan in tenants.spec; only adding `basic` to rtl.spec's list would hide it. Then run the suite again.
2. **Medium, after landing.** When `claude/final-build-tui05` next merges main, git takes main's deletions. A trial merge with its head 1bafd56b9 removes 56 running files without a conflict (plan, spec, briefs, patches, scripts; some only moved into TUI05A) and gives 11 modify/delete conflicts, `state.json` among them. Restore that branch's own `autobuild/` running files in that merge.
3. **Low.** Join the lane with `--what` and `--branch`, not `--track TUI05`: such an entry leaves the lane by itself only when `archive/TUI05` exists.

Not checked: the code of the four steps, full `pnpm verify`, lint, KPIs, a rerun of the red browser test, slow tests, the hosted system.
