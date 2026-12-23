# TLFKS01 · The package: types, index, shared helpers, gate, shared lists

## Outcome

`packages/finder` (`@erp/finder`) exists with everything the later steps share, so that they can be built side by side without editing one file twice. No function of the product yet.

## Read

- autobuild/steps/types.ts.txt (the types, decided in the plan; copy, do not retype)
- packages/ads-signals: package.json, tsconfig.json, test/surface.test.ts, test/imports.test.ts, test/source.test.ts, test/source-tokens.ts; packages/ads-wire-tiktok/test/imports.test.ts (a list of allowed packages)
- packages/tax/test/calc-generate.ts lines 23 to 35 (`mulberry32`); tools/checks/layout.mjs, tools/checks/pins.mjs (`allowedMajor`), .dependency-cruiser.cjs (`folders`, `allowed`), pnpm-workspace.yaml (`catalog`)
- docs/ARCHITECTURE.md lines 1 to 60 and 134 to 142 (table of packages, import rules)

## Owns

- packages/finder/** ; one entry each in tools/checks/layout.mjs, .dependency-cruiser.cjs (`folders`, and `'packages/finder': []`), pnpm-workspace.yaml, tools/checks/pins.mjs, docs/ARCHITECTURE.md (the package's row and its two rule lines), docs/DECISIONS.md (the heading `## Final build, track TLFK` at the end); pnpm-lock.yaml by `pnpm install`

## Interfaces (what later steps rely on)

- **package.json**: as ads-signals; `dependencies`: `tldts`, `libphonenumber-js`; `devDependencies`: `fast-check`, `typescript`, `vitest`; all `catalog:`. Catalog: `tldts` 7.6.10 (MIT), and the line of track TADK `"fast-check": 5.0.1`. `allowedMajor`: `'fast-check': '5'` with TADK's comment `// Generated histories in the tests of @erp/ads (TADKS01; MIT, development only).`, and `tldts: '7'` with one of its own.
- **tsconfig.json**: `"include": ["src", "test/**/*.cases.ts", "test/**/*.reference.ts"]`, so that the expected cases are typechecked; they import no Node module.
- **src/types.ts**: byte for byte autobuild/steps/types.ts.txt. **src/index.ts**: `export type * from './types.ts';` and one `export * from './<module>.ts';` for each of the 13 modules `address answer days fixed form guard law letter money plan same score share`. Each module file is made here with a one-line comment that names its subject and its step, and `export {};`. This is the arrangement, not a stub: a later step writes into its own file and never opens index.ts.
- **src/internal/hash.ts**: `fnv1a64(text: string): bigint`, `fnv1a128Hex(text: string): string` (32 hex digits), `hash53(text: string): number` (the low 53 bits of `fnv1a64`), all over UTF-8 (`TextEncoder`), with BigInt. Vectors: `fnv1a64`: `''` cbf29ce484222325, `'a'` af63dc4c8601ec8c, `'foobar'` 85944171f73967e8; `fnv1a128Hex`: `''` 6c62272e07bb014262b821756295c58d, `'a'` d228cb696f1a8caf78912b704e4a8964, `'foobar'` 343e1662793c64bf6f0d3597ba446f18; `hash53('foobar')` 5701457269057512. (SHA-256 of `@noble/hashes` is not taken: Q39.101 allows two packages only. These hashes find a change, they do not resist somebody who looks for a collision; whoever can change a text can change the pinned file too. One DECISIONS line.)
- **src/internal/canonical.ts**: `canonicalJson(value: unknown): string`: keys sorted by code unit, `undefined` members left out, no spaces; throws a TypeError for what JSON does not hold (NaN, function, bigint).
- **src/internal/words.ts**: `foldText(text): string` (NFKC, lower case, typographic apostrophes and quotes made plain, white space runs to one space, trimmed); `wordsOf(text): string[]` (runs of letters, marks and digits, `'` inside a word kept, after `foldText`); `phraseList(joined: string): string[][]` (a `|`-separated text to word lists); `findPhrases(words, lists): { list: string; start: number; length: number }[]` for `lists: Record<string, string[][]>`: whole words only, at each place the longest phrase of any list wins and the search goes on behind it; two lists with the same phrase: the first named wins.
- **src/internal/domain.ts**: `registeredDomainOf(urlOrHost: string): string | null` with `tldts` in its default form (no private suffixes), lower case, null for an IP address, `localhost` or an unknown suffix.
- **src/internal/languages.ts**: `LANGUAGES = ['sv','fi','nb','fr','en']`; `languagesOf(country): readonly FinderLanguage[]`: SE sv; FI fi, sv; NO nb; FR fr; IE, GB, US en; CA en, fr; else empty; `toFinderLanguage(tag: string): FinderLanguage | null` by the first part of a BCP 47 tag, `no` and `nn` give `nb`.
- **src/internal/dates.ts**: `dayNumber(day: string): number | null` for a real `YYYY-MM-DD`, else null (`2026-02-30` is null).
- **test/random.ts**: `mulberry32(seed)`, `picker(random)` with `below(n)`, `pick(list)`, `chance(p)`.
- **test/gate.mjs**: `node packages/finder/test/gate.mjs <name>…` runs `packages/finder/test/<name>.test.ts` of each name with vitest's JSON reporter into a fresh file under `.tmp/finder/` and exits 1, with one line saying why, when a file is missing, was not run, has no passed test, a failed one, or one that is skipped, pending or todo, or when vitest itself fails. On success one line. No name: exit 2.
- **test/purity.test.ts**: imports (only relative inside `src`, `tldts`, `libphonenumber-js`), and names refused in `src`: `Date.now`, `new Date()` without an argument, `Math.random`, `process`, `globalThis`, `performance`, `crypto`, `fetch`, `eval`, `Function`, `toLocale…`, `localeCompare`, `setTimeout`; `Intl` outside `src/days.ts`. Each rule has a case that proves it bites.
- **test/surface.test.ts**: the final list of public values by module; it fails for an exported value that is not on the list, for a changed form of index.ts, a second `exports` entry, `sideEffects` other than false. That all are there is tested by TLFKS14. The list: address `addressKindOf`; answer `answerMeans newTextOf`; days `brakeOf mailboxAllowance sendAt`; fixed `callerText finishLetter fixedLanguageOf fixedTexts ruleHash stopPage`; form `legalFormOf`; guard `mayApproach`; law `LAW lawRowOf openCountries`; letter `checkLetter`; money `emptyShare guardView shareStep`; plan `checkFinderPlan finderPlanHash`; same `KEY_RULES allKeysOf keysOf`; score `orderOf scoreOf`; share `SHARE_RULE shareOf`.

