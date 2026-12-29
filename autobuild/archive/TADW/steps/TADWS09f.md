# TADWS09f · Load the answers of round 2, measure the first try

Covers Q41.314 (autobuild/SPEC.md): recorded answers, rounds, the reading for KAD9b.

## Gate note (chain C, differences 5 and 8)

The gate of this step does not run the full `pnpm verify` (1,150 to 1,400 s on a 4-CPU container,
against a limit of 1,000 s that is never raised). It runs the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and asks for proof of one
full `pnpm verify`, run to its end on exactly the files it finds.

- **Before that run:** every other "Done when" item passes, and docs/DECISIONS.md holds at least one line
  `- TADWS09f: …` of yours at the end of the track's section (the gate looks for it).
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

Round 1 gave 53 of 60 right at the first try; the prompt was then improved. The 60 answers of round 2 stand in their cases,
unchanged, and their share is known. At 57 of 60 or more the prompt is good enough and the floor is asserted. Below, the prompt is
improved once more and the last recording round is prepared. **No answer is edited, no rule is loosened, no case is swapped**, whatever
the reading is. No migration, procedure, job or screen; no call to an advertising platform's API, no account, no real credential, no money.

## Read

- autobuild/SPEC.md Q41.312 (points 4 and 5), Q41.314, "KPIs of this track"
- autobuild/reports/TADWS09d.md (round 1, what changed in the prompt), TADWS09e1.md, TADWS09e2.md, TADWS09e3.md
- packages/server/test/ai-eval/ads-text/{case,recording,first-try}.ts, packages/server/test/ai-eval/ads-text-cases.test.ts
- only below 57: packages/server/src/ai/ads-text/prompt.ts and its tests

## Owns

- packages/server/test/ai-eval/ads-text/first-try.ts, ads-text/case.ts, packages/server/test/ai-eval/ads-text-cases.test.ts
- packages/server/test/ai-eval/cases/ads.text/*.json: `standIn` of the 60 briefs, only through `recording.ts assemble --round 2`
- only below 57: packages/server/src/ai/ads-text/prompt.ts, its tests, and
  packages/server/test/ai-eval/ads-text/recorded/round-3/manifest.json through `recording.ts render --round 3`
- docs/DECISIONS.md: `- TADWS09f:` lines at the end of the section `## Final build, track TADW`

## Do not change

- packages/server/test/ai-eval/ads-text/recorded/round-1/** and round-2/**: the recordings are the evidence; the gate compares each
  with the commit that brought it. Neither you nor your reviewer edits an answer, also not to repair an obvious slip.
- packages/ads-text/** (rules, examples, code). A fine line that a rule refuses counts as missed; name it in the report.
- the 60 briefs and the scripted cases: none is changed, added, removed or exchanged (the gate compares all but `standIn` with the
  commit of TADWS09e3); every other file under packages/server/test/ai-eval/, tools/**.

## Interfaces

Run `recording.ts assemble --round 2`, then `first-try.ts` (both with `pnpm exec tsx --tsconfig packages/server/tsconfig.json`).
What counts as right stays as `firstTry` has it, and `FIRST_TRY_FLOOR` stays 57.

- **At 57 or more:** make `standIn` required in `case.ts` for every case (the tests that let a `firstTry` case wait for its answer change
  with it); the test asserts at least `FIRST_TRY_FLOOR` of 60. The report says `Plan changes needed: none`, the round, and which cases missed.
- **Below 57:** one more round, and only one. Sort the misses by cause, improve `prompt.ts` in general terms (never for one brief, never with
  a brief's words), take the answers out of the cases again, render round 3 (`standIn` stays optional), and write under
  `Plan changes needed:` exactly this:
  "add TADWS09g1, TADWS09g2, TADWS09g3 (record round 3: the briefs of TADWS09e1 to TADWS09e3 with id and round changed) and
  TADWS09h (this step again for round 3) before TADWS10a, with the settings and checks of TADWS09e1 to TADWS09e3 and TADWS09f, the kind of
  TADWS09h `integrate`; replace TADWS09f by TADWS09h in every later `depends_on`, and let every later gate that compares `round-2` compare
  `round-3` with the commit of TADWS09g3 too. The recorders' briefs say nothing about earlier rounds, misses, rules, the checker or the target.
  TADWS09h asks for no further round: below 57 the best round stays (its prompt and its answers), `FIRST_TRY_FLOOR` is its number, `standIn`
  becomes required, and its report has a line that starts `KAD9b missed: <n> of 60`; its gate accepts that line in place of
  `first-try.ts --gate`. The subagent that edits the plan or the briefs runs on opus at high, never on fable, and does not record."
  Do not write a line that starts with `KAD9b missed:` in this step: later gates read it.

The report says, whatever the reading:

- `Rounds:` each round with its number of 60. Round 1 is 53.
- `Tuned on these briefs:` in these words: "the prompt was tuned against these 60 briefs: it was improved after seeing misses on these same 60 briefs,
  so this reading may flatter the prompt. The live run `TADW-1` is the independent figure." (Keep "tuned against these 60 briefs" on one line; the gate
  looks for it.) The `- TADWS09f:` line with the reading in docs/DECISIONS.md says it too.
- `Limits of the recording:` the recording agents had the builder rules, `CLAUDE.md` and their brief in their context; they could have
  opened other files and only their own reports say they did not (name what those reports list); each answered twenty requests in one
  context, where the live model gets each alone; they are models of the same family, not the deployed setting.

## Done when

- `pnpm test packages/server/test/ai-eval/ads-text-cases.test.ts packages/ads-text packages/server/test/ai` passes
- `pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/ads-text/first-try.ts --gate` exits 0, or the report
  asks for round 3 as above
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the report has `Plan changes needed:`, `Rounds:`, `Tuned on these briefs:` and `Limits of the recording:`
- last: the full `pnpm verify` as the gate note says

**For your reviewer:** repeat the reading with `first-try.ts --round 2`; check that nothing but `standIn` changed in the cases, and below 57
that the prompt has no word made for one brief.

## Out of scope

- Running a case (TADWS10a), `writeAdTexts` (TADWS10b), the KPI tool (TADWS11).
