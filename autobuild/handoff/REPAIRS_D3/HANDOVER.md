# Repairs D3: the speed test of deciding 100,000 rows (Q40.614)

Branch `claude/chain-d-repairs-3`, from main b0f3c081f. CLOSED on 29 December 2026: chain F took this repair (its repairs 19) and it is in main as 1d1063dcc4. Nothing is to be built or merged from here.

- Done: `packages/server/src/intake/decide/fields.ts` and `written.test.ts` (6bde0f2b9).
- CPU, best of three rounds, five runs: quiet 685 to 721 ms before, 575 to 611 ms after; beside eight busy loops of node 780 to 1,155 ms before, 591 to 726 ms after. Limit 2,000 ms, unchanged.
- Proven: 554 decide tests green; 0 differences from the old code in 60,000 generated records (`compare-old-new.mjs`); six planted faults, each red; typecheck and lint exit 0.
- Not done: the independent review (cut off by the weekly limit, no verdict), `pnpm check`, the other intake tests, K1, the full `pnpm verify`.
