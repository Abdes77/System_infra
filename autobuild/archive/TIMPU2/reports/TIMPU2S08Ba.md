STATUS: DONE

`Cell` and `SourceTable` are declared in `@erp/intake` and taken from there by `@erp/intake-docs`; a document's bundle is a `SourceBundle`. One point needs a decision by somebody else: see "Open" (what the reading process can read through the new link).

The work was in the tree from an earlier session. This session read it against the brief, corrected one outdated line of docs/DECISIONS.md and ran every check below itself.

## Done when

**`pnpm verify` exits 0.** Full run, 13:51 to 14:40 UTC, nothing changed meanwhile; `.tmp/timpu2s08ba-verify.log` ends `verify: ok in 2970.5 s`, `exit 0`. 2707 test files passed, 34 skipped; 116313 tests passed, 63 skipped (this step adds no skip).

Verify: exit 0

**All tests of the two packages pass, `host.test.ts` unchanged.**

- `pnpm test packages/intake/`: 33 files, 2304 tests passed.
- `pnpm test packages/intake-docs/`: 29 files, 1556 tests passed. `git diff` shows no change to `host.ts` or `host.test.ts`.

**Only the agreed files differ.** `git diff --numstat -- packages/intake packages/intake-docs`:

    1   0   packages/intake-docs/package.json
    3   9   packages/intake-docs/src/table.ts
    28  2   packages/intake-docs/test/imports.test.ts
    1   1   packages/intake/src/table.ts

**`DocumentBundle` is nowhere; the evaluation and the document tests pass.** The plan's grep over packages, apps and tools finds nothing. It is still named in briefs and reports under `autobuild/`, which a step may not edit, and nowhere else. `pnpm test packages/server/test/intake/ packages/server/test/ai-eval`: 63 files, 2905 tests passed.

**The other checks of the plan** pass: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and the greps. Those that read this report could only be run by the gate.

**The four lines:**

Edit 1: `packages/intake/src/table.ts`, `SourceBundle.kind` gains `'document'`. No test there pinned the kinds, so none changed.

Edit 2: `packages/intake-docs/src/table.ts`, `export type { Cell, SourceTable } from '@erp/intake';` in place of its own two, the reader's rules kept in the header; `"@erp/intake": "workspace:*"` under `devDependencies` of its `package.json`; `'packages/intake-docs': [T('intake')]` and the two comments in `.dependency-cruiser.cjs`; `pnpm-lock.yaml` by `pnpm install`.

Test corrected: `packages/intake-docs/test/imports.test.ts`, case 2, "refuses a workspace package, another package and another Node module"

- old: `expect(refused("export * from '@erp/intake';")).toHaveLength(1);`
- new: `expect(refused("export * from '@erp/records';")).toHaveLength(1);`

Case 1, "depends on the eight packages of the track and on no workspace package", is unchanged, title and list.

Added, stricter: "takes types alone from @erp/intake, and nothing at run time". It refuses ten forms, each alone and beside an allowed line, and holds that `@erp/intake` is the only workspace package among `devDependencies`. For it, `importViolations` drops whole lines of the form `import type { ... } from '@erp/intake';` or `export type { ... } from '@erp/intake';` before it looks at what is imported.

Shown on the real source: with `import { assertTable } from '@erp/intake';` put into `src/table.ts` for a moment, "has files and no violation" failed with "src/table.ts imports @erp/intake, which is no dependency of the package". The file was put back before the full verify.

Frozen: none

## Open

**The reading process can read `packages/intake` through the new link where development packages are installed.** Its command line is the same as before (`host.test.ts` holds that), but `OWN` in `packages/intake-docs/src/process/host.ts` allows the whole of `packages/intake-docs/node_modules`, and Node's permission check follows links there. Tried with `node --permission --allow-fs-read=<intake-docs>/node_modules`:

- `packages/intake-docs/node_modules/@erp/intake/src/table.ts`: readable
- `packages/intake/src/table.ts`, the same file by its real path: `ERR_ACCESS_DENIED`

So `devDependencies` avoids the wider command line of TIMPU2S08B, but the statement "the process reads only what it read before" is not wholly true. It is our own source and holds no secret, and nothing loads it. Not repaired, because `host.ts` is under "Do not change". To close it, `OWN` would leave out `node_modules` and name the links of `dependencies` one by one. It is in docs/DECISIONS.md; the reviewer's proof that the process starts "without `@erp/intake` readable" will meet it.

Seen, not repaired (outside "Owns"):

- `packages/intake/src/table.ts`, header: "Each of the two packages declares these three types itself until TIMPS". The copies in `@erp/intake-files` and `packages/server/src/intake/sources/table.ts` do not have `'document'` (reported by TIMPU2S08B, not looked at again).
- `packages/intake-docs/test/imports.test.ts`, header: "It never imports a workspace package" is no longer exact; the brief allows no other line there.
- `docs/ARCHITECTURE.md`, `intake-docs -> (none)`, should name `intake` (types only) (reported by TIMPU2S08B, not looked at again).

Deviations: `importViolations` and the manifest type in `imports.test.ts` gained the few lines the new case needs, as the brief allows; otherwise none. In docs/DECISIONS.md the uncommitted line of the earlier session "blocked, left for the orchestrator" (`model-callers.test.ts`) was rewritten, because commit a8860afc3 has repaired that; the test passes. Rule 14: nothing generic was built, so nothing was searched.

Skipped: no live check belongs to this step.
