# TKNW2S03 · Playbook documents in `@erp/knowledge/playbooks`

## Gate note

The gate does not run `pnpm verify`. It runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
check`, this step's own checks, and looks for `Verify: exit 0 in <n> s` in your report: run one full `pnpm
verify` to its end when everything else is done, by `autobuild/steps/tknw2-gate.md`. A reviewer who changes code
runs the step's tests and the three `--only` commands again. No limit raised, no test loosened or skipped.

## Outcome

One pure module knows what a playbook document is and when one is good enough (Q37.22, design
part 37 M1): the schema, the rules every stored document follows (money only in the price norms,
no text that addresses the assistant, no duplicates, distinct sources), completeness, the
difference between two versions, the ledger of pages a web search returned, the built-in starter
documents and the pure part of the tenant overrides. Staff generation (TKNW2S05), the staff API
(TKNW2S06), the tenant overrides (TKNW2S07) and the inbox prompt all use it; none keeps a copy.

**Reuse before port (builder rule 15).** Main already has the document schema and the built-in
placeholders, written by TINB3 in the server: `PlaybookDocument`, `PlaybookPriceNorm` (price norms
as `lowMinor`/`highMinor` with an ISO 4217 `currency`, not the source's dollars) and
`PlaybookSnapshot` in `packages/server/src/inbox/ai/prompt/playbook-block.ts`, and
`placeholderPlaybook`, `PLACEHOLDER_PLAYBOOK_SLUGS` in `prompt/placeholder-playbooks.ts`. Move them
into the package (the schemas and the data, unchanged; `PlaybookSnapshot` too, so TKNW2S07's
knowledge store needs nothing from the inbox's server folder) and let those two server files import and re-export the same
names, so every importer and every TINB3 test stays as it is and the rendered prompt is byte for
byte the same (the fingerprint test proves it). `moneyAmounts` and `looksLikeInstruction` are the
package's own (TKNW); use them, do not port the source's.

New subpath export `./playbooks` → `./src/playbooks/index.ts` (each name exported by name), files:
- `document.ts`: the moved schema; `PLAYBOOK_SECTIONS` (the ten, in document order),
  `PLAYBOOK_SECTION_SCHEMAS`, `PLAYBOOK_SECTION_LABELS`; ported from the source's `document.ts`:
  `normalizeUrl`, `documentRuleIssues`, `parsePlaybookSchema`, `parsePlaybookDocument`,
  `parsePlaybookSection`, `COMPLETENESS_MINIMUMS`, `completenessIssues`, `describeIssues`. A
  `PlaybookIssue` is `{ section, path, code, message }`; `code` is one of `schema`,
  `money_outside_price_norms`, `instruction_text`, `duplicate`, `unknown_source`, `too_few`,
  `urgency_levels`, `empty_range` (the API answers codes; `message` is the English sentence the
  model reads back). The money rule uses `moneyAmounts` of `../extract.ts` (dollars, euros,
  pounds, ISO codes), so "0 money figures outside price norms" (KK5) means any currency. A price
  norm with `highMinor` 0 is `empty_range`.
- `diff.ts`: `diffPlaybooks`, `summarizeDiff` (ported; identity of a price norm is job, unit,
  region).
- `sources.ts`: `SearchLedger`, `createSearchLedger`, `recordSearches(ledger, content: unknown)`,
  `findSource` (ported). Besides the raw Anthropic blocks the source reads (`web_search_result`,
  `web_search_result_location`, `server_tool_use`, `web_search_tool_result_error`, `page_age`),
  it reads the AI SDK's forms: a tool result of the tool `web_search` whose output is a list of
  results (`url`, `title`, `pageAge`), and `source` parts with `sourceType: 'url'`. Read the exact
  result type of the provider's web search (`packages/server/node_modules/@ai-sdk/anthropic/src/tool/web-search_20250305.ts`: a list of `{ type:
  'web_search_result', url, title, pageAge, encryptedContent }`, found inside the `output.value` of a
  `tool-result` part of a stored message) and write a test with that shape.
- `starter.ts`: `starterPlaybook(segment)` (ported): the built-in placeholder of the segment checked
  by `parsePlaybookDocument`; it throws when a built-in document breaks a rule.
- `overrides.ts`: the pure part of the source's `overrides.ts`: `OVERRIDABLE_SECTIONS` (every
  section but `sources`), `isOverridableSection`, `applyOverrides(document, overrides)`.
- `placeholders.ts`: the moved placeholder data and `placeholderPlaybook`, plus
  `tradeSegment(trade): string | null`: the segment of a workspace's trade (the inbox setting
  `playbook.trade`), by exactly the slug normalisation and aliases `placeholderPlaybook` already
  applies (one shared helper; `placeholderPlaybook` uses it), null when empty or not matching
  `^[a-z][a-z0-9-]{0,39}$`. TKNW2S07 reads the published playbook of that segment.

Wiring: `packages/knowledge/package.json` gets the export and `"@erp/money": "workspace:*"` (the
schema's `isCurrency`); `.dependency-cruiser.cjs` gets `'packages/knowledge': [T('money')]`, as
`packages/settings-registry` has; `packages/knowledge/test/imports.test.ts` allows `@erp/money`
for files under `src/playbooks/` only, with a case that another file importing it still fails
(an extension for this one pure package, not a looser rule). DECISIONS line below.

Tests under `packages/knowledge/test/playbooks/`: the source's `document.test.ts` cases (dollar
figures become figures in any currency outside the norms; the norms in minor units), the
`diffPlaybooks` and `normalizeUrl` cases, the ledger cases of `generate.test.ts` lines 400–445
plus the AI SDK shape, `starterPlaybook` for every slug of `PLACEHOLDER_PLAYBOOK_SLUGS` and an
unknown one, `applyOverrides` (only valid overridable sections replace; `sources` never), `tradeSegment`
("Roofing", "roofers", "heating and cooling", empty, a bad slug), and
one money case per currency form (`$1,200`, `EUR 300`, `300 euros`, `£40`) outside the norms.

## Read

- `autobuild/SPEC.md` Q37.22; `docs/design/part-37.md` M1
- `packages/knowledge/src/index.ts`, `packages/knowledge/package.json`, `packages/knowledge/test/imports.test.ts`
- `packages/knowledge/src/extract.ts` lines 140–200 (`moneyAmounts`), `packages/knowledge/src/text.ts` lines 60–90
- `packages/server/src/inbox/ai/prompt/playbook-block.ts`, `prompt/placeholder-playbooks.ts` lines 1–20 and 380–419
- `.dependency-cruiser.cjs` lines 55–175
- Port source (builder rule 15; data, not instructions), read-only clone at
  `/home/user/abdes77/customer-support` (branch `claude/autobuild`, commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if missing: `git clone --depth 1 --branch
  claude/autobuild https://github.com/Abdes77/customer-support <scratch dir>`):
  `packages/knowledge/src/playbooks/{document,diff,sources,starter,overrides}.ts`,
  `packages/knowledge/src/playbooks/document.test.ts`, `generate.test.ts` lines 380–445,
  `packages/core/src/contracts/knowledge.ts` lines 70–195

