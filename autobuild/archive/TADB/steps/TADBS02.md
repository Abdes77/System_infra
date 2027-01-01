# TADBS02 · Package, contract file and shared lists

## Outcome

The empty but complete package `@erp/ads-wire-microsoft` exists: the contract file, the constants, the
four dependencies, tests that prove it stays pure, and its lines in the shared lists. Every later
step only adds files to it.

## Read

- autobuild/SPEC.md: "Where the track starts", Q41.802, Q41.803
- packages/stock: package.json, tsconfig.json, src/index.ts, test/imports.test.ts (the pattern)
- tools/checks/layout.mjs; .dependency-cruiser.cjs (`folders`, `allowed`); pnpm-workspace.yaml;
  tools/checks/pins.mjs (`allowedMajor`); `tokens` in tools/checks/lib.mjs
- packages/egress/tsconfig.json and packages/knowledge/tsconfig.json (`types`, tests included)
- autobuild/CHAIN_E.md differences 9 and 10
- package.json of a package that uses `@noble/hashes`, `fflate` or `libphonenumber-js`
  (`grep -l "noble/hashes" packages/*/package.json`), and how it imports them

## Owns

- packages/ads-wire-microsoft/** (new)
- one added line or entry each: `tools/checks/layout.mjs`, `tools/checks/pins.mjs`,
  `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`; `pnpm-lock.yaml` through `pnpm install`

## Do not change

- autobuild/specs/**, autobuild/checks/**, docs/design/**, the root configuration files,
  tools/verify.mjs, tools/accept/**; no other package.

## Interfaces

- `package.json`: `@erp/ads-wire-microsoft`, like `packages/stock` (private, `type` module, `exports`
  only `"."`, `"sideEffects": false`, script `typecheck`), with `dependencies` `@noble/hashes`,
  `csv-parse`, `fflate`, `libphonenumber-js`, all `"catalog:"`, and `@types/node` beside
  the development packages. `tsconfig.json`: `"include": ["src", "test"]` and `"types": ["node"]`, so that
  the tests are typechecked too (`packages/stock` leaves them out).
- `src/wire.ts`: `cp autobuild/specs/part-41/wire.ts.txt` to it, and nothing else. This replaces the
  design's "word for word" (its code blocks fail the formatter). Do not run a formatter on it: it is
  already formatted. SHA-256
  `c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3`.
- `src/constants.ts`: `PLATFORM` 'microsoft', `API_VERSION` 'v13', `API_VERSION_SUNSET` null, `HOSTS`
  (the four of Q41.803, in that order), `MEDIA_BY` 'bytes'. No `MAX_RESULTS`: TADBS11 measures it.
- `src/note.ts`: `export interface WireNote { page: string; read: string; confirmed: boolean; note: string }`.
  Seven later steps import it.
- `src/index.ts`: `export * from './wire.ts'`. It does **not** export `wire` or `WIRE_NOTES` yet: an
  incomplete one would be a stub. TADBS12 adds both when all operations exist. Say so in one comment.
- `test/wire.test.ts` (`// @vitest-environment node`): `src/wire.ts` equals
  `autobuild/specs/part-41/wire.ts.txt` byte for byte, and its SHA-256 is the one above.
- `test/imports.test.ts` (`// @vitest-environment node`): the pattern of packages/stock, with an
  allowed list: relative paths inside `src`, `@noble/hashes/…`, `libphonenumber-js` (with subpaths),
  `fflate`, `csv-parse/browser/esm/sync`. It also refuses, in every file under `src`, a dynamic
  `import()`, `Date.now`, `Date()` and `new Date()` without a value, `Math.random`, `getRandomValues`,
  `randomUUID`, `fetch` (also as a member's name in brackets), `XMLHttpRequest`, `Buffer`, `process` and
  `globalThis`, as whole identifiers. Read the source with `tokens` of `tools/checks/lib.mjs`; do not write
  a tokenizer. Each rule has a case that shows it refuses, and there are cases that it **accepts**:
  `ArrayBuffer`, `Uint8Array<ArrayBuffer>`, `new Date(ctx.now)`, `import type`, `with { type: 'json' }`, a
  relative JSON import, and the refused words in comments and in ordinary strings. The file is
  frozen after this step, so a gap in it, or a wrong refusal, stays.
- `test/browser.test.ts` (no environment comment, so it runs in the browser project): with
  `globalThis.Buffer` stubbed away before the import (and put back in `afterAll`), parses text with a quoted
  thousands separator with `csv-parse/browser/esm/sync`, hashes with `@noble/hashes`, unpacks a few bytes with
  `fflate`. (`csv-parse/sync` uses the global `Buffer`: do not take it.)
- Shared lists, exactly: `'ads-wire-microsoft',` in `expected.packages` of layout.mjs;
  `'packages/ads-wire-microsoft',` in `folders` and `'packages/ads-wire-microsoft': [],` in `allowed`
  of `.dependency-cruiser.cjs`; `"csv-parse": 7.x.y` (the newest exact 7) in the catalog of
  `pnpm-workspace.yaml`; `'csv-parse': '7',` in `allowedMajor` of `tools/checks/pins.mjs`, right after
  `'libphonenumber-js'`. No comment and no other line: other tracks add theirs beside them.

## Rules

- **No call to an advertising platform**, no account, no app, no real credential, no sandbox token.
  Microsoft's documentation may be read, one page at a time and only its REST part:
  `curl -s "https://learn.microsoft.com/en-us/advertising/<path>?view=bingads-13&accept=text/markdown" -o <scratch>/<name>.md`,
  then `sed -n '/zone pivot="rest"/,/zone-end/p'` or `grep -n`. The scratch folder is `.tmp/ms/`. Test values are invented: ids like `9000000101`, addresses under
  `example.com`, telephone numbers from the 555-0100 to 555-0199 range.
- **Existing code first** (builder rule 14): an installed package, then npm, then GitHub; licences
  MIT, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL only; a copied file gets its row in
  `THIRD_PARTY.md`; nothing from n8n or a project of `docs/SPEC.md` section 4; no vendor SDK. The
  report says under `Rule 14:` what was used.
- **No screen, no migration, no procedure, no feature key, no Fable, no commit.** Files outside
  "Owns" are other tracks' ground.
- A choice you had to make gets one line: `printf '%s\n' '- TADBS02: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** you did not see this work being made. Run the package's tests, the three
`verify.mjs --only` phases and the checks below; the full `pnpm verify` belongs to the builder and
to TADBS14 (after a repair in `src` say so in your report). Leave the report line `Verify: exit 0` as it is. Try to get each refused construct past `imports.test.ts`, and each
accepted one refused; the rest is proved by commands, do not read it again.

## Done when

- `pnpm test packages/ads-wire-microsoft` passes; `node autobuild/checks/tadb-checks.mjs tests wire.test.ts:2
  imports.test.ts:20 browser.test.ts:3`, `wire` and `scope` pass
- `pnpm install --frozen-lockfile` and `pnpm check:licences` exit 0 (`csv-parse` is MIT)
- the report has `Rule 14:`
- the report has the line `Verify: exit 0` ("Full verify" below)

The orchestrator then runs the commands of this list again, with `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and `node autobuild/checks/tadb-checks.mjs scope`.

## Full verify

Once, after everything above passes (`CLAUDE.md`): `pg_ctlcluster 16 main start`, then in the background
`(pnpm verify > .tmp/v.log 2>&1; echo "exit $?" >> .tmp/v.log) & echo $!`. Wait only with `timeout 590 tail
--pid=<pid> -f /dev/null`, repeated until it ends (about 20 minutes; set no limit of your own), then
`tail -n 5 .tmp/v.log`; search the log with `grep`, never print it whole. Only a run that exited 0 gives the
report line `Verify: exit 0`, on its own, and `Verify time: <n> s`; name every earlier red run too.
If only tests outside this package fail, repair nothing: run those files alone, then verify again.
Known: `packages/server/test/limits/import-start.test.ts` can fail 9 of 9 with 404 NOT_FOUND on a fresh
test database (a fault of `main`, pull request 103); run verify again on the same database. After
three red runs of that kind report `STATUS: BLOCKED` with the names.

## Out of scope

- Any request, error or fixture; documents (TADBS15).
