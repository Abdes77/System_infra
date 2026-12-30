STATUS: DONE

# TADSS02d: What a change does to spending: one answer, exported by the kernel

Attempt 2. Attempt 1 built the step whole and ended `BLOCKED` on one command: `tads-checks.mjs scope` refused `packages/ads/test/hostile.test.ts`, which the brief gives to this step (TADS-F10). The orchestrator corrected the `ALLOWED` line of `autobuild/steps/tads-checks.mjs` between the attempts. Attempt 2 changed no code, test or script: it ran `scope`, `only TADSS02d`, `attacks --step TADSS02d` and `needs tadk tadh` again (all exit 0) and wrote this report. The other results below are from attempt 1, on the same code (`verified` compares the hash).

Verify: exit 0 in 2572 s (2554 test files, 112197 tests)

That is `tads-checks.mjs save TADSS02d`, on databases made anew. An earlier full run was red on two 5 s time limits outside the track (`packages/server-admin/test/export-delete/export-delete.test.ts` at 5,006 ms, `packages/records/test/rollup/store-answer.test.ts` at 5,013 ms; 112,132 other tests passed). Each file passed alone right after (69 of 69, 47 of 47): TADS-F11 in `autobuild/FINDINGS.md`. A second run was cut off when the session shut down and gave no result.

## Done when

- **Table over every action kind, six platforms, all item states.** `packages/ads/test/spend-effect.test.ts`: active, paused, without cost, not found, listed twice, in flight; a first end day; a month started anew by a cut at Google. A kind planted in `ChangeAction` makes `pnpm --filter @erp/ads typecheck` exit 1 (at `test/spend-effect.test.ts(131,7)` and `test/change.test.ts(43,7)`); removed again, exit 0.
- **20,000 generated inputs against the guard.** Same file, 8 batches of 2,500 (usual, plain, broken): `lowers` exactly when `guardChanges` with basis `safety` allows it, `raises` exactly when `weigh` says `isRaising`, `neither` for the rest. Passes.
- **Planted faults**, each in `src/guard.ts`, run against `spend-effect.test.ts`, then restored: `judge` with its old local rule and a `raises` that counts a pause as a raise: 27 of 116 fail; `neither` answered as `raises`: 68 fail; `inFlight` left out: 25 fail.
- **`pnpm test packages/ads`**: `Test Files 237 passed (237)`, `Tests 23619 passed (23619)`. Existing tests changed: the two names in `exports.test.ts`, and the additions in `hostile.test.ts`.
- **KAD1**: `tads-checks.mjs proof KAD1`: exit 0, 100,000 histories, seed 17, 0 violations, 805 s (`autobuild/reports/proof/KAD1.json`). `node tools/kpi/ads-kernel.mjs --plant all`: exit 0, all 11 faults found.
- **Alone on main**: `tads-checks.mjs only TADSS02d`: `only TADSS02d: 5 files, all its own`, exit 0.
- **Step tests**: `tads-checks.mjs tests packages/ads/test/spend-effect.test.ts packages/ads/test/exports.test.ts`: 119 of 119, `tads-checks tests: ok`.
- **Phases**: `node autobuild/steps/phases.mjs pnpm test packages/ads`: typecheck, lint, check and tests all exit 0.
- **scope**: `tads-checks scope: ok`, exit 0. **attacks --step TADSS02d**: exit 0 (no case names this step). **needs tadk tadh**: `tads-checks needs: ok`, exit 0.

## Lines for the gate

Rule 14: nothing searched and nothing added; the guard's own money rule is platform-specific code, and `spendEffect` reuses `openLedger` and `weigh`.
Provides: `spendEffect(input: GuardInput, change: Change): SpendEffect` and type `SpendEffect = 'lowers' | 'raises' | 'neither'` of `@erp/ads`.
Landing alone: yes; `src/guard.ts`, `src/index.ts`, `test/{spend-effect,exports,hostile}.test.ts` of packages/ads copied whole into a worktree of origin/main (25691b4a5); `pnpm install --offline --frozen-lockfile` exit 0, `verify.mjs --only typecheck` exit 0, `--only check` exit 0, `pnpm test packages/ads/` exit 0 (30 files, 4,445 tests); worktree removed.
Decision line: - TADSS02d: `spendEffect` gives the guard's own answer also on data that cannot be read, so in an account that cannot be read a budget not above, or an end day not later than, the item's is `lowers`; the guard's rule is unchanged.
Plan changes needed: none (the briefs that name `SpendEffect` or `spendEffect`, 07b, 07d, 15c and 23, match the export).
Size: about 45 lines of code + 385 of tests

## What changed

- `packages/ads/src/guard.ts`: type `SpendEffect`; internal `effectOf(weighed)`, which `judge` now asks in place of its own `isPause` and `isLowering`; the export `spendEffect` with its comment. No other line of the guard changed. Old and new `isLowering` can differ only for a pause that is raising, which `raises` never gives.
- `packages/ads/src/index.ts`: the two names.
- `packages/ads/test/`: `spend-effect.test.ts` (new); `exports.test.ts` (two names); `hostile.test.ts` (additions alone).
- `autobuild/reports/TADSS02d.prepared.patch`: applied and deleted, as the brief says. Its comment, its `hostile.test.ts` part and one test format were reworked. `TADSS02d.prepared.md` is left in place and is out of date.
- `autobuild/FINDINGS.md`: TADS-F10 (the check script, corrected by the orchestrator since) and TADS-F11 (the first red full run).

## Deviations

- `hostile.test.ts`: the name is added with `states.push('spendEffect')`, because adding it inside the existing array would have rewritten that line.
- Broken data: the answer is not "`raises` for every budget and end day". It is the guard's own, as the brief says; the comment states it and a test pins it.
- The KAD1 proof also wrote a row in `docs/KPI_LOG.md` and a value in `autobuild/kpi.json`. Both were put back, because the step may not change `docs/`.

## For the reviewer and later callers

- `lowers` never means that the data are sound (TADSS15c asks readability by itself).
- `neither` is not safe to send under a stop: the guard refuses it there. The comment says so.
- Kernel answers pinned in the tests: at Amazon even a small cut is `raises` with nothing spent; a first end day is `raises` at Meta and LinkedIn.

## Skipped

Skipped: none (no live check in this step).
