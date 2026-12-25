# TWS5S10 review: the check `knowledge-door`

No way round exists in product code on this branch: the check passes before and after the changes below. The problems were in what the check would have let through later. Each was shown with a probe file that the built check passed, or reported wrongly, and is now a test case.

## Found and changed

1. **Serious: every reader could be had without naming one.** `KNOWLEDGE_READERS` (exported by `readers.ts`) holds `searchReader` and `assistantReader`; `KNOWLEDGE_READERS.find((x) => x.key === 'search')` in any file passed. It is now an inner part: refused outside the folder and as an export of `index.ts`. `readHooks` and `assertKnowledgeReader`, imported past `index.ts`, are refused outside the folder too.
2. **Serious: files of the folder were skipped when their text lacks the word "knowledge".** `export { listItems as every } from './items.ts'` in a new file of the folder, or in `index.ts` with only such lines, was never parsed. Every file of the folder is now parsed.
3. **Serious: a guarded name hidden behind another one.** These passed:
   - in a file of the folder: `export { listItems as x } from`, `export * as store from './items.ts'`, `import { listItems as li }` with `export { li }`, `export const all = li` or `export default li`;
   - in `index.ts`: `assistantReader` under another name, and `readHooks` or `defineKnowledgeReader` through a renamed import;
   - in the listed file: a renamed import exported again;
   - a call of `defineKnowledgeReader` through a renamed import.

   The check now follows import aliases for all of them.
4. **Medium: Drizzle tables through the whole of `@erp/db`.** `export * from '@erp/db'`, `export * as db`, `const { knowledgeItems } = db`, `db['knowledgeItems']` after `import()`, and any namespace use in an unlisted file of the folder passed. All fail now.
5. **Minor: wrong line number.** A `\n` escape inside a quoted SQL string was counted as a line of the file.
6. **Minor: the header.** It named strings put together at run time, but not that literals joined with `+`, a comment inside the SQL name, and a table defined anew with `pgSchema` are missed too. It names them now.
7. **Minor: `docs/HOWTO.md`.** The table said `assistantReader` gets all facts; by default (`ai.sends` = `public`) it does not. The row now says "as far as `ai.sends` allows (below)".

Changed files: `tools/checks/knowledge-door.mjs`, `tools/checks/test/knowledge-door.test.ts` (3 new cases, none changed), `docs/HOWTO.md` (one row), `docs/DECISIONS.md` (one line).

## Checked, no change needed

- The exceptions list matches the brief: one `outside` entry with its five names, seven `inside` files with reasons.
- The builder's two deviations (parsing with `@swc/core`; a `test/` folder inside `src` counts as source) are sound and recorded.
- `packages/server/src/index.ts` and the exports of `packages/server/package.json` hand on only `keepStricterAfterRestore`, which returns no fact.
- No frozen contract file changed, no file copied from elsewhere, no new dependency.

## Left as named limits (in the check's header)

A wrapper function in a listed file or a file of the folder that returns what it read; names and paths put together; other loaders; whether the reader passed is the right one. The isolation review of a track has to look at these.

## Commands run after the last code change

- `pnpm test tools/checks/test/knowledge-door.test.ts`: 10 passed
- `pnpm check:selftest`: `selftest ok: 215 fixtures of 38 checks`
- `node tools/checks/knowledge-door.mjs`: ok, 1487 files, 1 exception outside, 7 files inside
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`
- 12 fixture folders; the HOWTO heading is there once

The full `pnpm verify` was not run again after the review's changes, as `autobuild/steps/TWS5-common.md` provides; the builder's run (exit 0) was before them.
