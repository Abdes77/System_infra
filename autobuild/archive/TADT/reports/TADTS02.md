STATUS: DONE

TADTS02 · The package, the contract copy and the constants

`packages/ads-wire-tiktok` (`@erp/ads-wire-tiktok`) exists. It exports `wire: AdsWire`, `WIRE_NOTES` (empty) and the types of `wire.ts`. All 28 members (23 operations, 4 manager operations, `leadHook`) are stand-ins listed in `test/open.ts`; `accountOf` throws.

Verify: exit 0 in 1534 s

(`pnpm verify` in the background by the brief's script, nothing edited meanwhile; `.tmp/tadt/verify-TADTS02.json`: success, 1414 files, 50481 passed, 0 failed, 46 skipped.)

## Done when

1. `src/wire.ts` has the hash, and the `imports`, `wire-copy`, `members` and `csv` tests pass.
   - `sha256sum packages/ads-wire-tiktok/src/wire.ts` -> `c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3` (made with `cp`).
   - `pnpm test packages/ads-wire-tiktok` -> `Test Files 6 passed (6)`, `Tests 43 passed (43)`: csv 8, csv.node 8, imports 11, members 10, not-built 4, wire-copy 2.
2. The four checks exit 0.
   - `pnpm check:licences` -> `licences ok: 809 packages`
   - `node tools/checks/layout.mjs` -> `layout ok: 4 apps, 34 packages`
   - `node tools/checks/pins.mjs` -> `pins ok: 94 catalog entries, 39 manifests`
   - `pnpm check:imports` -> `imports ok: 3349 files, 16298 imports`
3. Only the owned files changed.
   - `git diff --stat`: `.dependency-cruiser.cjs` (+2), `docs/DECISIONS.md` (+3), `pnpm-lock.yaml` (+30), `pnpm-workspace.yaml` (+1), `tools/checks/layout.mjs` (+1), `tools/checks/pins.mjs` (+2), and the new folder `packages/ads-wire-tiktok/`.
   - `autobuild/state.json` also shows as modified. It was already modified when this step started (the orchestrator's); not touched.
   - The lock file gains the `csv-parse` 7.0.3 catalog entry, package and snapshot, and the new importer; nothing else.
4. The gate's commands exit 0.
   - `pnpm --filter @erp/ads-wire-tiktok typecheck` -> clean.
   - `pnpm exec biome check packages/ads-wire-tiktok` -> `No fixes applied`, no findings.
   - `node tools/verify.mjs --only typecheck` -> `38 successful, 38 total`; `--only lint` -> `pnpm lint ok`; `--only check` -> `check ok: ... selftest`.
   - Full verify: the `Verify:` line above.
5. `Not confirmed:`, `For the chain session:` and `Rule 14:` are below.

Not confirmed: none.

For the chain session:
- `csv-parse/sync` (7.0.3) needs Node's global `Buffer` ("Buffer is not defined" when it is deleted); this package uses `csv-parse/browser/esm/sync`. Track TADB takes the same package and may want the same entry. The catalog and pins lines here are the ones the brief gives both tracks; the comment line in `pins.mjs` may differ at the merge: keep one.
- The type files of `csv-parse` name `@types/node`, so a typecheck of a package importing it sees Node's globals: `tsc` alone would not refuse a `Buffer` or `process` in that package's `src`.

Rule 14: the CSV reader is the npm package `csv-parse` 7.0.3 (MIT, no dependency), chosen by TADTS01 and named by the brief; no search of my own. The repository was not searched for a second CSV reader to reuse, because `src` may import no `@erp/` package (Q41.901). Nothing was copied, so `THIRD_PARTY.md` is unchanged.

Deviations:
- One test file beyond the brief's list, `test/not-built.test.ts`: it pins what the stand-ins do (build throws, parse answers class `unknown`, the hook accepts nothing, `accountOf` throws). TADTS14 removes it with `src/not-built.ts`.
- `src/not-built.ts` also exports `leadHookNotBuilt` and `accountOfNotBuilt`. `members.test.ts` knows the hook stand-in by identity with the former, so the step that empties the file has to change that line too.
- A stand-in says `effect: 'change'` for every member (`docs/DECISIONS.md`).

Skipped: none (no live check in this step).
