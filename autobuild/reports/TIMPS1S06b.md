STATUS: DONE

Blocker of the first attempt, repaired: a TIMPR memory case timed out at 5 s inside the `pnpm test` command of "Done when"; TIMPR repaired it and was merged here (90112a19a of 459970b5c).

For the reviewer: in this step's diff, everything under packages/intake-files, autobuild/FABLE_OWED.md, autobuild/reports/TIMPRS08* and the TIMPR lines of docs/DECISIONS.md come from the merge of track TIMPR, reviewed there; this step's own changes are commit bdac1d249 and what follows the merge.

## Done when

All run again on the merged tree (90112a19a).

1. `timps1-gate packages` and `timps1-gate fences`: both `ok`, exit 0.
2. `pnpm install --frozen-lockfile`: "Already up to date"; the tree stayed clean.
3. `pnpm test packages/intake packages/intake-files packages/server/test/intake/table-types.test.ts`: exit 0, `Test Files 48 passed (48)`, `Tests 3127 passed (3127)`.
4. `node tools/checks/imports.mjs`: `imports ok: 3973 files, 19077 imports`. Trial files with `export { readSource } from '@erp/intake-files';` were refused and taken out again:
   - `apps/client/src/zz-trial.ts -> @erp/intake-files: not-allowed:client->intake-files`
   - `apps/portal/server/zz-trial.ts -> @erp/intake-files: not-allowed:portal->intake-files` (the portal has no `src`)
   - `apps/admin/src/zz-trial.ts -> @erp/intake-files: not-allowed:admin->intake-files`
   - `packages/blocks/src/zz-trial.ts -> @erp/intake-files: not-allowed:blocks->intake-files`
   The portal's own list already refused it, so nothing was added there.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
6. `Contract differences:` and the `Verify:` line: below.

Verify: exit 0 in 1695.7 s

The whole `pnpm verify` on the merged tree: `Test Files 1636 passed | 26 skipped (1662)`, `Tests 65755 passed | 48 skipped (65803)`, `verify: ok in 1695.7 s`. No code changed afterwards. Copy: `.tmp/timps1-verify-TIMPS1S06b.json`.

Added to verify: 0.0 s

## What was built

- `packages/server/package.json`: `@erp/intake`, `@erp/intake-files`. `packages/api-contract/package.json`: `@erp/intake`. `pnpm-lock.yaml` by `pnpm install`.
- `.dependency-cruiser.cjs`: server gets `intake` and `intake-files`, api-contract gets `intake`, intake-files gets `intake`.
- `packages/server/test/intake/table-types.test.ts`: the three types in both directions and equal (`toEqualTypeOf`, so an optional member on one side counts), and a small CSV from `readSource` into `detectColumns` without a cast. Trial: with `& { extra?: string }` on `SourceTable`, `tsc` failed with TS2344 at line 24; taken out again.
- Rule 14: the wiring needed no new npm package in packages/server.

Deviations:

- `packages/server/tsconfig.json` (not under "Owns") also includes `test/intake/table-types.test.ts`. It covered `src` only, so the compile-time proof would never have been checked (docs/DECISIONS.md, `TIMPS1S06b`).
- "Types only" for `@erp/intake` in the contract is a comment in the rule, not an enforced rule: nothing imports it yet. Later steps must write `import type`.

Contract differences:

14.1: none. The three types are equal in both packages; `@erp/intake-files` keeps its copy until its owner removes it.

14.2 (`@erp/intake-files`, as merged; public exports, `result.ts` and `table.ts` unchanged by the merge):
- Also exports the value `DEFAULT_READ_LIMITS`. A caller's `limits` can only lower them.
- The 25 MB server limit (M14) is not in the package; the server passes it. The server is to pass lower limits than the design's (docs/DECISIONS.md, the `TIMPS1:` line, step S06d).
- HTML, XML, PostScript, RTF and PDF text is `unknown_format`, not CSV.
- JSON deeper than 1,000 levels is `corrupt`; JSON is also refused by nested values (`maxCells`) and by more than 50 times `maxTables` top-level keys.
- A CSV data row of more than `maxColumns` fields refuses the file instead of being cut.
- `maxUnpackedBytes` also bounds the characters that workbook and JSON cells give out.
- Fixed limits the design lacks, not lowered by `limits`, counted over the whole read (`detail` in brackets):
  - `too_many_cells`: 5,000,000 `<c>` elements, header cells counted, and 40,000,000 XML start elements (`elements`); 80,000,000 steps of workbook XML (`steps`); 200,000 different JSON keys, or 50 of over 10,000 characters (`keys`); 4,000,000 vCard values that need decoding (`values`).
  - `too_many_rows`: 5,000,000 `<row>` elements (`elements`); 10,000,000 lines of CSV and vCard, empty ones too (`lines`).
  - `too_many_entries` (`entries`): 20,000 archive entries; 50,000,000 bytes of archive directories.
  - `unpacked_too_large`: 200,000,000 bytes of CSV, JSON and vCard files together, only reachable in a zip (`text`); 10,000,000 characters of column and sheet names (`names`).
- Only the first 100,000 number formats of a workbook are read.
- With a `maxCellChars` of 0 or 1, a cell of which nothing is left is `null`, and a row of only such cells is left out.
- vCard is read by the package's own reader, not `vcard4`.

14.3 (`@erp/intake`):
- Also exports `assertTable`, and the types `ColumnKind`, `Dictionary`, `ProposeHints`, `OpenItem`.
- `proposePlan` takes an extra `types?` (table name to type key); `OpenItem` `type_unknown` may carry `given`.
- A match by `kind` happens only for a column without a header, and only for `email`, `phone` and `url` with nearly all values different.
- Headers are equal also when they differ only in spaces; option texts keep signs, currency signs and minus, not only `normalizeHeader`.
- A number with a sign, decimals or grouping is never an `identifier`.
- `applyPlan` keeps what it prepared per object: pass a copy after changing a plan.
- The `path` of a `planSchema` error holds option map keys (cell text): never log it.

UI deferred: none. Skipped: none (no live check in this step).
