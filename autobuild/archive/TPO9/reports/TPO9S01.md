STATUS: DONE

TPO9S01: `packages/posts` (`@erp/posts`) exists with the types of design 7.1 and 7.2, fenced off by dependency rule, pure test and surface test.

## Done when

1. `pnpm install --frozen-lockfile`, gate, `pnpm test tools/checks`, the three phases
   - `pnpm install --frozen-lockfile`: "Already up to date", exit 0
   - `node autobuild/steps/tpo9-checks.mjs step TPO9S01`: "tpo9 step TPO9S01: ok", exit 0
   - `pnpm test tools/checks`: 16 files, 420 tests passed, exit 0
   - `node tools/verify.mjs --only typecheck`: "verify: ok in 46.5 s"; `--only lint`: "verify: ok in 8.6 s" (biome on `packages/posts`: no finding); `--only check`: "verify: ok in 59.6 s"
   - `pnpm exec vitest run packages/posts`: 3 files, 154 tests passed (walk 105, pure 44, surface 5)

Package tests: 0.2 s

No full `pnpm verify` in this step, as the brief says (TPO9S02 and TPO9S10 run it).

2. Planted imports (in a file `packages/posts/src/planted.ts`, removed afterwards)

| Import | `check:imports` | `test/pure.test.ts` | package `typecheck` |
| --- | --- | --- | --- |
| `node:fs` | refused: `posts-core` | refused | refused (TS2882) |
| `@erp/db` | refused: `not-allowed:posts->db` | refused | refused (TS2882) |
| `zod` | not refused (it judges folders and built-ins only) | refused | refused (TS2882) |

3. `git diff --numstat`: added lines only in the shared lists: `.dependency-cruiser.cjs` 14/0, `tools/checks/layout.mjs` 1/0, `pnpm-lock.yaml` 15/0, `docs/DECISIONS.md` 23/0. `autobuild/state.json` was already modified before this step began and is not mine.

## What was built

- `src/`: `rules`, `doc`, `states`, `plan`, `wire`, `limits` copied unchanged from `autobuild/steps/tpo9-src`; `index.ts` with named exports, one clause per file, the nine values of the brief, and the comment on what each later step adds.
- `test/walk/`, `test/x-weights.json` copied unchanged; `test/pure.test.ts`; `test/surface.test.ts`.
- `docs/DECISIONS.md`: T1 to T22 and the `script-sdk` line.

Existing code: nothing searched; the step is platform types and wiring.

Deviations: none. The types and samples were not changed. The reviewer's walk of the type table was not done by this step.

Skipped: none.
