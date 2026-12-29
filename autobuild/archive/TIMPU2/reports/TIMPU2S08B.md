STATUS: BLOCKED

The step cannot be finished as the brief and its checks have it. Both edits are made and in the working tree, but the line `"@erp/intake": "workspace:*"` under `dependencies` of `packages/intake-docs/package.json` breaks one test of that package, and the file that would have to change (`packages/intake-docs/src/process/host.ts`) is under "Do not change". The full `pnpm verify` was not run: it cannot exit 0 while that test fails.

## What is wrong

`readablePaths()` in `host.ts` walks the `dependencies` of `package.json` and lets the reading process read the folder around each package (`found.slice(0, -name.length - 1)`). It takes every package to lie in a `node_modules` folder. A workspace package is a link to `packages/intake`, so:

- the folder is cut off wrongly: `/home/user/System_infra/pac`;
- the dependencies of `@erp/intake` are followed, and seven more folders become readable to the process: `@date-fns/tz`, `@date-fns/utc`, `@noble/hashes`, `date-fns`, `leven`, `libphonenumber-js`, `zod` (26 paths before, 34 now, counted with a copy of the function).

`packages/intake-docs/test/host.test.ts`, "gives a process the same command line, folder and empty environment for any document", fails, alone as well as in the package's run:

    AssertionError: expected [ '/home/user/System_infra/pac' ] to deeply equal []

The test is right: the type edit must not widen what the reading process may read.

## Ways out (one must be chosen; I may take neither)

- **A, recommended: the line goes under `devDependencies`.** Only types are imported, and `readablePaths` does not look there, so the process reads what it read before and `host.ts` stays as it is. Tried, then put back: host.test.ts and doors.test.ts passed unchanged, the package's typecheck and `node tools/verify.mjs --only check` were ok; the one failure was corrected case 1, whose list reads `dependencies`. It needs: the brief's edit 2; the first check in `autobuild/plan.json` (it asks for `p.dependencies['@erp/intake']`); case 1 back to its old list, with a new line for the dev dependency if wanted; `imports.test.ts` otherwise as it is now.
- **B: one line in `host.ts`**, skipping a package that does not lie in `node_modules`: `if (found === null || !found.endsWith(join('/node_modules', name))) continue;`. In the copy of the function this gives exactly the 26 paths of before; it was not run in the package. It needs `host.ts` added to "Owns" and to the check on changed files, and, as it touches what the process may read, an independent review.

## Done when

- `pnpm verify` exits 0: **not met, not run** (see above). Run one by one: `--only typecheck` ok, `--only lint` ok, `--only check` ok.
- All tests of the two packages pass: **not met**. `pnpm test packages/intake/`: 2304 passed. `pnpm test packages/intake-docs/`: 1 failed (the one above), 1555 passed.
- Only the agreed files differ in the two packages: met. `packages/intake`: `src/table.ts`, one word. `packages/intake-docs`: `src/table.ts`, `package.json`, `test/imports.test.ts`.
- `DocumentBundle` is nowhere and the evaluation and tests pass: met. No hit in packages, apps, tools; it is still named in briefs, earlier reports and the plan under `autobuild/`. `pnpm test packages/server/test/intake/ packages/server/test/ai-eval`: 2899 passed.
- The four lines the report must have: below.

Edit 1: `packages/intake/src/table.ts`, `SourceBundle.kind` gains `'document'`. No test there pinned the kinds.

Edit 2: `packages/intake-docs/src/table.ts`, `export type { Cell, SourceTable } from '@erp/intake';` in place of its own two; the line in `package.json`; `[T('intake')]` and two comments in `.dependency-cruiser.cjs`; `pnpm-lock.yaml` by `pnpm install`.

Test corrected: `packages/intake-docs/test/imports.test.ts`

1. old `it('depends on the eight packages of the track and on no workspace package', ...`, new `it('depends on the eight packages of the track and, for its table types, on @erp/intake', ...`; the list gains `'@erp/intake',`.
2. "refuses a workspace package, another package and another Node module": old `expect(refused("export * from '@erp/intake';")).toHaveLength(1);`, new `expect(refused("export * from '@erp/records';")).toHaveLength(1);`.

Added, stricter: "takes types alone from @erp/intake, and nothing at run time" (ten forms refused, each also beside an allowed line). Shown on the real source: with `import { assertTable } from '@erp/intake';` put into `src/table.ts` for a moment, "has files and no violation" failed with "src/table.ts imports @erp/intake other than by import type or export type".

Frozen: none

Deviations: none in the code. Rule 14: nothing generic was built, so nothing was searched.

Skipped: no live check belongs to this step.

Not repaired, outside "Owns":

- `packages/intake/src/table.ts`, header: "Each of the two packages declares these three types itself until TIMPS" is still true of `@erp/intake-files` only as a copy without `'document'`; `packages/server/src/intake/sources/table.ts` is a third copy without it.
- `packages/intake-docs/test/imports.test.ts`, header: "It never imports a workspace package" is no longer exact; the brief allows no other line. The exception stands at the new constant.
- `docs/ARCHITECTURE.md` line 69, `intake-docs   -> (none)`, should name `intake (types only)`.
