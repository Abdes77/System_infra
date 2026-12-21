# Plan review of track T16V

The planning agent wrote the plan from `autobuild/SPEC.md` (step outline T16VS01 to T16VS08),
`docs/design/part-16.md` (D5 to D9, D14, sections 4.1, 9, 10) and the archived run of the sibling
library track T15T. Three read-only critics then reviewed it as `autobuild/CHAIN.md` prescribes:

- completeness and architecture: `opus` at `high` (not `fable`: the owner paused Fable);
- step design: `opus` at `high`;
- model, effort and cost: `opus` at `high`.

The coordinator merged their findings and decided each one. The first plan had 8 steps. After
round 1 it has 9: the spec's "Plans" step is split into a tests-only step (T16VS04) and a code
step (T16VS04B). `node autobuild/ab.mjs validate`: valid, no errors, one warning (answered below).

## Decided by the coordinator before round 1

- `models` is `["haiku","sonnet","opus"]`: with `fable` listed, the retry ladder's fourth attempt
  and the third review try would start Fable agents during the owner's pause.
- `verify_timeout_s` stays 1000 (`autobuild/CHAIN_C.md` rule 5: never raised; a failure that is
  only about time is handled by the orchestrator).

## Round 1

| # | Finding | Outcome |
| --- | --- | --- |
| 1 | The `@erp/script-sdk` loop of `.dependency-cruiser.cjs` gives every folder the SDK, so `not-allowed:stock->script-sdk` would not exist | Applied: T16VS01 excludes `packages/stock` from the loop (`if (f === 'packages/stock') continue;` with a comment). `t16v-package.mjs` keeps checking the rule. |
| 2 | `node tools/checks/report.mjs --extras` already fails on `main` (the `verify` row says "fail"; the rows `kpi:logs`, `logs:slow` and `test:logs-v2` are missing) | Applied: dropped from T16VS08's checks. Its report carries a `For the chain session:` line (checked) naming the failure, which is not repaired in passing (CHAIN.md rule 7). |
| 3 | Builders cannot afford a full `pnpm verify` (it is near its fixed 1,000 s limit) | Applied: builders run `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `pnpm test packages/stock`, and the gate runs verify. Briefs say to keep added test time small. `generated.test.ts` is aimed at about 10 s, and `t16v-kv1.mjs` fails above 15,000 ms (vitest's per-file time). The T16VS05 report has a `Generated time:` line, and T16VS06's timing tests stay under 2 s. |
| 4 | T16VS07 and T16VS08 need no separate verify | Applied: both have `skip_verify: true`. T16VS07 is covered by `accept:run --only verify`, so "pnpm verify exits 0" is gone from its brief. T16VS08 runs `pnpm check`. |
| 5 | `t16v-generated.mjs` ran only the reference | Applied: it also runs `src` against the reference (canonical compare). On the src run it checks three invariants: Σ entries = end − start per key, for quantity and value; quantity 0 implies value 0; and an issue-free reversal right after its move restores every key the move touched. It also requires `generated.test.ts` to import `../src/index.ts` and `./reference.ts`. All of this was run against the planner's prototype: the invariants hold there. |
| 6 | Rule 5 must also bound every entry's quantity | Applied: every entry `|qty| < QTY_LIMIT`, else `out_of_range`. The worked count case (999,999,999 counted on −999,999,999, negatives allowed) is in the T16VS04 brief and in `t16v-plan.mjs`. |
| 7 | `plan.ts` needs `QTY_LIMIT` | Applied: T16VS04B may import `./quantity.ts`. |
| 8 | Tags were only counted, not proven | Applied: `t16v-cases.mjs` has one predicate per tag, the eight listed plus the rest. Every case carrying a tag must satisfy its predicate, and each tag is on at least 2 cases. For `transfer`, the total must equal the sum of revaluation entries, which is 0 when there are none. |
| 9 | Main's readings must come from main, and early steps must not touch KPI files | Applied: T16VS07 reads `git show $(git merge-base HEAD origin/main):autobuild/kpi.json`. T16VS01 to T16VS06 protect `autobuild/kpi.json` and `docs/acceptance`. |
| 10 | A copied file needs its THIRD_PARTY.md row | Applied: THIRD_PARTY.md is in Owns of T16VS02 and T16VS03 (one row, only if a file is copied). T16VS05 already had it. |
| 11 | Tests first for the plans | Applied. **T16VS04** (test, opus high, `skip_verify`, review opus high) writes `plan-cases.ts`, `plan-run.ts` and the two test files, worked by hand from design 4.1 and the settled list. It is checked by `t16v-cases.mjs`, biome, the environment lines and the absence of `src/plan.ts`. **T16VS04B** (build opus high, review opus high limited to `plan.ts`) builds against those files, protected. `depends_on` is repointed. |
| 12 | Type exports were not checked | Applied: `t16v-exports.mjs` requires `StockState` in an `export type { … }` of `index.ts` at the state stage, and all 7 public types at the plan stage. |
| 13 | `parseQty('1e999999999')` could expand a billion digits | Applied in the T16VS02 brief and pinned in `t16v-numbers.mjs`, which checks the cases return within 200 ms. The exponent is judged first: a zero mantissa gives 0; above +30 is `out_of_range`; below −30 is `too_precise`. `'1e400'` and `Number.MAX_VALUE` are `out_of_range`, `Number.MIN_VALUE` is `too_precise`. `'0x10'`, `'1_000'`, a no-break space and Arabic-Indic digits are `not_a_number`. |
| 14 | T16VS06's probes were not counted | Applied: `t16v-count.mjs` requires at least 30 passing tests in `edge.test.ts` and 2 in `edge.node.test.ts`. T16VS06 builds and is reviewed on opus at high. |
| 15 | Generator ranges and the restore invariant | Applied in T16VS05. Normal quantities run from 0.000001 to 10^6. About 2 % of lines are out of range on purpose: the quantity, value or unit cost, or a balance near `QTY_LIMIT`. The restore invariant is required only for an issue-free reversal. |
| 16 | `planReversal`'s line sums were ambiguous | Applied: "at the warehouse of that line's first given entry". |
| 17 | T16VS01 and T16VS08 reviews add nothing their checks do not | Applied: `review: null` for both. Sonnet steps need an always-run check of their own: T16VS01 has five, T16VS08 has four. |
| 18 | Merge T16VS02 and T16VS03 and move them to sonnet | Declined: exact arithmetic is the core of the track. The steps keep opus at high and their separate gates, so a failure stays local and each set of rules is proven before the next builds on it. |
| 19 | T16VS01 on haiku | Declined: it keeps sonnet at medium. It edits two shared check files whose rules every later track reads, and without a review a cheaper builder's mistake there would only show as a failing check. |

The planner checked every worked value of `t16v-numbers.mjs`, `t16v-state.mjs` and
`t16v-plan.mjs` (round 1 additions included) against a throwaway prototype of the settled rules.
No line is owed in `autobuild/FABLE_OWED.md`: the arithmetic is proven by commands, so no review
would have run on Fable.

## Warnings of `node autobuild/ab.mjs validate`

| Warning | Answer |
| --- | --- |
| the last step should be kind "accept" | Intended: the spec's outline puts the documents step (T16VS08) after the acceptance run, so the documents are written from the gate's readings (`docs/acceptance/suites.json`, `autobuild/kpi.json`). T15T did the same. |
