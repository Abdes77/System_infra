# TADWS08 · Task row, feature key, input and prompt

Covers Q41.311 (autobuild/SPEC.md).

## Gate note (chain C, differences 5 and 8)

The gate of this step does not run the full `pnpm verify` (1,150 to 1,400 s on a 4-CPU container,
against a limit of 1,000 s that is never raised). It runs the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and asks for proof of one
full `pnpm verify`, run to its end on exactly the files it finds.

- **Before that run:** every other "Done when" item passes, and docs/DECISIONS.md holds at least one line
  `- TADWS08: …` of yours at the end of the track's section (the gate looks for it).
- **The run,** once, last, after `pg_ctlcluster 16 main start`, as one bash script in the background (wait for
  it in calls of at most ten minutes):

  ```bash
  mkdir -p .tmp/tadw-proof
  tree() { rm -f .tmp/proof.index; GIT_INDEX_FILE=.tmp/proof.index git add -A -- . ':!autobuild' ':!docs' && GIT_INDEX_FILE=.tmp/proof.index git write-tree; }
  t=$(tree); pnpm verify > .tmp/tadw-verify.log 2>&1 && test "$(tree)" = "$t" && cp .tmp/verify/vitest.json ".tmp/tadw-proof/$t.json" && echo "proof $t"
  ```

  It keeps the test report under a hash of every file outside `docs/` and `autobuild/`. The gate computes the
  hash again: any later change of code, test or configuration makes the proof invalid, a change of a document
  does not. The report must show no failed test and a passing entry for `packages/server/test/ai/ads-text/prompt.test.ts`.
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

The AI task `ads.text` has its row, its feature key (off for everybody) and the request it will send:
fixed system text, limits from the rules, the brief as marked, untrusted data that cannot close its
marker. Nothing is asked of a model yet. The prompt decides how many texts are right at the first try
(target 95 %), so write it with the checker's rules beside you. No migration, procedure, job or screen; no call to an advertising platform's API, no account, no
real credential, no money. 

## Read

- autobuild/SPEC.md Q41.311, Q41.312 (points 1 to 4), Q41.314 (what the first try is measured by)
- docs/design/part-41.md 14.7 ("AI task `ads.text`"), 10.1 (row TADA, TADW)
- packages/server/src/ai/tasks.ts, test/ai/tasks.test.ts, src/knowledge/model.ts (markers, `cut`),
  src/adapters/model.ts lines 60 to 130 (`AskModelInput`)
- packages/config/src/features.ts (the end of `FEATURES`); packages/server/src/testing.ts lines 84 to 135;
  packages/server/test/billing/support.ts lines 36 to 95; packages/api-contract/test/contract.test.ts lines 125 to 195
- packages/ads-text/src/index.ts, src/rules/style.json, words.en.json; docs/HOWTO.md "Add a feature key", "Add an AI task"

## Owns

- packages/server/src/ai/ads-text/types.ts, input.ts, prompt.ts (new); packages/server/test/ai/ads-text/** (new)
- packages/server/src/ai/tasks.ts (one name, one row); packages/server/test/ai/tasks.test.ts (the test that lists the tasks)
- packages/config/src/features.ts (one entry, `advertising.text`, at the end of the list)
- packages/server/src/testing.ts (`TENANT_FEATURES`) and packages/server/test/billing/support.ts (its filter of
  `FEATURE_KEYS`): one exclusion each, `key !== 'advertising.text'` (there `k`), after the one of `ai.route_eu`, and the
  key's name in the comment above. Without it every test plan would switch the key on, also for later runs of the
  local database
- packages/api-contract/test/contract.test.ts: only the added key in its exact list of `FEATURES` (and in that
  test's title). The spec's table of shared files does not name this file, but the test pins the whole list;
  it is not a frozen contract (`packages/*/test/contract/**`). Say it in your report.
- docs/DECISIONS.md: `- TADWS08:` lines at the end of the section `## Final build, track TADW`

## Do not change

- packages/ads-text/**, packages/server/src/adapters/model.ts, src/knowledge/**, src/inbox/**, packages/server/test/ai-eval/**, tools/**.

## Interfaces

- `AI_TASKS` gains `'ads.text'` with `{ model: 'default', effort: 'high', maxOutputTokens: 8000 }`.
- `types.ts`: `AdsTextInput`, `AdsTextOutput` as in design 14.7, word for word; shared types from `@erp/ads-text`.
- `input.ts`: `ADS_TEXT_INPUT_LIMITS` (strings 2,000 characters; `keywords`, `proven`, `brands`, `otherBrands` 100
  each; `earlier` 10; `variants` 1 to 3); `boundedInput(input): AdsTextInput` (cut, never refused; never inside a
  surrogate pair; the caller's object untouched); `businessNameOf(input): { ok: true; name: string } | { ok: false;
  issues: TextIssue[] }` (Q41.312 point 4): `business.name` when `checkAdText` finds no error on it as `businessName`
  (length and the checks of Q41.309), else the first entry of `facts.brands` without one, else, when
  `business.name` is only too long, its cut at a word, checked again, else not ok with the issues of
  `business.name`; `''` when the platform has no such field. The checker does the judging: no second list here. The checker later judges with the uncut facts, so a brand beyond the
  hundredth is still refused.
- `prompt.ts`: `ADS_TEXT_SYSTEM` (fixed, the same for every tenant, with every sentence Q41.311 asks for);
  `adsTextAnswer` (Zod, `{ texts: AdText[] }`, no length limits); `adsTextUserMessage(input)` (the limits as
  `lengthRules` gives them, then the input as one JSON text between `<brief>` and `</brief>`, `<` and `>` as
  `\u003c` and `\u003e`); `firstRequest(input)`: `{ task, system, messages, tools: {}, output }` for `askModel`.
  All pure. TADWS09a renders them to files, TADWS10b sends them.
- The prompt says how wide characters count, which fields the platform takes and that others stay empty,
  that `businessName` is filled in by the code, and asks for texts comfortably inside the limits. It names no
  example business, and avoids the four words of the check `no-crm-code` (`deal`, `contact`, `company`, `companies`).

## Done when

- `pnpm test packages/server/test/ai packages/api-contract/test/contract.test.ts` passes. The new tests show: a
  `</brief>` in every string field cannot close the marker; each cut at its limit and at a surrogate pair; the
  system text the same for two tenants' inputs; `businessNameOf` for a clean
  name, one too long, one with a phone number, an address, a platform's name or an emoji, with and without a clean brand; the request holds exactly the input and the limits (every
  string of the user message comes from them or from the fixed text), no tenant id, no tool; `advertising.text` off
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- last: the full `pnpm verify` as the gate note says

## Out of scope

- Calling the model (TADWS10b); cases (TADWS09a, TADWS09b).
