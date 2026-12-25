STATUS: DONE

# TUI06S06a · Converted totals: the setting convertMoney in figure, chart, board and list

Verify: exit 0 in 1488.6 s
(Local `erp_test` dropped and rebuilt with `pnpm db:setup` just before; `verify-TUI06S06a.log` of this step ends `verify: ok in 1488.6 s`, its `.done` holds 0. 72,735 tests passed, 50 skipped by the suite itself. No code file changed after it started.)

First load: 324.35 kB (`pnpm kpi:k6` after the last code change, limit 350). `autobuild/kpi.json` and `docs/KPI_LOG.md` were put back.

## What was built

- The optional boolean `convertMoney` in the four `settings.ts`, with no default and no version raise; label `records:<block>.settings.convertMoney`.
- Shared parts in `packages/blocks/src/fields/`: `convertedTotal.ts` (pure), `ConvertedNote.tsx`, `ConvertGate.tsx` (asks `useMoney` only with the setting and the feature on), `useConvertedTotals.ts` (the one retry without `convert`).
- `money:totals.*` texts, `ar-XB` regenerated, `docs/BLOCKS.md` section "Converted totals", `block-catalogue.json` written by `pnpm ai:catalogue`.

## Done when

- **Per block** (`packages/blocks/test/money/converted.test.tsx`, each of the four): off (same queries and markup as without the setting, `useMoney` not called), on, without the feature, without a default company, money context failed or loading, a currency without a rate, old rates, several groups for chart and board. The chart's table and drawing hold no unconverted amount and the name stands under the chart.
- **Refusal:** `out_of_range` at `convert` gives a second query without `convert`, the amounts as they are and "These amounts could not be converted."; a refused second call or another path is the block's error. Through the real provider (`packages/runtime/test/money/converted.test.tsx`): exactly two totals calls; `not_available` gives one call and the error; without the setting or the feature `money.context` is called 0 times.
- **Stored page and builder:** settings parse without the key; `packages/builder/test/forms/convert-money.test.tsx` shows the switch in the generated form of all four and turns it on.
- **Docs and catalogue:** both greps of the plan pass.
- **Plan's checks**, run again after verify: the test command `Test Files 13 passed`, `Tests 197 passed`, exit 0 (vitest then printed "close timed out after 10000ms" about its Vite servers; the full verify log has no such line); the `convertMoney` and `out_of_range` greps pass; typecheck, lint and check each `verify: ok`; eight `- TUI06S06a:` lines in `docs/DECISIONS.md`.

No file of `e2e/` is changed. I did not look at the new texts in a real browser or run an axe scan for them; the browser flow is TUI06S06b.

## For the reviewer and TUI06S06b

- The "converted" note is one per block, not one per column or group: the answer does not say which total had a foreign currency.
- With the setting on, `data()` declares no totals need, and the blocks show "loading" until `money.context` has answered. The whole board waits, the records included.

Deviations:
- Tests for the builder switch and the real-provider call count are in `packages/builder/test/forms` and `packages/runtime/test/money`, outside "Owns" (`blocks` may import neither).
- The `query.ts` of figure and chart, `list/query.ts` and `board/model.ts` also changed what `data()` declares (above).
- A `figure` whose field is not available no longer sends the totals query it sent before; its answer was never shown.

Existing code (rule 14): the step is platform-specific, so only the repository was searched; reused `formatMoney`, `formatDate`, `useMoney`, `hasMoneyRates` and the `money:rateFrom` text. No package, no copied file, no new `@erp/ui` part.

Skipped: none.
