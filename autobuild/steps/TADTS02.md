# TADTS02 · The package, the contract copy and the constants

## Outcome

`packages/ads-wire-tiktok` (`@erp/ads-wire-tiktok`) exists, holds the contract word for word, and exports `wire`, an
`AdsWire` whose constants and member list are final. Every operation is still a named stand-in that
refuses to build; the steps TADTS04 to TADTS13 replace them one by one, and a test counts what is left.

## Read

- autobuild/SPEC.md: "Where the track starts", Q41.901, Q41.902
- autobuild/CHAIN_E.md differences 9 to 11; autobuild/specs/part-41/wire.ts.txt
- packages/ledger/{package.json,tsconfig.json,test/imports.test.ts} (the shape to follow) and
  packages/country-packs/{package.json,src/vocabulary.ts,test/json-form.test.ts,test/json-form.node.test.ts}
  (dependencies, JSON import, one check under happy-dom and node)
- tools/checks/layout.mjs, tools/checks/pins.mjs lines 1 to 145, .dependency-cruiser.cjs lines 1 to 95,
  pnpm-workspace.yaml

## Owns

- packages/ads-wire-tiktok/** (new)
- one added line each: `'ads-wire-tiktok'` in `expected.packages` of tools/checks/layout.mjs;
  `'packages/ads-wire-tiktok'` in `folders` and `'packages/ads-wire-tiktok': []` in `allowed` of
  .dependency-cruiser.cjs; `"csv-parse": 7.0.3` in the catalog of pnpm-workspace.yaml (after
  `create-better-t-stack`); `'csv-parse': '7',` in `allowedMajor` of tools/checks/pins.mjs, last among the
  companions, below a comment line (what for, track, MIT). autobuild/CHAIN_E.md difference 10 asks for both
  in the same step: without the second, `pnpm check` fails with "not in the SPEC section 4 list"
- track TADB writes the same two lines: exactly these, so that the later merge keeps one
- pnpm-lock.yaml (what `pnpm install` writes); docs/DECISIONS.md (one line for pins.mjs)

## Do not change

- `packages/ads-wire-tiktok/src/wire.ts` once copied; any other package, app or tool; autobuild/ beyond your report
- anything else outside the package; no other `packages/ads*`; no rule of a check, only the four list entries

## Rules of this track

- No call to TikTok's API, no account, no real credential, nothing that spends money. Ids, names and
  addresses in fixtures are made up; the only credential text is `{{secret:oauthAccessToken}}`.
- What wins: `src/wire.ts` (the contract), then TikTok's page for a vendor fact, then this brief, then
  autobuild/SPEC.md. A page that says otherwise than the spec: follow the page, write a
  `docs/DECISIONS.md` line. A mistake in the contract itself: `STATUS: BLOCKED`, naming the member.
- Node runs these files without a build step: imports end in `.ts`, JSON with `with { type: 'json' }`,
  no `enum`, namespace or parameter property. No `node:` module and no `@erp/` package in `src`.
- `no-crm-code` refuses the words `company`, `contact`, `deal`, `companies` in `src` code, as names and in
  strings (`contact_info` passes). TikTok's key `company` stands in `src/vendor/words.json` only.
- What could not be confirmed: `confirmed: false` with the reason in the fixture and in `WIRE_NOTES`, a
  line under `Not confirmed:` in the report. This step writes nothing to docs/HUMAN_TODO.md.
- Decisions: lines `- <step id>: …` at the end of the section `## Final build, track TADT` of
  docs/DECISIONS.md. No other line of a document changes.

## Interfaces

- **package.json**: as packages/ledger, with `dependencies` `@noble/hashes`, `csv-parse`, `fflate`,
  `libphonenumber-js`, all `catalog:`; the only export is `.` → `./src/index.ts`; `"sideEffects": false`.
- **src/wire.ts**: `cp autobuild/specs/part-41/wire.ts.txt packages/ads-wire-tiktok/src/wire.ts`, never retyped. SHA-256
  `c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3`. Biome accepts it as it is.
- **src/index.ts** exports every type of `wire.ts`, `wire: AdsWire` and `WIRE_NOTES`, nothing else.
- **src/notes.ts**: `WireNote { page: string; read: string; confirmed: boolean; note: string }` and
  `WIRE_NOTES: Readonly<Record<string, WireNote>>`, empty now; keys are the operation names,
  `manager.<name>` and `leadHook`.
- **src/not-built.ts**: `notBuilt(name)`, a `WireOperation<never, never>`-shaped stand-in: `build` throws
  `TypeError('ads-wire-tiktok: not_built: <name>')`, `parse` answers an error of class `unknown`. TADTS14
  deletes this file when nothing uses it any more. For `leadHook` a stand-in object: `verify` false, `read` null.
  `accountOf` throws until TADTS03b.
- **The constants and members** of Q41.902: `platform` tiktok, `apiVersion` v1.3, `apiVersionSunset` null,
  `hosts` ['business-api.tiktok.com'], `mediaBy` url. `maxResults` is 1000 **for now**: TADTS12
  measures how many full entries fit the gate's body and replaces it (autobuild/CHAIN_E.md difference 11);
  no test pins the 1000. Present: the 23 operations, the 4
  manager operations and `leadHook` that Q41.902 lists. The 14 it calls absent do not exist as keys at
  all (`'submitReport' in wire.operations` is false).
- **src/vendor/words.json**: starts as `{ "keys": { "companyName": "company" } }`; later steps add their tables.
- **test/open.ts**: `export const OPEN: string[]`, the names not built yet (now all 28: 23 operations,
  `manager.*` 4, `leadHook`).
- **csv-parse**: `lib/sync.js` has no `node:` import but uses the global `Buffer`. Import
  `csv-parse/browser/esm/sync` if `csv-parse/sync` does not work without that global: decide it by a small
  test of one CSV line and record which entry is used in `src/csv.ts` (`readCsv(text): string[][]`, with a
  quoted comma, a quoted line break and a byte order mark tested).
- Tests: `imports.test.ts` (only relative paths inside `src` and the four packages with their subpaths; no
  `@erp/`, no `node:`), `wire-copy.test.ts` (byte for byte with autobuild/specs/part-41/wire.ts.txt **and**
  the hash above; not with the design's text, which the formatter changed), `members.test.ts` (constants,
  present, absent, exports of index, `OPEN` equals the stand-ins really in `wire`), `csv.test.ts` and
  `csv.node.test.ts`. Files that read the disk start with `// @vitest-environment node`. The package runs in
  vitest's `browser` project (happy-dom) by itself: vitest.config.ts is not changed.

## Commands

First `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`,
`pnpm test packages/ads-wire-tiktok`. Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
(the gate runs these again). Last, when every other file is final, one full verify to its end, in the
background, with nothing edited meanwhile (measured here on 21 December 2026: 1,437 s):

```sh
mkdir -p .tmp/tadt; cat > .tmp/tadt/verify.sh <<'SH'
L=.tmp/tadt/verify-$1; rm -f $L.json; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?; cp .tmp/verify/vitest.json $L.json
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tadt/verify.sh TADTS02 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS02.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS02.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS02.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package: run the full verify once more;
if it fails again, run that file alone and write `STATUS: BLOCKED` with both outputs. Never raise a limit, skip, loosen
or repair another track's test.

## Done when

- `src/wire.ts` has the hash above; `imports`, `wire-copy`, `members` and `csv` tests pass
- `pnpm check:licences`, `node tools/checks/layout.mjs`, `node tools/checks/pins.mjs` and `pnpm check:imports` exit 0
- `git diff --stat` shows only the files under "Owns"; pnpm-lock.yaml gains `csv-parse` and the new importer only
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Compare `src/wire.ts` with the contract file. Check that the member lists equal Q41.902 name by name, and that no check rule was changed, only list entries added.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).

## Out of scope

- Requests, errors, cursors, amounts (TADTS03), `accountOf` (TADTS03b). Lines in docs/ARCHITECTURE.md (TADTS15).
