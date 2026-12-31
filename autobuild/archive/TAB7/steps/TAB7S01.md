# TAB7S01 · Package and contract

## Outcome

`packages/experiment-rules` (`@erp/experiment-rules`) exists and is known to the layout check, the import rules and the
catalog. It holds the types of its contract and its constants, no functions yet. Three guard tests keep it pure from now on. The next steps only add
functions; other tracks (TAB2, TAB3) are written against exactly these names.

## Read

- autobuild/steps/TAB7-rules.md: sections 1, 11 and 12
- docs/design/part-43.md: lines 423 to 515 only (the code block is your source, word for word)
- packages/ads-signals: package.json, tsconfig.json, src/index.ts, test/imports.test.ts, test/surface.test.ts, test/source-tokens.ts
- .dependency-cruiser.cjs lines 1 to 100; tools/checks/layout.mjs lines 1 to 50; tools/checks/pins.mjs lines 110 to 150; pnpm-workspace.yaml lines 90 to 110

## Owns

- packages/experiment-rules/** (new)
- one entry each: `'experiment-rules'` in `expected.packages` of tools/checks/layout.mjs; `'packages/experiment-rules'` in `folders` and
  `'packages/experiment-rules': [T('ads-signals')],` in `allowed` of .dependency-cruiser.cjs; `"fast-check": 5.0.1` in the catalog of
  pnpm-workspace.yaml (this exact version: tracks TADK and TSI0 add the same line); `'fast-check': '5',` with a comment (MIT, development only) in `allowedMajor` of
  tools/checks/pins.mjs, which refuses a catalog entry it does not know; pnpm-lock.yaml by `pnpm install`
- docs/DECISIONS.md: the heading `## Final build, track TAB7` at the end of the file and `- TAB7S01: …` lines below it

## Do not change

- Any other line of the shared files. No line that lets another package import this one (TAB2 and TAB3 add theirs). vitest.config.ts (a package it does
  not name runs in its happy-dom project by itself; a test that reads files starts with `// @vitest-environment node`).

## Interfaces

- package.json: as `packages/ads-signals`, plus `"dependencies": { "@erp/ads-signals": "workspace:*" }` (look at another package for the form used here); `devDependencies`
  `fast-check`, `simple-statistics`, `typescript`, `vitest`, each `"catalog:"`.
- `src/contract.ts`: every type of design 7.2 with its comments, the additions [S1], [S2], [S29] and `MoveInput` [S3] of the rules file, and in the
  comments the meanings [S4], [S5], [S6], [S14] (what `share` and `unitsPerDay` of the forecast are) and what a caller passes while `watching` ([S1]). Name the return type of `nextMove` `Move` and the input of
  `forecast` `ForecastInput`, so that they can be exported **[S22]**. The functions of 7.2 are not declared or stubbed: each later step exports the real one.
- `src/constants.ts`: the constants of rules section 11, each with one comment line saying what it is and that it is no setting.
- `src/index.ts`: named `export type { … } from './contract.ts'` only.
- `test/imports.test.ts`: every file under `src` imports only relative paths inside `src`; `@erp/ads-signals` only in `src/rates.ts`. With refused examples.
- `test/surface.test.ts`: the exported types are exactly the list; the exported values are exactly a list `VALUES`, empty now, which S03 to S05 extend.
- `test/pure.test.ts`: `src` names none of `Date.now`, `new Date`, `performance`, `Math.random`, `crypto`, `process`, `globalThis`, `fetch`, `setTimeout`, `eval`, `Function(`, `Intl`; no
  top-level `let` or `var`. `Date.parse` passes. One failing example per rule. Reading the text without comments is enough; do not copy the big token reader unless you need it.

Rule 14 of autobuild/RULES.md: nothing generic is written here; no search needed. Say so in the report.

## Done when

- `pnpm install --frozen-lockfile` and `pnpm check:licences` exit 0
- `pnpm test packages/experiment-rules` passes with the three test files
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- `node -e "import('./packages/experiment-rules/src/contract.ts')"` and the same for `src/index.ts` exit 0 (erasable TypeScript)
- the types of 7.2 are complete: the report lists each exported type once and says "7.2" or "added" beside it

## Out of scope

- Every function (S03 to S05), the cases (S02a, S02b), docs/ARCHITECTURE.md (S08).
