# TADGS02 · The package and the contract file

## Outcome

`packages/ads-wire-google` (`@erp/ads-wire-google`) exists as an empty pure package with the common contract in it,
known to the layout and dependency checks, and with a test that keeps it pure. Every later step writes into it.

## Read

- autobuild/SPEC.md: Q41.602, Q41.603 (the first paragraph)
- packages/stock/package.json, tsconfig.json, test/imports.test.ts (the pattern); packages/settings-registry/package.json
  (how `@noble/hashes` is named)
- tools/checks/layout.mjs lines 1 to 45; .dependency-cruiser.cjs lines 1 to 95

## Owns

- packages/ads-wire-google/{package.json,tsconfig.json}, src/wire.ts, src/index.ts, test/imports.test.ts, test/wire-copy.test.ts
- one line each: tools/checks/layout.mjs, .dependency-cruiser.cjs (two entries); pnpm-lock.yaml (by `pnpm install`)

## Interfaces

- `package.json`: like `packages/stock`, name `@erp/ads-wire-google`, `"private": true`, `"type": "module"`,
  `"sideEffects": false`, `exports` only `"."` → `./src/index.ts`, script `typecheck`, `dependencies` exactly
  `@noble/hashes` and `libphonenumber-js`, both `catalog:`; `devDependencies` `typescript`, `vitest`, both `catalog:`.
  `tsconfig.json` as in `packages/stock`. No line in `pnpm-workspace.yaml` is needed.
- `src/wire.ts`: `cp autobuild/specs/part-41/wire.ts.txt packages/ads-wire-google/src/wire.ts`, byte for byte. Never
  format or edit it; `biome check` accepts it as it is.
- `src/index.ts`: for now a short head comment (what the package is: builds requests for Google Ads and reads answers,
  opens no connection) and `export type * from './wire.ts';`. The values come in TADGS15a. Write no number for `maxResults`:
  Q41.603's 300 is overtaken by `autobuild/CHAIN_E.md` difference 11 (it is measured). Its one home is the constant
  `MAX_RESULTS` of `src/results.ts`, which TADGS13 measures and TADGS15a puts into `wire`.
- `test/wire-copy.test.ts` (`// @vitest-environment node`): the SHA-256 of the bytes of `src/wire.ts` is
  `c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3`, computed with `@noble/hashes/sha2.js`.
- `test/imports.test.ts` (`// @vitest-environment node`), after the pattern, for every file under `src`:
  - an import is a relative path that stays inside `src` (also `.json`), or exactly `@noble/hashes/sha2.js`,
    `@noble/hashes/utils.js` or `libphonenumber-js`; no `@erp/` package, no Node built-in, no `import()`, no `require`;
  - outside comments and texts there is no `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `Date.now`,
    `new Date()` or `Date()` without a value, `performance.now`, `Math.random`, `getRandomValues`, `randomUUID`,
    `setTimeout`, `setInterval`, `process.`; `new Date(value)` and `Date.parse(value)` are allowed;
  - `package.json` names exactly those two dependencies.
  Each rule has a case that shows it refuses (as the pattern does), written on inline texts.
- `tools/checks/layout.mjs`: `'ads-wire-google'` at the end of `expected.packages`. `.dependency-cruiser.cjs`:
  `'packages/ads-wire-google'` before `'packages/ai-evals'` in `folders`, and `'packages/ads-wire-google': []` with a
  one-line comment in `allowed`. Other tracks add lines to the same lists today: change nothing else there.

## Rules of this track

- No call to an advertising platform, no account, no key. Allowed is reading documentation:
  `developers.google.com`, `support.google.com`, Google's proto files on GitHub and the two public definition documents
  `https://googleads.googleapis.com/$discovery/rest?version=v26` and
  `https://datamanager.googleapis.com/$discovery/rest?version=v1` (curl; keep downloads in `.tmp/tadg/`).
- Every value in code, tests and fixtures is invented: accounts `1234567890` and `9876543210`, addresses
  at `example.com`, phones `+1 …555-01xx`. Never quote a value of an input in an error message.
- `src/wire.ts` is a fixed copy (`autobuild/CHAIN_E.md` difference 9). A mistake in the contract is no
  reason to change it: report `STATUS: BLOCKED` with the member and what is wrong.
- Change only what "Owns" names. Not `packages/ads`, another `packages/ads-*`, `packages/egress`,
  `packages/server`, `autobuild/**` (but your report), `docs/design/**`.
- The words deal, contact, company, companies (any case, as whole words) fail `pnpm check` in `src/**/*.ts`;
  such a vendor word stands in `src/vendor/words.json` and is read from there.
- Existing code first (builder rule 14). For anything generic (hash, phone number, time zone, base64) use the two
  dependencies or the language itself. For a request shape Google's page leaves open, look once at `google-ads-api` (MIT) or
  `@google-ads/datamanager` (Apache-2.0) for names; copy nothing, nothing from n8n, add no dependency. Say in the report
  what you looked at and used.
- A choice you had to make gets one line at the end of `docs/DECISIONS.md` under
  `## Final build, track TADG` (add the heading at the end if it is missing): `- <step id>: …`.

## How to prove it

- First: `pg_ctlcluster 16 main start` (safe to repeat). `node_modules` and the databases are there; if not:
  `pnpm install --frozen-lockfile`, `pnpm db:setup`.
- While you work run only `pnpm test packages/ads-wire-google` and `pnpm exec biome check --write packages/ads-wire-google`.
- Known failure on a fresh or rebuilt test database: `packages/server/test/limits/import-start.test.ts`. Run it alone before
  verify; if it fails, run `pnpm test tools/seed/platform.test.ts` once, then verify. Never touch those files.
- Last, when no file will change any more, run the full verify in the background:
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS02.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS02.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most two full runs. A second one is due when the first failed, or when code changed after it. If the second fails only on a
  test outside this package that passes when run alone, stop: report `STATUS: BLOCKED` with the test's name and both results.

## Done when

- `cmp autobuild/specs/part-41/wire.ts.txt packages/ads-wire-google/src/wire.ts` is silent
- `pnpm test packages/ads-wire-google`, `node tools/checks/layout.mjs`, `pnpm check:imports` pass
- `pnpm install --frozen-lockfile` changes nothing; the diff of `pnpm-lock.yaml` holds only this package's entry
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Constants, operations, `src/vendor`, documents (TADGS16b).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
`imports.test.ts` is what proves for good that this package opens no connection, so spend your time there. Compare `package.json` and the two shared lists with the
brief entry by entry; try six forbidden texts of your own
(an alias of `fetch`, `new Date( )`, a dynamic import) against `imports.test.ts` and close a gap you find.
