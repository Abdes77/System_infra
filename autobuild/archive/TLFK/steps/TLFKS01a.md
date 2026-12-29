# TLFKS01a · The package: types, index, gate, shared lists

## Outcome

`packages/finder` (`@erp/finder`) exists with the files that every later step shares, so that they can be built side by side without editing one file twice. No function yet; the shared helpers come with TLFKS01b.

## Read

- autobuild/steps/types.ts.txt (the types, decided in the plan; copy, do not retype)
- packages/ads-signals: package.json, tsconfig.json, test/surface.test.ts, test/imports.test.ts, test/source.test.ts, test/source-tokens.ts; packages/ads-wire-tiktok/test/imports.test.ts (a list of allowed packages; the simple reader there is enough)
- tools/checks/layout.mjs, tools/checks/pins.mjs (`allowedMajor`), .dependency-cruiser.cjs (`folders`, `allowed`), pnpm-workspace.yaml (`catalog`)
- docs/ARCHITECTURE.md lines 1 to 60 and 134 to 142 (table of packages, import rules)

## Owns

- packages/finder/** without `src/internal`, `src/data`, `test/random.ts`; one entry each in tools/checks/layout.mjs, .dependency-cruiser.cjs (`folders`, and `'packages/finder': []`), pnpm-workspace.yaml, tools/checks/pins.mjs, docs/ARCHITECTURE.md (the package's row and its two rule lines), docs/DECISIONS.md (the heading `## Final build, track TLFK` at the end); pnpm-lock.yaml by `pnpm install`

## Interfaces (what later steps rely on)

- **package.json**: as ads-signals; `dependencies`: `tldts`, `libphonenumber-js`; `devDependencies`: `fast-check`, `typescript`, `vitest`; all `catalog:`. Catalog: `tldts` 7.6.10 (MIT), and the line of track TADK `"fast-check": 5.0.1`. `allowedMajor`: `'fast-check': '5'` with TADK's comment `// Generated histories in the tests of @erp/ads (TADKS01; MIT, development only).`, and `tldts: '7'` with one of its own.
- **tsconfig.json**: `"include": ["src", "test/**/*.cases.ts", "test/**/*.reference.ts"]`, so that the expected cases are typechecked; they import no Node module.
- **src/types.ts**: byte for byte autobuild/steps/types.ts.txt. **src/index.ts**: `export type * from './types.ts';` and one `export * from './<module>.ts';` for each of the 13 modules `address answer days fixed form guard law letter money plan same score share`. Each module file is made here with a one-line comment that names its subject and its step, and `export {};`. This is the arrangement, not a stub: a later step writes into its own file and never opens index.ts.
- **test/gate.mjs**: `node packages/finder/test/gate.mjs <name>…` runs `packages/finder/test/<name>.test.ts` of each name with vitest's JSON reporter into a fresh file under `.tmp/finder/` and exits 1, with one line saying why, when a file is missing, was not run, has no passed test, a failed one, or one that is skipped, pending or todo, or when vitest itself fails. On success one line. No name: exit 2. It exports the pure `judge(report, names): string[]` (the reasons, none: good) and runs only when it is the entry point.
- **test/purity.test.ts**: imports (only relative inside `src`, `tldts`, `libphonenumber-js`, and an old version of these two under an alias `-v<number>`), and names refused in `src`: `Date.now`, `new Date()` without an argument, `Math.random`, `process`, `globalThis`, `performance`, `crypto`, `fetch`, `eval`, `Function`, `toLocale…`, `localeCompare`, `setTimeout`; `Intl` outside `src/days.ts`. Each rule has a case that proves it bites.
- **test/surface.test.ts**: the final list of public values by module; it fails for an exported value that is not on the list, for a changed form of index.ts, a second `exports` entry, `sideEffects` other than false. That all are there is tested by TLFKS14. The list: address `addressKindOf`; answer `answerMeans newTextOf`; days `brakeOf mailboxAllowance sendAt`; fixed `callerText finishLetter fixedLanguageOf fixedTexts ruleHash stopPage`; form `legalFormOf`; guard `mayApproach`; law `LAW lawRowOf openCountries`; letter `checkLetter`; money `emptyShare guardView shareStep`; plan `checkFinderPlan finderPlanHash`; same `KEY_RULES allKeysOf keysOf`; score `orderOf scoreOf`; share `SHARE_RULE shareOf`.

## Rules of this track

- The gate of this step is the list under "Done when". This holds for the builder and the reviewer: neither runs `pnpm verify` or `pnpm test:e2e` (TLFKS14 does); the commands under "Done when" take their place. Nobody can be asked: take the default and add a line `- <step id>: …` at the end of the section `## Final build, track TLFK` of docs/DECISIONS.md. Put the same lines into the report under `Decisions:`, since the calling session copies them from there.
- `src` is pure: it imports only relative files, `tldts` and `libphonenumber-js`; no clock (`Date.now`, `new Date()` without an argument), no randomness, no network, no `process`; `Intl` only in `src/days.ts`. `test/purity.test.ts` checks it. Plain Node runs the files: imports end in `.ts`, JSON with `with { type: 'json' }`, no `enum`, namespace or parameter property.
- `pnpm check` refuses the words `company`, `companies`, `contact`, `deal` as names and in strings of `src/**/*.ts`. Say `legal_person`, `business`, `approach`. `.json` is not read: every word list and every text for people stands in `src/data/*.json`. A list of phrases may be one text separated by `|`, which keeps the file short.
- Everything a module file exports is public, and `test/surface.test.ts` refuses a name that is not on its list. What modules share stands in `src/internal/`.
- Tests that run in both environments: `test/<name>-run.ts` exports `register…Tests(windowType)`, called by `test/<name>.test.ts` (happy-dom) and `test/<name>.node.test.ts` (node), as `packages/ads-signals/test/fatigue-run.ts` and its two callers do.
- At most about 770 lines of code, data and tests together. No real mailbox, website, model or account.
- Other steps may be built at the same time: a red check in a file you do not own is not yours to repair; name it in the report. Nothing under `packages/server`, no migration, no feature key, no screen.
- After this step `src/types.ts`, `src/index.ts` and `test/gate.mjs` are frozen for all others.

## Done when

- `cmp autobuild/steps/types.ts.txt packages/finder/src/types.ts` is silent
- `node packages/finder/test/gate.mjs purity surface gate` exits 0: `gate.test.ts` gives `judge` hand-made reports (good, missing, none passed, failed, skipped, todo) and starts the process once, for a missing file. It writes no test file into the tree: lint and check walk it at the same time
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `pnpm install --frozen-lockfile` changes nothing

## Out of scope

Any function of the public list; `src/internal/**` and `test/random.ts` (TLFKS01b); docs/ARCHITECTURE.md beyond the package's lines.
