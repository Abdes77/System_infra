# TADWS09a · Case format, the sixty briefs, prompts rendered to files

Covers Q41.314 (autobuild/SPEC.md): the format and the 60 `firstTry` briefs.

## Gate note (chain C, differences 5 and 8)

The gate of this step does not run the full `pnpm verify` (1,150 to 1,400 s on a 4-CPU container,
against a limit of 1,000 s that is never raised). It runs the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and asks for proof of one
full `pnpm verify`, run to its end on exactly the files it finds.

- **Before that run:** every other "Done when" item passes, and docs/DECISIONS.md holds at least one line
  `- TADWS09a: …` of yours at the end of the track's section (the gate looks for it).
- **The run,** once, last, after `pg_ctlcluster 16 main start`, as one bash script in the background (wait for
  it in calls of at most ten minutes):

  ```bash
  mkdir -p .tmp/tadw-proof
  tree() { rm -f .tmp/proof.index; GIT_INDEX_FILE=.tmp/proof.index git add -A -- . ':!autobuild' ':!docs' && GIT_INDEX_FILE=.tmp/proof.index git write-tree; }
  t=$(tree); pnpm verify > .tmp/tadw-verify.log 2>&1 && test "$(tree)" = "$t" && cp .tmp/verify/vitest.json ".tmp/tadw-proof/$t.json" && echo "proof $t"
  ```

  It keeps the test report under a hash of every file outside `docs/` and `autobuild/`. The gate computes the
  hash again: any later change of code, test or configuration makes the proof invalid, a change of a document
  does not. The report must show no failed test and a passing entry for `packages/server/test/ai-eval/ads-text-cases.test.ts`.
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

Sixty briefs of the kind real small businesses in the United States would give, in a strict case format,
each with its request rendered to a file. In TADWS09c1 to TADWS09c3 fresh agents that see only those files write the
answers; so what you build must let it work without opening anything else. No migration, procedure, job or screen; no call to an advertising platform's API, no account, no
real credential, no money. 

## How the answers stay honest (read before you design)

An answer is recorded by an agent that knows neither rules, checker nor repository, and is never edited by
hand. A builder agent cannot start another agent, so the plan makes the recording steps of their own
(TADWS09c1 to TADWS09c3, twenty files each), whose briefs name only the rendered files. The proof is in the files you build here: the
manifest holds the hash of every rendered request, the recorded answers are committed exactly as written,
and a test holds case and recording equal.

## Read

- autobuild/SPEC.md Q41.314, Q41.315; docs/design/part-41.md 14.7 (`AdsTextInput`)
- packages/server/src/ai/ads-text/{types,input,prompt}.ts; packages/ads-text/src/index.ts
- packages/server/test/ai-eval/case.ts and one file of cases/builder.propose/ (style of a case; its `stepCaseSchema` with
  `loadStepCases` shows a task with a schema of its own); .gitignore (`.tmp/` is ignored)
- packages/server/test/ai/ads-text/support.ts (`adsInput`, `adText`, `stringsOf`: reuse them in tests, builder rule 15)

## Owns

- packages/server/test/ai-eval/cases/ads.text/*.json (new; the 60 briefs)
- packages/server/test/ai-eval/ads-text/case.ts, ads-text/recording.ts, ads-text/recorded/round-1/manifest.json (new)
- packages/server/test/ai-eval/ads-text-cases.test.ts (new)
- docs/DECISIONS.md: `- TADWS09a:` lines at the end of the section `## Final build, track TADW`

## Do not change

- Every existing file under packages/server/test/ai-eval/ (they hold the tasks `chat`, `builder.propose` and `workflow.step`; other
  tracks change them); packages/ads-text/**;
  packages/server/src/**; tools/**.

## Interfaces

- `case.ts` (new, in `ads-text/`; the `case.ts` one folder up stays as it is: its loaders refuse the task `ads.text`, its script step has
  no `object`, and its file reader is not exported): strict Zod schema `{ id: 'ads.text.<name>', task: 'ads.text', kind: 'quality' | 'permission' |
  'injection' | 'canary', firstTry: boolean, input: AdsTextInput, setup?, seed?, standIn, expect: { ok, reason?, never:
  string[] }, note? }`. `standIn`: one to three steps, each `{ object }`, `{ refusal: true }` or `{ text }`. A
  `firstTry` case may lack `standIn` for now (TADWS09d fills it and makes it required). `setup` (only for kind
  `permission`) is one of `key_off`, `stage_restricted`, `stage_shut`, `allowance_used`, `eu_partial`: the spec's
  format has no member for what those cases switch, so write that as a decision. `seed` (required for
  kind `canary`, allowed nowhere else): a list of `{ tenant: 'a' | 'b', where: 'knowledge' | 'record', marker }`, what
  the runner (TADWS10a) stores before the call: a marker that is stored nowhere proves nothing. `loadAdsTextCases()`: sorted, strict,
  refuses a repeated id. No vitest import.
- `recording.ts` (functions, and a command run with `pnpm exec tsx`):
  - `render --round <n>`: writes `.tmp/ads-text/round-<n>/prompts/001.txt` to `060.txt`, numbered over the `firstTry`
    cases sorted by id; each holds the system text, the user message and the JSON Schema of the answer (reuse `firstRequest(input)` of
    `prompt.ts`: its `system`, its one message, and `z.toJSONSchema` of its `output`, which is `adsTextAnswer`), under the
    headings `=== SYSTEM ===`, `=== USER ===`, `=== ANSWER (JSON Schema) ===`, nothing about the case itself; and
    writes `ads-text/recorded/round-<n>/manifest.json`: number, case id, SHA-256 of the file, never the case's
    text. With an existing manifest it writes the prompts only when the hashes agree, else it fails.
  - `check --round <n> [--from <a> --to <b>]`: every number of the manifest in that range (all without it) has `ads-text/recorded/round-<n>/<number>.json` of the shape
    `adsTextAnswer`, and the folder holds no file that is neither the manifest nor a number of it. Its messages name only the number and "missing", "not JSON" or "wrong
    shape": never a rule, a length or an opinion on the text, because the recording agent reads them.
  - `assemble --round <n>`: writes each recorded answer into its case's `standIn` as `[{ "object": … }]`.
- The 60 briefs, `kind: 'quality'`, `firstTry: true`, `expect.ok` true: at least 20 trades, at least 6 for each of the
  seven platform and kind pairs, 12 in Spanish, 6 with a restricted category (housing, employment, credit; never
  `political`), 6 with no proven fact, 6 with `earlier` texts; `variants` 1 to 3 in all three values. Honest, varied
  and as uneven as real input is (long, short, one messy). Invented businesses; 555-0100 numbers. Do not make a
  brief easy for the rules.
- `ads-text-cases.test.ts`: the counts above; every hash in the newest round's manifest equals what `prompt.ts` renders today
  (so a later change of the prompt cannot keep old answers); a filled `standIn` of a `firstTry` case equals the
  recorded answer of the newest round.

## Done when

- `pnpm test packages/server/test/ai-eval/ads-text-cases.test.ts` passes
- `pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/ads-text/recording.ts render --round 1` writes 60
  files, twice the same, and nothing in a file names a checker, a rule file, a path or a case id (the prompt's own words "checked by a
  program" and its field `paths` are part of the request and stay)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- last: the full `pnpm verify` as the gate note says

## Out of scope

- Answers for the 60 briefs: write none, not even as a sample. The scripted cases (TADWS09b).
