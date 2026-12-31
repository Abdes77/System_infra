STATUS: DONE

- `node autobuild/checks/harness.mjs`: "harness ok: LIMIT_MS 5000 by default, --limit-ms parsed, judged and refused as specified".
- `pnpm exec vitest run tools/test/under-load.test.ts`: 16 passed (new cases: default limit, option parsed, refused 0/-1/1.5/abc/empty/missing value, judged below and at a given limit).
- `pnpm typecheck`: passes (turbo cached).
- `pnpm lint`: biome on the two owned files is clean. The whole-repo run reports one error in `packages/db/test/email-platform.test.ts:111` (useTemplate), outside this step, not touched.
- `guards.mjs`, `loosening.mjs`, `scripts.mjs`: all ok.

Changes: `tools/test/under-load.mjs` (`--limit-ms`, `parseArgs` returns `limitMs`, `judge(..., limitMs = LIMIT_MS)`, start line prints `limit <ms> ms`, header documents the option); `LIMIT_MS = 5000` unchanged. The harness was not run under load.

Deviations: none.
Skipped: none.

For the chain session: `pnpm lint` fails repo-wide on `packages/db/test/email-platform.test.ts:111` (biome lint/style/useTemplate), a file outside this track's ownership.
