# TADWS09d · Load the recorded answers, measure the first try

Covers Q41.314 (autobuild/SPEC.md): recorded answers, rounds, the first reading for KAD9b.

## Gate note (chain C, differences 5 and 8)

The gate of this step does not run the full `pnpm verify` (1,150 to 1,400 s on a 4-CPU container,
against a limit of 1,000 s that is never raised). It runs the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and asks for proof of one
full `pnpm verify`, run to its end on exactly the files it finds.

- **Before that run:** every other "Done when" item passes, and docs/DECISIONS.md holds at least one line
  `- TADWS09d: …` of yours at the end of the track's section (the gate looks for it).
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

The 60 recorded answers stand in their cases, unchanged, and the share that passes every rule at the first
try is known. If it is at least 95 % (57 of 60) the prompt is good enough. If not, the prompt is improved and
the next recording round is prepared; no answer is ever touched. No migration, procedure, job or screen; no call to an advertising platform's API, no account, no
real credential, no money. 

## Read

- autobuild/SPEC.md Q41.311, Q41.312 (points 4 and 5), Q41.314, "KPIs of this track"
- autobuild/reports/TADWS09c1.md, TADWS09c2.md, TADWS09c3.md (`Files opened:`, `Shape repairs:`)
- packages/server/test/ai-eval/ads-text/case.ts, ads-text/recording.ts, packages/server/test/ai-eval/ads-text-cases.test.ts
- packages/server/src/ai/ads-text/{input,prompt}.ts; packages/ads-text/src/index.ts; packages/ads-text/src/rules/ (file names) and
  autobuild/reports/TADWS08.md, "What the next steps need to know"

## Owns

- packages/server/test/ai-eval/ads-text/first-try.ts (new), ads-text/case.ts, packages/server/test/ai-eval/ads-text-cases.test.ts
- packages/server/test/ai-eval/cases/ads.text/*.json: `standIn` of the 60 briefs, only through `recording.ts assemble`
- only when a new round is needed: packages/server/src/ai/ads-text/prompt.ts, its tests, and
  packages/server/test/ai-eval/ads-text/recorded/round-<n+1>/manifest.json through `recording.ts render`
- only for a rule that is wrong in itself: packages/ads-text/src/rules/*.json, with an example added to the
  example set, both figures still at target, and the reason under `Rules changed:` in the report
- docs/DECISIONS.md: `- TADWS09d:` lines at the end of the section `## Final build, track TADW`

## Do not change

- packages/server/test/ai-eval/ads-text/recorded/round-1/** : the recording is the evidence; the gate compares it with the commit that
  brought it. Neither you nor your reviewer edits an answer, also not to repair an obvious slip.
- the input of the 60 briefs, the scripted cases, every other file under packages/server/test/ai-eval/, packages/ads-text/src/types.ts, tools/**.

## Interfaces

- `first-try.ts`: `firstTry(case, answer): { passed: boolean; issues: TextIssue[] }`: the business name set by
  `businessNameOf` (it and `checkAdText` get the case's own input, not `boundedInput`), every text through `checkAdText` with the case's own facts, the number of texts right, no text
  equal to an `earlier` one or to another variant. As a command it prints
  `first try: <n> of 60 (<p> %), round <r>` and the issues per case; with `--gate` it exits 1 below 57 or when a
  case has no answer. It exports `FIRST_TRY_FLOOR`: 57, or the best round's number when the target was missed after round 3;
  every later step holds its rate against this constant.
- At 57 or more: make `standIn` required in `case.ts` for every case; the test asserts at least `FIRST_TRY_FLOOR` of 60. The
  report says `Plan changes needed: none`, the round number, and which cases missed.
- Below 57: sort the misses by cause. A rule that refuses a fine line is a wrong rule (see "Owns"); measure again. If
  it is still below 57, improve `prompt.ts` in general terms (never for one brief, never with a brief's words), take the
  answers out of the cases again, render the next round, and write under `Plan changes needed:` exactly this:
  "add TADWS09e1, TADWS09e2, TADWS09e3 (record round 2: the briefs of TADWS09c1 to TADWS09c3 with id and round changed) and
  TADWS09f (this step again for round 2) before TADWS10a, with the settings and checks of TADWS09c1 to TADWS09c3 and
  TADWS09d, the kind of TADWS09f `integrate`; replace TADWS09d by TADWS09f in every later `depends_on`. The subagent that
  edits the plan or the briefs runs on opus at high, never on fable, and does not record." Round 3 is TADWS09g1 to TADWS09g3
  and TADWS09h. After three
  rounds below 57 no further round is asked for: the best round stays, `FIRST_TRY_FLOOR` is its number, and the report says
  `KAD9b missed: <n> of 60` at the start of a line; the reading is recorded as missed, not hidden.
- The report also says under `Limits of the recording:` what remains: the recording agents had the builder rules,
  `CLAUDE.md` and their brief in their context; they could have opened other files and only their own reports say they did
  not; each of the three answered twenty in one context, where the live model gets each request alone; they are models of the same
  family, not the deployed setting. TADWS13 and TADWS14 carry these lines on.

## Done when

- `pnpm test packages/server/test/ai-eval/ads-text-cases.test.ts packages/ads-text packages/server/test/ai` passes
- `pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/ads-text/first-try.ts --gate` exits 0, or the report
  asks for the next round, or it says `KAD9b missed:` after round 3
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the report has `Plan changes needed:`, `Rounds:` and `Limits of the recording:`
- last: the full `pnpm verify` as the gate note says

## Out of scope

- Running a case (TADWS10a), `writeAdTexts` (TADWS10b), the KPI tool (TADWS11).
