STATUS: DONE

# TADLS02: Package, contract, constants

`@erp/ads-wire-linkedin` exists, holds the shared contract byte for byte and exports `wire` (constants, `operations: {}`, `manager: null`, `leadHook: null`), an empty `WIRE_NOTES` and the contract's types. No operation is built and no stand-in exists. `test/operations.ts` is the one list of the 23, 5 and 13 names and of the 28 effects.

Verify: exit 0 in 1245 s (1411 test files, 50527 tests)

## Done when

1. `node autobuild/steps/tadl-checks.mjs contract`, `package`, `scope`: `tadl contract ok`, `tadl package ok`, `tadl scope ok`. `sha256sum src/wire.ts` gives `c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3`, and `pnpm exec biome check` wants no change.
2. `node autobuild/steps/tadl-checks.mjs tests imports.test.ts contract-copy.test.ts surface.test.ts`: `43 tests passed`, `tadl tests ok`.
3. `pnpm install --frozen-lockfile`: `Already up to date`. `node tools/checks/no-crm-code.mjs`: `no-crm-code ok: 1350 files`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (`layout ok: 4 apps, 34 packages`, `imports ok`, `no-eval ok`, `env-example ok`). `pnpm --filter @erp/ads-wire-linkedin typecheck` also passes.
5. `node autobuild/steps/tadl-checks.mjs save TADLS02`: the `Verify:` line above, `tadl save ok`; the record is `autobuild/reports/TADLS02.verify.json` (`failedTests` 0, `importsTest` passed).

Shared files: one line in `tools/checks/layout.mjs`, two lines in `.dependency-cruiser.cjs`, the importer block in `pnpm-lock.yaml`, one line in `docs/DECISIONS.md`.

Rule 14: no new search (TADLS01's table names the package shape and the import test). The import test parses with `parseAst` of the installed `vitest`; no dependency added.

Deviations:

- `test/imports.test.ts` reads the source with `parseAst` of `vitest/node`, not with the regular expressions of the country-packs test: those cut code after a `/*` or `//` inside a string, which would hide a forbidden call, and the catalog's TypeScript 7.0.2 has no stable parser API. Noted in `docs/DECISIONS.md`.
- A dynamic `import()` of a variable has no breaking case of its own: `check:no-eval` reads test files as text and refuses that wording. The case with a literal path proves the same rule (one syntax node for both).
- `adapter.ts` has no `accountOf` yet; step 04 writes `account-of.ts` (contract, section 3).

Skipped: none (the step has no live check).