## Rules of this track

- The gate of this step is the list under "Done when", not the full `pnpm verify` (that is TLFKS14's). Nobody can be asked: take the default and add a line `- <step id>: …` at the end of the section `## Final build, track TLFK` of docs/DECISIONS.md.
- `src` is pure: it imports only relative files, `tldts` and `libphonenumber-js`; no clock (`Date.now`, `new Date()` without an argument), no randomness, no network, no `process`; `Intl` only in `src/days.ts`. `test/purity.test.ts` checks it. Plain Node runs the files: imports end in `.ts`, JSON with `with { type: 'json' }`, no `enum`, namespace or parameter property.
- `pnpm check` refuses the words `company`, `companies`, `contact`, `deal` as names and in strings of `src/**/*.ts`. Say `legal_person`, `business`, `approach`. `.json` is not read: every word list and every text for people stands in `src/data/*.json`. A list of phrases may be one text separated by `|`, which keeps the file short.
- Everything a module file exports is public, and `test/surface.test.ts` refuses a name that is not on its list. What modules share stands in `src/internal/`.
- Tests that run in both environments: `test/<name>-run.ts` exports `register…Tests(windowType)`, called by `test/<name>.test.ts` (happy-dom) and `test/<name>.node.test.ts` (node), as `packages/ads-signals/test/fatigue-run.ts` and its two callers do.
- At most about 770 lines of code, data and tests together. No real mailbox, website, model or account.
- Other steps may be built at the same time: a red check in a file you do not own is not yours to repair; name it in the report. Nothing under `packages/server`, no migration, no feature key, no screen.
- After this step `src/types.ts`, `src/index.ts` and `test/gate.mjs` are frozen for all others: a mistake in them is dear.

## Done when

- `cmp autobuild/steps/types.ts.txt packages/finder/src/types.ts` is silent
- `node packages/finder/test/gate.mjs purity surface internal internal.node gate` exits 0: `internal` tests every helper above with its edges in both environments; `gate.test.ts` proves with small test files in a temporary folder inside the package, removed afterwards, that the gate refuses a missing file, a file without a passing test and a skipped test
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `pnpm install --frozen-lockfile` changes nothing

## Out of scope

Any function of the public list; docs/ARCHITECTURE.md beyond the package's lines.
