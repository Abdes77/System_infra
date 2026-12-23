# TS9CS04 · Two group keys from stored totals

## Outcome

A totals query with `groupBy` and `thenBy` (a pivot, a two-level table, a chart in series) is answered from stored totals exactly when that equals the
live answer. The matcher (TS9M) and the statement over stored rows (TS9B) take two keys already; this step opens the way between them and proves it.
A mistake here would show a person a total they may not see.

## Read

- autobuild/steps/TS9C-common.md
- packages/records/src/store/rollup/store-totals.ts (whole), answer.ts (`answerFromRollup`, `key2`), packages/records/src/rollup/match.ts (`MatchInput`, `groupsOf`)
- packages/records/src/store/totals.ts: the checks and refusals of `groupBy` and `thenBy`
- packages/records/test/totals-then-by.test.ts and totals-then-by-policy.test.ts (every case); packages/records/test/totals/money-counts.test.ts, "gives the counts of each pair with thenBy as without it"
- packages/server/src/money/convert-totals.ts, `convertedTotals` (it always sends `moneyCounts` and passes `thenBy` on)
- packages/records/test/rollup/store-rollups.test.ts, oracle.test.ts, oracle.slow.test.ts and their shared helper
- `sed -n '/^### 2.4/,/^### 2.5/p' docs/design/part-32.md`

## Owns

- packages/records/src/store/rollup/store-totals.ts (the handling of `thenBy` and of unknown members; answer.ts only for a fault a proof finds, with that case as its test)
- packages/records/test/rollup/store-then-by.test.ts (new), added cases in oracle.test.ts and oracle.slow.test.ts, one added case in packages/server/test/totals/request.test.ts
- docs/contracts/records.md §6.7: the sentence "A query with `thenBy` is always computed on the records." becomes "A query with `thenBy` is answered from them under the same rules, both group fields included."; tools/contract-frozen.json (by `pnpm contract:record`) and the record line in docs/DECISIONS.md (clause, reason, review `autobuild/reports/TS9CS04.review.md`; docs/HOWTO.md "How to change a frozen contract")
- a test of TS9B that used `thenBy` as its example of advice `group`: give it a grouping by a field that is no dimension, and say so in the report

## Do not change

- packages/records/test/contract, totals-then-by*.test.ts, packages/records/src/rollup, packages/records/src/store/totals.ts (the live path), any other clause of docs/contracts

## Interfaces

- The second key goes to `matchRollup` as the second entry of its group keys and to `answerFromRollup` as `key2`. TS9B set `unknownMembers` only for `thenBy`; that goes.
- **The check for unknown members has to be written:** a member of the query with a value other than undefined, outside `typeId, filter, groupBy, thenBy, measures, scope, exactCount, moneyCounts` (the members of `TotalsQuery` today, in one constant whose type makes a new member of `TotalsQuery` a type error), sets `unknownMembers`: the query is live. Without it a later member would be ignored and answered from stored totals (design 2.4 forbids that).
- The checks, refusals and their order stay those of the live path and come first: `needs_groupBy`, `unknown_field` (hidden and unknown alike), `not_groupable`.
- `key` then `key2`, each in the order of its field with null last; `TOTALS_GROUPS_MAX` counts pairs; `truncated` as live; no `key2` without `thenBy`.
- A second key that is no dimension of a usable rollup: live, advice `group` where `explainTotals` asks.

## Tests: `store-then-by.test.ts`, on both storages, each stored answer compared with the expected result and with a store without `rollups`

- `thenby-cases:` every case under "two-level totals" of totals-then-by.test.ts, with a rollup made for it, built and synced: choice then text and back, number then a month and back, a week then choice and back, month then year of one date field, `thenBy` equal to `groupBy`, no `key2` without `thenBy`, filter and read condition first. The list of cases that must carry `computedAt` is asserted by name, so a case that silently goes live fails
- `thenby-live:` the two cases of T10B that no rollup can hold, live and equal: month of `date` then week of `date_time` (a rollup has one date field; advice `group`), and the 1,000 pairs under `lt` on a number (a range on a number; advice `filter`)
- `unknown-member-live:` a query with a member the code does not know is live
- `thenby-refusals:` each refusal of the live path is the same; a hidden second key is `unknown_field` also when it is a dimension of the rollup
- `thenby-policy:` own records, a condition on a hidden field that is a dimension, two people with different totals from the same rows
- `thenby-limit:` 1,001 pairs: the first 1,000 and `truncated`; exactly 1,000 pairs in data of their own, without a filter: not truncated; both stored
- `thenby-money:` two currencies, sum and average, two keys, without and with `moneyCounts: true` (choice then month, the count and the sum of each currency of each pair)
- in request.test.ts `convert-two-keys:` one `records.totals` with `convert` and `thenBy` through the API: stored, and equal to the converted live answer
- `thenby-range:` the range of report blocks, `{ op: 'and', args: [<own filter>, gte A, lt B] }`, on a date field (dates) and on a date-time field with midnights of whole-hour time zones (Europe/Amsterdam over a clock change, America/New_York), with one and two keys and ungrouped: stored
- `thenby-range-live:` midnights of Asia/Kolkata (a half hour): live, equal, advice `filter`
- the generator of the oracle also draws `thenBy` (a dimension or a period); the slow file still makes at least 5,000 stored comparisons, and its line says how many had two keys

**Cost.** This folder also runs in `pnpm verify` and `pnpm test:legacy`: at most 6 s more in one layout, one shared set-up.

## Done when

- `pnpm test:rollups` passes (both layouts, slow file included)
- `pnpm test packages/records/test` passes, and `pnpm test:contract packages/records/test/contract packages/permissions/test/contract` unchanged
- `pnpm test packages/server/test/totals/request.test.ts` passes
- `node tools/checks/frozen.mjs` and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`, `Stored cases:` (which of T10B's cases are answered from stored totals) `Frozen files:` and `Time added:`

## Out of scope

- Exports (TS9CS05b), the permission matrix (TS9CS07), speed (TS9CS08).

## For the reviewer

Check above all that no path answers without `matchRollup` for both keys, that the caller's own rule decides on every request, and that a hidden second key is refused before stored totals are looked at. Read the changed sentence against the code, and name docs/contracts/records.md by full path in your report.
