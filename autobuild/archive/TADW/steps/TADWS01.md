# TADWS01 · Package `@erp/ads-text`: types, entry, rule format

Covers Q41.301, Q41.302 (autobuild/SPEC.md).

## Gate note (chain C, differences 5 and 8)

The gate of this step does not run the full `pnpm verify` (1,150 to 1,400 s on a 4-CPU container,
against a limit of 1,000 s that is never raised). It runs the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and asks for proof of one
full `pnpm verify`, run to its end on exactly the files it finds.

- **Before that run:** every other "Done when" item passes, and docs/DECISIONS.md holds at least one line
  `- TADWS01: …` of yours at the end of the track's section (the gate looks for it).
- **The run,** once, last, after `pg_ctlcluster 16 main start`, as one bash script in the background (wait for
  it in calls of at most ten minutes):

  ```bash
  mkdir -p .tmp/tadw-proof
  tree() { rm -f .tmp/proof.index; GIT_INDEX_FILE=.tmp/proof.index git add -A -- . ':!autobuild' ':!docs' && GIT_INDEX_FILE=.tmp/proof.index git write-tree; }
  t=$(tree); pnpm verify > .tmp/tadw-verify.log 2>&1 && test "$(tree)" = "$t" && cp .tmp/verify/vitest.json ".tmp/tadw-proof/$t.json" && echo "proof $t"
  ```

  It keeps the test report under a hash of every file outside `docs/` and `autobuild/`. The gate computes the
  hash again: any later change of code, test or configuration makes the proof invalid, a change of a document
  does not. The report must show no failed test and a passing entry for `packages/ads-text/test/imports.test.ts`.
- Write the line `Verify: exit 0 in <s> s` in your report, with the counts of files and tests.
- A failing test is never `exit 0`. If a test this step cannot touch fails, run its file alone; if it
  passes alone, run the whole script again and name the test in the report. No test, limit,
  timeout or check is weakened, skipped or raised.
