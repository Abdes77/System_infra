# Review of TS9MS07

No changes needed.

What I checked:

- Added lines only: `git diff 4d72a4a3 --numstat -- docs` gives `docs/ARCHITECTURE.md` 38 added, 0 removed, and `docs/BUILD_REPORT.md` 21 added, 0 removed. No other document changed and no code changed.
- ARCHITECTURE section 2: the added lines say that `records` may import `workflow` for `defHash`, so workflow must stay free of workspace imports, and that `src/rollup/` imports no server code and no Node built-in. This matches the `pathNot` of `records-rollup-browser` and the `records-rollup-browser-core` rule in `.dependency-cruiser.cjs`.
- The new ARCHITECTURE section matches the code:
  - The exports of `packages/records/src/rollup/index.ts`.
  - The reducible nodes in `constraints.ts`: `and`, `or`, `eq`, `in`, and range operators on number/date/dateTime. Money is refused.
  - The five rules of `matchRollup` and the advice order (`ADVICE_ORDER` in `match.ts`). This includes `preparing` for the `building` state or a defHash mismatch, `behind`, and the whole-UTC-hour rule for dateTime.
  - What `defHash` reads, as its doc comment states it.
  - `scopeFieldsOf`/`planRollups` and `'unmappable'`, with the rule that a role rule has been through `expandRoleVars` with placeholder attributes.
  - The location of `totalsShapesOf`.
  - Every name the "Done when" items ask for is present.
- BUILD_REPORT section:
  - It has one row for each of Q32.10 to Q32.17, and the evidence files exist.
  - The KPI readings match `docs/KPI_LOG.md` rows 857 to 863 (KM1 55,024 pairs with 0 differences, K1, K2, K5, K6, K7).
  - `autobuild/FABLE_OWED.md` has no `TS9MS` rows, so the fallback sentence naming TS9MS01, TS9MS08 and TS9MS02 is correct.
- The builder's report has `UI_DEFERRED: none`. One minor point, with nothing to fix: the builder did not run `pnpm verify`. I ran it: `verify: ok in 768.5 s`, exit 0 (32,847 tests passed).
- No frozen contract file changed. No file was copied, so `THIRD_PARTY.md` needs no new row.
