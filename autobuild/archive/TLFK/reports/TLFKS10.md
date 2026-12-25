STATUS: DONE

# TLFKS10 · Score and order

`packages/finder/src/score.ts` has `scoreOf` and `orderOf`; tests in `test/score-run.ts`, `test/score.test.ts` (happy-dom) and `test/score.node.test.ts` (node).

## Done when

1. `node packages/finder/test/gate.mjs purity surface internal internal.node score score.node` exits 0. Output: `gate ok: purity surface internal internal.node score score.node`.
   The tests cover: no questions; all right, all wrong, all missing (and all `unknown`); weights 1, 2, 3 giving 166, 333, 500; score on the line (333/333) and one below (333/334); `must` wrong with score 714 above line 500; the keys `constructor` and `toString`, also inherited on the answers object; three values of `orderOf` against the test's own BigInt FNV-1a loop; 10,000 pairs giving 10,000 different safe integers; the same order from a shuffled input.
2. `node tools/verify.mjs --only typecheck`: exit 0 (`42 successful, 42 total`, `verify: ok`).
   `node tools/verify.mjs --only lint`: exit 0 (`verify: pnpm lint ok`; the warnings shown are in files this step does not touch).
   `node tools/verify.mjs --only check`: exit 0 (`check ok: ... frozen, ... selftest`).

As the track rules say, neither `pnpm verify` nor `pnpm test:e2e` was run (TLFKS14 does).

## Decisions:

- TLFKS10: `scoreOf` calls an answer `wrong` only when it is `yes` or `no` and not what the question wants; `unknown`, a missing key and any other value are `unknown:<key>`, so a bad stored value never reads as an answer of the website.

Existing code: none searched (a weighted sum and the frozen `hash53` of `src/internal/hash.ts`, which is reused).

Deviations: none.

Skipped: none.
