# Merge review: b1bdbb9c0 (main 4117a9995 into track TIP1; parent e31a2189e, merge base c235e15c79)

Independent, read-only. **Verdict: PASS.** No MUST finding, four SHOULD findings, none a merge error.

1. Main is whole: `git diff --numstat 4117a9995 b1bdbb9c0` removes 0 lines; no file of main deleted.
2. TIP1 is whole: base to branch equals main to merge in every file outside `autobuild`, but for one blank line of `docs/DECISIONS.md`.
3. `.dependency-cruiser.cjs` holds both sides; trial imports into and out of `industry-packs` were refused.
4. `autobuild/kpi.json`: all 90 readings of main unchanged, TIP1-KIP1 and TIP1-KIP2 added.
5. Documents: no conflict marker, no new doubled heading, no table cut.
6. Meaning: units, posts, ui, nav icons and the 19 files of the allow file are unchanged in main since the base. No new second definition. The TIP1 test files need no undo block (`industry-packs.test.ts` runs in `node-isolated`, rightly).

Findings:
- SHOULD 1, `tools/test/count-baseline.json` names no TIP1 test: refresh it from the full run.
- SHOULD 2, KIP2 says 3226 files, the merged tree has 3333: record it again at the close.
- SHOULD 3 (cost only), `vitest.config.ts`, `MODULE_STATE_SEAMS`: `defineSection` and `defineWord` are not listed, so four files of the package get a process of their own.
- SHOULD 4 (from TIP1), `packages/industry-packs/test/packs/services.test.ts:103` expects exactly 3 shipped packs; "Add a pack" in HOWTO did not say so.

Run in a clean export: the package's 897 tests twice (once shuffled), six tool test files (206 tests), 15 checks among them selftest (267 fixtures), KIP1 and KIP2, type check, lint, a frozen offline install: all passed.
Not run: database tests, browser tests, full `pnpm verify` (they ran in a worktree of the merged commit, see `TIP1S14.md`).

## Second merge of main (79c123d8e, pull requests 285, 286, 287, 234 and 292), by the orchestrator

No file of the track conflicted. Four documents keep both sides; `rules.test.ts` and `deletion.test.ts` are main's version.
`git diff --numstat origin/main HEAD` removes one line of main: the regular expression of
`packages/ads-wire-google/test/fields.ts`, the keeper's own repair d2c1137d32. No file of main is gone. Not read again by a
second agent, because no code of the track was touched. SHOULD 1 and SHOULD 2 above are done.

## Runs of the merged branch

- Verify: exit 0 on 64d0d6d25 (main 79c123d8e inside) in 5763 s: 3323 files passed, 41 skipped; 147,790 tests passed, 0 failed, 89 skipped. `count.mjs --compare` with the baseline: nothing lost.
- Three runs before it were red: 5 cases (c4ff498a9), 1 case (67939086f), and one stopped after a red case (05e8f8445). Causes: docs/DECISIONS.md, "TIP1 closing".
- E2E: exit 0 on c4ff498a9 (main 4117a9995 inside), 235 passed.
- E2E again, on 64d0d6d25 (main 79c123d8e inside): exit 0, 235 passed (34.6m).
