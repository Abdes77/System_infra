STATUS: BLOCKED

The wiring is built. One "Done when" item does not hold: the `pnpm test` command over the two packages and the new test fails on one test of track TIMPR, in a file this step may not change.

## The blocker

- Test: `packages/intake-files/test/xlsx.test.ts`, "stays within 200 MB for short codes of formats far apart" (the `it.each` at line 685). `TestTimeoutError: Test timed out in 5000ms`.
- Cause: the case starts a Node process that reads 262 MB of unpacked `styles.xml`. It has no timeout of its own, so Vitest's 5 s applies, though what it asserts is memory. It needs about 3 s on an idle machine (4 CPUs), so it has little margin when the other files of the command run beside it.
- Measured on this test:
  - alone: 3,048 ms, pass (an earlier run alone: 2,872 ms, pass);
  - inside the full `pnpm verify`: 4,001 ms, pass;
  - inside the "Done when" command: 5,105, 5,302, 5,255 and 6,064 ms in the last four runs, all fail (`.tmp/s06b-intake.log`, `...intake1.log` to `...intake3.log`). Two earlier runs failed on the same `it.each` and one passed (45 files, 3,061 tests); that was before the last format change of the new test and `tsconfig.json`.
- This step changes nothing under `packages/intake-files` and no Vitest setting.
- Repair (owner of TIMPR): give that `it.each` an explicit timeout, for example `20_000`. I did not change the test or the Vitest configuration.

## Done when

1. Gate `packages` and `fences`: both `ok` (`timps1-gate packages: ok`, `timps1-gate fences: ok`).
2. `pnpm install --frozen-lockfile`: "Already up to date"; the tree stays as it was.
3. `pnpm test packages/intake packages/intake-files packages/server/test/intake/table-types.test.ts`: **fails**, last run `Test Files 1 failed | 44 passed (45)`, `Tests 1 failed | 3060 passed (3061)`; see above. The new test file passes.
4. `node tools/checks/imports.mjs`: `imports ok: 3970 files, 19040 imports`. Trial files with `export { readSource } from '@erp/intake-files';`, taken out again:
   - `apps/client/src/zz-trial.ts -> @erp/intake-files: not-allowed:client->intake-files`
   - `apps/portal/server/zz-trial.ts -> @erp/intake-files: not-allowed:portal->intake-files` (the portal has no `src`)
   - `apps/admin/src/zz-trial.ts -> @erp/intake-files: not-allowed:admin->intake-files`
   - `packages/blocks/src/zz-trial.ts -> @erp/intake-files: not-allowed:blocks->intake-files`
   The portal's own list already refused it, so nothing was added there.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
6. `Contract differences:` and the `Verify:` line: below.

Verify: exit 0 in 1715.1 s

The whole `pnpm verify`, after the last change of code: `Test Files 1633 passed | 26 skipped (1659)`, `Tests 65689 passed | 48 skipped (65737)`, `verify: ok in 1715.1 s`. Only `docs/DECISIONS.md` and this report changed afterwards. Copy: `.tmp/timps1-verify-TIMPS1S06b.json`. An earlier full run stopped at lint (import order in the new test), which was fixed.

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

14.2 (`@erp/intake-files`):
- Also exports the value `DEFAULT_READ_LIMITS`. A caller's `limits` can only lower them.
- The 25 MB server limit (M14) is not in the package; the server passes it. The server is to pass lower limits than the design's (docs/DECISIONS.md, the `TIMPS1:` line, step S06d).
- HTML, XML, PostScript, RTF and PDF text is `unknown_format`, not CSV.
- JSON deeper than 1,000 levels is `corrupt`; JSON is also refused by nested values (`maxCells`) and by more than 50 times `maxTables` top-level keys.
- A CSV data row of more than `maxColumns` fields refuses the file instead of being cut.
- `maxUnpackedBytes` also bounds the characters a workbook gives out.
- Fixed limits the design lacks: over 5,000,000 `<c>` elements (header cells counted) `too_many_cells`; over 5,000,000 `<row>` `too_many_rows`; over 40,000,000 XML start elements or over 200,000 different JSON keys `too_many_cells`; over 20,000 archive entries in one read `too_many_entries`.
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
