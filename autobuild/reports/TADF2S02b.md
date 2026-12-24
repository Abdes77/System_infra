STATUS: DONE

# TADF2S02b: the server may use the wire

Added `@erp/ads-wire-meta` to `packages/server` (one line each in `.dependency-cruiser.cjs` and `packages/server/package.json`),
`P/pages.ts`, `PT/fixtures.ts`, `PT/pages.test.ts` and `PT/fields.test.ts`. No difference between `PT/fields.json` and the wire
was found.

## Done when

- Lockfile: `pnpm install --lockfile-only`, then `git diff --stat pnpm-lock.yaml` shows 3 added lines, the three of
  `'@erp/ads-wire-meta'` under `packages/server`; `pnpm install --frozen-lockfile` ended "Done".
- `pages.test.ts` (39 tests): exactly the four operations, each with and without a Page, the other 32 and unknown names never
  refused. Passed.
- `fields.test.ts` (215 tests): all 36 operations with every build fixture, each kind and level; the sources of the wire read
  as text; six hostile texts, alone and appended, in every text and empty place of every input and of the context. Passed.
- `node autobuild/steps/tadf2-checks.mjs tests PT/pages.test.ts PT/fields.test.ts`: "Tests 254 passed (254)", "tadf2-checks
  tests: ok", 5.07 s. `T` (`pnpm test packages/server/test/advertising/platforms/meta`): 7 files, 2508 tests passed.
- `tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S02b`: each "ok".
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Full `pnpm verify`, run alone to its end: `.tmp/tadf2-verify-TADF2S02b.log` ends "verify: ok in 1530.3 s", "TADF2-EXIT 0";
  `tadf2-checks.mjs fullrun TADF2S02b`: ok.

Verify: exit 0
Rule 14: nothing generic in this step
Not confirmed: none
Provides: `P/pages.ts`: `PAGE_OPERATIONS: ReadonlySet<string>`, `pageRefusal(operation: string, pageId: string | null | undefined): 'page_missing' | null` (an empty text counts as no Page). `PT/fixtures.ts`: `wireFixtures: readonly WireFixture[]` (`{ operation, file, kind, ctx, input, request?, response?, value?, error? }`), `allOperations: ReadonlyMap<string, AnyOperation>`, types `FixtureKind`, `WireFixture`, `AnyOperation`.
Deviations: `pnpm install --offline` fails here (`ERR_PNPM_NO_OFFLINE_META` for `@babel/types`, unrelated), so `--lockfile-only` was used, as the brief allows. In the `fields` net, `account-of.ts` and `wire.ts` stand in a second list of files that name `fields` but send nothing (docs/DECISIONS.md).
Skipped: none
UI deferred: none
