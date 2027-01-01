# TAB1S08b: review

Two problems found and repaired, both in `tools/checks/experiments-imports.mjs`. No MUST.

1. SHOULD: a page could load the engine unseen with an ordinary `import()`. Not reported before: `import('../experiments/index.ts' as string)` (also `!` and `satisfies`), `import('../' + 'experiments/index.ts')`, a template with a constant part, and `const p = '@erp/server/experiments'; import(p)`. The check now reads through casts, `+`, templates and a `const` of the same file. New fixture `computed-path`; it also holds a path that only contains the word and must not be named.
2. SHOULD: a listed file could hand the engine on in two statements. `export … from` in a listed file was refused, but `import { a } from <engine>; export { a };` and `export default a` were not, so a page could take the engine from `jobs/index.ts`. Both are now reported. New fixture `handed-on`: the builder's own rule against `export … from` had no fixture either. The message is now `hands the test engine on (<path>)`.

A line in `docs/DECISIONS.md` records both. The sentence in the builder's report under `For later steps:` that a separate export is not followed no longer holds.

Still not followed, and accepted: a listed file that wraps the engine in its own function, a ternary inside `import()`, `createRequire(…)('…')` in one expression, `require.resolve` and `import.meta.glob`. Reviews of `packages/server/src/jobs/index.ts` and `packages/server-admin/src/experiments/**` should watch for wrappers.

## Tried and found in order

- Reported: a line break inside the statement, `import type`, `typeof import()`, `import('…').Type`, `require?.()`, `import x = require()`, `export * as`, an import with attributes, a `#!` line, text that is not ASCII before the import (the line number stays right), `../../../server/src/experiments`, a `.cts` file of an app.
- Not reported: `../experiments-old`, `./experiments.ts`, `@erp/experiments`, a comment.
- The allowed list is the four patterns of the brief with reasons and the comment about TAB5; tests are what `isTestPath` says; the entry in `index.json` stands before `selftest`. Each of the builder's four fixtures holds a listed file and a test, and fails if one of them is named.
- `@swc/core` was already a root dependency; nothing was copied, no product code changed.

## Commands, on the final files

- `node tools/checks/experiments-imports.mjs`: exit 0, `experiments-imports ok: 1555 files; only listed files import the engine`
- `pnpm check:selftest`: exit 0 in 43 s, `selftest ok: 210 fixtures of 38 checks`
- a file planted in `packages/server/src/procedures` was found (exit 1) and removed again
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run again, as `autobuild/steps/TAB1-common.md` says for reviewers; the `Verify:` line of the builder's report is from before these repairs.

Frozen files changed: none.
