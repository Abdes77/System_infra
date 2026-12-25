# TIMPAS08B · The currency a header names

## Outcome

A money column whose header names a currency is never read as the workspace's currency without a word. Today `Price EUR` and `price_eur` with unmarked cells become the workspace's SEK. (Q40.64; the chain session's order of 24 December 2026, which opens `packages/intake` for this repair only)

## Read

- packages/intake/src/propose.ts: `readHints`, `TableCurrency`, `currencyOf`, `transformFor`, `tableCurrency`, `currencyColumn`, `openColumns`; shapes.ts from `// ---- amounts`; transforms.ts `currencyOf` and `applyMoney`
- packages/intake/test/propose.test.ts, `describe('O3, the currency'`; docs/DECISIONS.md, the line `- TIMPKS09: (O3)`
- packages/server/src/intake/ai-map-answer.ts: `HEADER_CODE`, `HEADER_SIGN`, `headerDenies`, `currencyOf`; ai-map-request.ts: `isRulesTransform` and who calls it
- docs/design/part-40-core.md, where the plan's shape is described; docs/design/part-40.md, "The proposal by rules"

## Owns

- packages/intake/src/propose.ts; packages/intake/src/shapes.ts only for a helper that reads the currency of a header; packages/intake/test/header-currency.test.ts (new)
- packages/server/src/intake/ai-map-request.ts (`isRulesTransform` and what it needs) and ai-map-answer.ts only if both sides would else read one header differently; packages/server/test/intake/ai-map-header-currency.test.ts (new)
- docs/design/part-40-core.md, docs/design/part-40.md, docs/DECISIONS.md: added lines only

## Do not change

- Any other file of `packages/intake`: no export, no exported type or shape, no new kind in `OpenItem`, no change to `MATCH_TYPES`, `KEY_CASES`, the dictionary, `applyPlan` or a fixture. TIMPS1, TIMPP and TIMPL1 build on this package.
- `packages/server/src/adapters/model.ts`, `packages/server/src/ai/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- Existing tests, cases, checks: the gate refuses a removed or changed line in them. If one must change because of the rule, leave it, and name it with the reason under `Test findings:`; if that stops the step, `STATUS: BLOCKED`.
- **Never open** `packages/intake/test/fixtures/held-out/` or `fixtures/fresh/`, nor print a cell, header, id or miss of them: figures only. Nothing changes for a figure of these tables.

## The rule

1. The order stays that of O3: currency column, mark in the cells, then **the header**, then the workspace's currency. A disagreement between them is never decided by the order: see 3.
2. **What a header names.** An ISO 4217 code of the package's own list as a token of its own, in any case: `Price EUR`, `price_eur`, `priceEUR`, `Amount (USD)`, `price eur`. A sign, read by the package's own `currenciesOf` and nothing new: `€`, `£`, `$`, `¥`, `kr`. A sign with several meanings counts only when the workspace's currency is among them, and then means it; else the column is not mapped. A three-letter word that is no code (`Price NET`) names nothing.
3. **Not mapped**, so that the column is in `open` as `column_unmatched` and no amount is imported on a guess:
   - the header and the marks of the cells disagree; the header and any code in the currency column disagree; the header names two currencies;
   - a code that is also an ordinary word (`all`, `try`, `top`, `cup`, `pen` and the like: a short list in the source, with its reason) in small letters as a word of a sentence, or in a header written wholly in capitals (`PRICE ALL`). Set apart by brackets or `_`, or in capitals in a header that is not all capitals, it is a code.
   - the currency column has blank cells beside amounts and the header names another currency than the workspace's: `applyPlan` would give those rows the workspace's.
4. **Mapped**: the header names one currency and nothing disagrees: `currency: { fixed }` of the header, or `{ column }` when a currency column says the same in every row that has a code. A mark with several meanings (`$100` under `Price (USD)`) is settled by the header when the header's currency is among its meanings.
5. A currency that is not the workspace's is told by the plan itself (`fixed: 'EUR'`), as for cells marked `€` today: no new kind, no notice. No amount is ever converted.
6. A header that names nothing behaves exactly as before.
7. `isRulesTransform` in the server: a rules' new field that carries the header's currency does not count as changed by a person. If the server needs the header's reading, do not export it from the package; keep the server's own reader and make both agree, proven by a test over one list of headers.

## Documents

- docs/design/part-40-core.md, where the plan's shape is described, this sentence word for word: "A plan currency that is not the workspace's must be shown to the person before the import."
- docs/design/part-40.md, under "The proposal by rules": the rule in two or three sentences.
- docs/DECISIONS.md, at the very end under `## Final build, track TIMPA`, lines starting `- TIMPAS08B:`: what the rule adds to O3, what is left open and why, who allowed the change in the package.

## Tests

`packages/intake/test/header-currency.test.ts`, titles starting `header currency:`, at least 14: `Price EUR`; `price_eur`; `Amount (USD)`; small letters after a space; a header and a currency column that agree (mapped, `applyPlan` gives no issue); header against marks; header against the currency column; two codes in a header; blank cells in the currency column; `Price NET`; a code that is a word in small letters and in an all-capitals header; `$` and `kr` with the workspace's currency among the meanings, and not; no workspace currency at all; a header without a currency as before; a money field that is new (`allowNewFields`). Where a column is mapped, run `applyPlan` and check the amount and the currency; where it is not, check `open` and that no field of the plan reads the column.
`packages/server/test/intake/ai-map-header-currency.test.ts`, titles starting `header currency:`, at least 3: a rules' field with the header's currency is not a person's change; a currency a person gave still is; the server and the package read one list of headers alike.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- Before you change the source, note the figures that `packages/server/test/ai-eval/intake-map-ceiling.test.ts`, `intake-map-fresh.test.ts` and the package's KPI tests print, and again at the end.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS08B').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas08b-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas08b-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS08B.md`.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave. Try at least five headers that are not in the tests, in Swedish and English.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- both new test files pass, and all of `packages/intake`, `packages/server/test/intake` and `packages/server/test/ai-eval`; `node tools/kpi/intake-map.mjs --print --gate` exits 0
- the report has `Exports changed:` (none is the aim), `Figures:` (before and after, a difference with its cause), `Test findings:` ("none" if none) and `For the chain session:`

## Out of scope

- A currency in the table's or the file's name; conversion of amounts; showing the currency on a screen.
