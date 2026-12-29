STATUS: DONE

# TWS5S10: the check `knowledge-door`, its self-test and the recipe "Read the knowledge base"

Built: `tools/checks/knowledge-door.mjs`, `tools/checks/knowledge-door-allow.json` (one `outside` entry, seven `inside` files as the brief expected), its line in `tools/checks/index.json` after `log-tables`, 12 fixtures, `tools/checks/test/knowledge-door.test.ts` (7 cases), and the HOWTO section plus the sentence in "Use the knowledge base from a module". The check found no way round in product code on this branch.

## Done when

- Full verify (`pnpm verify`, detached, `.tmp/TWS5S10-verify.log`): ends `verify: pnpm test ok in 1896.6 s`, `verify: ok in 1896.8 s`, `exit 0 in 1897 s`.
- `node tools/checks/knowledge-door.mjs`: `knowledge-door ok: 1487 files, 1 exceptions outside the folder, 7 files of the folder with SQL`.
- `pnpm check:selftest`: the 12 `knowledge-door/*` cases "fails as expected"; `selftest ok: 215 fixtures of 38 checks`.
- `pnpm test tools/checks/test/knowledge-door.test.ts`: `Test Files 1 passed (1)`, `Tests 7 passed (7)`.
- `ls tools/checks/fixtures/knowledge-door | wc -l`: 12.
- `grep -c '^## Read the knowledge base' docs/HOWTO.md`: 1 (25 lines, limit 45).
- The import shown failing, written for a moment to `packages/server/src/inbox/ai/zz-door-probe.ts` (then removed): `packages/server/src/inbox/ai/zz-door-probe.ts:1: names coreFacts of the knowledge folder; read facts with readKnowledge (docs/HOWTO.md, "Read the knowledge base")`, exit 1.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.

Verify: exit 0 in 1897 s

Reused: `finish`, `sourceFiles`, `isTestPath`, `lineOf` of `tools/checks/lib.mjs`; `@swc/core`, already a root development dependency (no new package, no registry search: the check is platform-specific).

Deviations:
- Parsing is by `@swc/core`, not `tokens` of `lib.mjs`: `tokens` drops punctuation (no `import *`) and a regular expression with a quote makes it lose its place. Comments are still no code. DECISIONS line added.
- A `test/` folder inside `src` is read as source (only `isTestPath` is left out), because product code can import it and `egress-only`/`log-tables` read it too; the brief said "any `test/` folder". DECISIONS line added.
- Stricter than listed: a listed file that exports a listed name again fails; `index.ts` of the folder may not export a reading function under another name or use `export *`; a Drizzle table of the five in an unlisted file of the folder fails; `import()`/`require` of the folder outside it fails whatever it takes; a file that cannot be parsed fails.
- The brief's probe path `'../../knowledge/index.ts'` reaches the folder only from a subfolder of `inbox/`, so the probe was written to `inbox/ai/`. From `inbox/` itself the right path is `'../knowledge/index.ts'`, which the fixtures cover.

For the reviewer (named in the check's header): names or paths put together at run time, a search path, `createRequire` or `import.meta.glob`, a function in a listed file or a new folder file that hands on what it read, the row a write of the fact store returns (`pinItem` and the like are not on the brief's list), and the choice of the right reader.

Skipped: none.