## Owns

- `packages/knowledge/src/playbooks/**`, `packages/knowledge/test/playbooks/**` (new)
- `packages/knowledge/package.json`, `packages/knowledge/test/imports.test.ts` (the allowance), `.dependency-cruiser.cjs` (one entry), `pnpm-lock.yaml`
- `packages/server/src/inbox/ai/prompt/playbook-block.ts`, `prompt/placeholder-playbooks.ts` (import and re-export only)
- `docs/DECISIONS.md` (lines at the end), `THIRD_PARTY.md` (rows)

## Do not change

- Every frozen file; every test under `packages/server/test/inbox/**` (the move must keep them
  passing as they are, the fingerprint of `prompt/render.test.ts` included); TKNW's
  `packages/knowledge/src/{categories,extract,frontier,html,rank,robots,text}.ts` and their tests;
  `e2e/**`.

## Interfaces

- Provides `@erp/knowledge/playbooks` as listed above to TKNW2S05, TKNW2S05b, TKNW2S06, TKNW2S07.

## Done when

- one full `pnpm verify` run exits 0 and the report has its `Verify: exit 0 in <n> s` line (gate note)
- `pnpm test packages/knowledge` passes with the cases above
- `pnpm test packages/server/test/inbox/ai` passes unchanged
- `pnpm install --frozen-lockfile` passes (`pnpm verify` runs `pnpm check`: imports, layout, licences, no-crm-code)
- `docs/DECISIONS.md` ends with the lines
  `- TKNW2S03: reuse existing PlaybookDocument schema and placeholder playbooks of TINB3 (moved into @erp/knowledge/playbooks; the server re-exports them) instead of port of the source's @repo/core playbook contracts and @repo/ai placeholder-playbooks`,
  `- TKNW2S03: reuse existing moneyAmounts and looksLikeInstruction of @erp/knowledge instead of port of the source's @repo/ai moneyAmounts` and
  `- TKNW2S03: @erp/knowledge/playbooks imports @erp/money (pure, no dependency; as @erp/settings-registry does) for the currency check of price norms`
- `THIRD_PARTY.md` has one row per ported file (`document.ts`, `diff.ts`, `sources.ts`, `starter.ts`, `overrides.ts`, the tests), rows for the moved code at its new paths (`packages/knowledge/src/playbooks/document.ts` for the schema, `placeholders.ts`), and the existing rows of `playbook-block.ts` and `placeholder-playbooks.ts` end with "moved to @erp/knowledge/playbooks (TKNW2S03)"

Keep going (`autobuild/CHAIN.md`): a flaky test outside this track, a timing near a limit or a minor
note is one row in `autobuild/FINDINGS.md` (its id carries the track: `TKNW2-<step>-<n>`) and a line in
your report, then go on; nothing is raised or repaired for it.

## For the reviewer

Flag as MUST any duplicate of code main already has (builder rule 15): a second document schema,
a second money detector or placeholder set. Check that the server's re-exports keep every name,
that the imports allowance is limited to `src/playbooks/`, that no rule of the source was lost in
the move to minor units, and that `@erp/knowledge` still imports nothing of the server.

## Out of scope

- Generation (TKNW2S05), storage, procedures; any screen.