- **For the reviewer** (this replaces reviewer rule 4 as far as the full `pnpm verify` goes): if you change
  nothing but your report, do not run it. If you change only docs/DECISIONS.md or docs/research/**, run
  `node tools/verify.mjs --only check`. If you change anything else, run the step's "Done when" commands and then
  the script above once, at the very end.

Stop every process you started. Lint also checks the format of JSON files:
`pnpm exec biome check --write <your folders>`.

## Outcome

The package `packages/ads-text` exists with the frozen types of the design, its import rule and the
test that judges every rule file, and the server may depend on it. Later steps only add rule files
and functions. No migration, procedure, job or screen; no call to an advertising platform's API, no account, no
real credential, no money. 

## Read

- autobuild/SPEC.md: "Where the track starts", Q41.301, Q41.302, "Decisions taken by default"
- docs/design/part-41.md 14.7 (the types; normative, word for word)
- packages/knowledge/package.json, tsconfig.json, test/imports.test.ts; packages/country-packs/test/imports.test.ts
  (how it admits JSON with `with { type: 'json' }`)
- tools/checks/layout.mjs, tools/checks/pins.mjs (`allowedMajor`), .dependency-cruiser.cjs (`folders`, `allowed`, the list of `packages/server`),
  packages/server/package.json, the catalog of pnpm-workspace.yaml

## Owns

- packages/ads-text/** (new)
- one added entry each in: tools/checks/layout.mjs (`'ads-text'`), tools/checks/pins.mjs (`allowedMajor`:
  `'get-east-asian-width': '1'` with its one-line comment; a catalog entry that is not there fails `pins`), .dependency-cruiser.cjs (`folders`;
  `'packages/ads-text': []`; `T('ads-text')` in the server's list), pnpm-workspace.yaml (one catalog line,
  `get-east-asian-width`, exact version, 1.7.0 on 21 December 2026), packages/server/package.json
  (`"@erp/ads-text": "workspace:*"`); pnpm-lock.yaml through `pnpm install`
- docs/DECISIONS.md: the heading `## Final build, track TADW` at the end of the file, `- TADWS01:` lines under it

## Do not change

- Anything else. Other tracks edit those shared files at the same time: add your line, move nothing.
- No `packages/ads`, `packages/ads-signals`, `packages/ads-wire-*`, `packages/server/src/advertising/`.

## Existing code first (builder rule 14)

What the track needs and what it uses (chain E, difference 5). Confirm each row in the code, correct it
if it is wrong, and copy the table into your report under `Reuse:`; later steps follow it.

| Need | Existing code or package |
| --- | --- |
| One model call with a structured answer, routes, refusals, timeouts | `askModel` of packages/server/src/adapters/model.ts (AI SDK `ai`); no own harness |
| Task row, route, usage figures, allowance, usage write | `ai/tasks.ts`, `ai/route.ts` (`routeOf`), `ai/usage.ts` (`countModelUsage`), `ai-limit.ts` (`countDaily`), `usage.ts` (`UsageCounters`, `writeUsage`) |
| The tenant's features, stage and limits | `runtimeReader` of `middleware/tenant-state.ts` |
| Pattern of a bounded call with test hooks | `knowledge/model.ts`, `knowledge/extract.ts`, `inbox/ai/model.ts` |
| Wide characters | `get-east-asian-width` (MIT), the only runtime dependency |
| Emoji, joined characters, scripts, normalising | built into JavaScript: `Intl.Segmenter`, `\p{…}` patterns, `String.normalize` |
| Shape checks | `zod` (catalog); a development dependency in this package |
| Pure package and its import test | `packages/knowledge`, `packages/country-packs` |
| Evaluation reports and arguments | `buildRow`, `reportName`, `cellOverrides` of test/ai-eval/cli.ts, `args.ts` |
| KPI run and record | tools/kpi/suite.mjs, lib.mjs, `logRow` and `stepTag` of k3.mjs; shape of ai.mjs |
| Generated cases | an own seeded generator in the test; `fast-check` is not on `main` and its catalog line is TADK's |

Nothing to port: the owner's customer-support repository has no advertising code (design 13.1).

## Interfaces

- `src/types.ts`: `AdsPlatform`, `TextKind`, `TextField`, `Category`, `AdText`, `RuleSource`, `TextRule`,
  `TextIssueCode`, `TextIssue`, `TextFacts`, exactly as in design 14.7. Frozen from here on.
- `src/index.ts`: `export type { … }` by name. The functions `checkAdText`, `textLength`, `lengthRules` and
  the list `CHECKED_LANGUAGES` are added by TADWS02 and TADWS03; no stub now.
- `package.json`: `"sideEffects": false`, only `"."` exported; dependency `get-east-asian-width`;
  development `typescript`, `vitest`, `zod`; all `catalog:`.
- `test/rule-schema.ts` (exports the strict Zod schema of `TextRule` and `ruleFileProblems(files:
  Record<string, unknown>): string[]`) and `test/rules.test.ts`: runs it over every `src/rules/*.json`
  (none yet) and over samples in memory that break each rule of Q41.302: a repeated `id` across files, a
  bad `id`, a `page` that is not https, a bad `read`, empty `words`, a word listed twice for one code,
  language and platform (`'all'` overlaps each), a pattern in a word, an unknown member.
- `test/imports.test.ts`: `src` imports only relative paths inside `src`, `get-east-asian-width`, and
  JSON inside `src` with `with { type: 'json' }`; no `@erp/`, no `node:`, no `zod`.
- Tests run in the vitest project `browser` (it takes every package not named in vitest.config.ts; do
  not edit that file); a test that reads files starts with `// @vitest-environment node`.
- docs/DECISIONS.md: requirement ids Q41.301 to Q41.316 (the design gives no range); steps of this
  track beyond the outline; `get-east-asian-width` is not in design 13.2.

## Done when

- `pnpm test packages/ads-text` passes; `pnpm install --frozen-lockfile` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the report has `Reuse:` with the confirmed table
- last: the full `pnpm verify` as the gate note says

## Out of scope

- Any rule file (TADWS02 on), counting and checking (TADWS03), the server (TADWS08).
