STATUS: DONE

# TAB1S08b: the check experiments-imports

`tools/checks/experiments-imports.mjs` is registered in `tools/checks/index.json` before `selftest`, with four fixtures under `tools/checks/fixtures/experiments-imports/` (package-name, relative-path, export-from, dynamic-import).

## Done when

- `node tools/checks/experiments-imports.mjs` exit 0: `experiments-imports ok: 1555 files; only listed files import the engine`.
- `pnpm check:selftest` exit 0: `selftest ok: 208 fixtures of 38 checks`, with each of the four `experiments-imports/*` cases `fails as expected`.
- Planted by hand: `packages/server/src/procedures/zz-planted.ts` was found (`zz-planted.ts:1: imports the test engine (@erp/server/experiments)`, exit 1), then removed; the check was ok again.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` all exit 0 on the final files.
- Full `pnpm verify` (through `tab1-verify.sh`) exit 0.

Each fixture also holds listed files and a test that import the engine. They sort before the page in the walk, and `expect.txt` starts with the report header followed by the page's line, so the self-test fails if one of them were named.

A temporary probe outside the repository also reported: `import type`, `typeof import()`, `require()` with a template literal and a line break, `export * as … from`, `import x = require()`, `import()` with `+`, a `\u` escape in the path, and `../../../server/src/experiments`. It did not report `../experiments-old`, `@erp/server/experimentsX`, or the text inside a comment or a plain string.

Verify: exit 0 in 1721 s
Selftest: 45 s
Rule 14: the only generic piece is reading imports from source. TypeScript 7 (installed) exports no stable parser API, so the check uses `@swc/core` (Apache-2.0), already a root dev dependency. No dependency added, nothing copied.
Settled details: a listed file outside `packages/server/src/experiments/` may import the engine, and `export … from` it there is reported (a page could otherwise import that file unseen). A template or `+` is judged by its fixed start. Only files containing `experiments` or a `\u`/`\x` escape are parsed. Tests are what `isTestPath` says, so a `*.test.ts` under `src/` is checked like source.
For later steps: the check reads direct imports only. A listed file that imports a name and exports it again in a separate statement, or wraps the engine in its own function, is not followed; reviews of `packages/server-admin/src/experiments/**` and `jobs/index.ts` should watch for that. `packages/server-admin/src/procedures/experiments.ts` (TAB1S09) is already listed.

Deviations: none from the brief beyond the extra `export … from` rule above (also in `docs/DECISIONS.md`).
Skipped: none.
