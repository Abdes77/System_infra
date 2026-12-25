# TADWS13 · Acceptance run of track TADW

Covers Q41.301 to Q41.315 (autobuild/SPEC.md): every measurement once more.

## Gate note (chain C, differences 5 and 8)

The gate of this step does not run the full `pnpm verify` (1,150 to 1,400 s on a 4-CPU container,
against a limit of 1,000 s that is never raised). It runs the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and asks for proof of one
full `pnpm verify`, run to its end on exactly the files it finds.

- **Before that run:** every other "Done when" item passes, and docs/DECISIONS.md holds at least one line
  `- TADWS13: …` of yours at the end of the track's section (the gate looks for it).
- **The run,** once, last, after `pg_ctlcluster 16 main start`, as one bash script in the background (wait for
  it in calls of at most ten minutes):

  ```bash
  mkdir -p .tmp/tadw-proof
  tree() { rm -f .tmp/proof.index; GIT_INDEX_FILE=.tmp/proof.index git add -A -- . ':!autobuild' ':!docs' && GIT_INDEX_FILE=.tmp/proof.index git write-tree; }
  t=$(tree); pnpm verify > .tmp/tadw-verify.log 2>&1 && test "$(tree)" = "$t" && cp .tmp/verify/vitest.json ".tmp/tadw-proof/$t.json" && echo "proof $t"
  ```

  It keeps the test report under a hash of every file outside `docs/` and `autobuild/`. The gate computes the
  hash again: any later change of code, test or configuration makes the proof invalid, a change of a document
  does not. The report must show no failed test and a passing entry for `packages/server/test/ai-eval/ads-text.test.ts`.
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

The gate also runs `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`, `pnpm kpi:ai --gate`
(KX1, KX2 and, since the merge of main, KX7) and `pnpm kpi:k6 --gate`: leave those to it. The `verify` suite of `pnpm accept:run` is left out, because its 1,000 s run out on
time alone here; your full run stands for it, and the track session runs `pnpm verify` again at closing.

## Outcome

The track's targets are read from the finished code and written down, and one full `pnpm verify` proves the whole. This step
measures and reports; it changes no code and no test. A missed target is written down as missed.

## Read

- autobuild/SPEC.md: "KPIs of this track", "What changes for people using the app"
- of the step reports only the named headings, not the files:
  `grep -A 12 -E '^(#+ *|\**)?(Not confirmed|Differs from design|Corrected expectations|Repaired elsewhere|Rules changed|Rounds|Tuned on these briefs|Limits of the recording|First try|For the chain session|Open|Deviations|Skipped):' autobuild/reports/TADWS*.md`
- docs/DECISIONS.md, the section `## Final build, track TADW`; docs/KPI_LOG.md, its last rows

## Owns

- docs/DECISIONS.md (`- TADWS13:` lines at the end of the section `## Final build, track TADW`), your report; what the KPI
  commands write (autobuild/kpi.json, docs/KPI_LOG.md)

## Do not change

- packages/**, apps/**, tools/**, templates/**, e2e/**, root configuration, every other document. This step repairs nothing;
  a command that fails is reported with its last thirty lines, as builder rule 5 says.

## Interfaces

Run (`pg_ctlcluster 16 main start` first) and report under these headings:

1. `Not reviewed:` the steps whose review was dropped after three tries, which the build keeps without a word:
   `node -e "const s=require('./autobuild/state.json').steps;console.log(Object.keys(s).filter((i)=>s[i].review==='dropped'))"`.
   Write "none", or each step with its later review step `<step id>-review` when that one is done. The gate fails while a
   dropped review has no such step. For the orchestrator's rescue: the remedy is a replan that adds, before this step, a step
   `<step id>-review` of kind `harden` on opus at high that reviews the named step's commit from scratch and repairs what it
   finds, with that step's own checks, and keeps this step under its id. The subagent that edits the plan or the briefs runs
   on opus at high, never on fable.
2. `Before (branch start):` the entries `K6`, `KX1`, `KX2` of `autobuild/kpi.json` at the commit before the first step:
   `git show "$(git log --format=%H --grep='^TADWS01: ' | tail -n 1)^:autobuild/kpi.json"`. Beside them the same entries as `main` had them
   when it was merged into this branch: `git show 1071cf86:autobuild/kpi.json`. That merge brought T13E: more cases in KX1 and KX2, a new
   reading KX7 (builder proposals), a larger shell. What lies between the two is main's, not this track's; name both and hide no
   worsening.
3. `Example set:` the figures of `.tmp/ads-text-examples.json` after `pnpm test packages/ads-text`.
4. `KAD9:` `node tools/kpi/ads-text.mjs --gate` (or `--gate-guards`, when `KAD9b missed:` stands in a TADWS09 report; then say
   "missed"); the three figures, "recorded answers", the number of rounds with the reading of each (round 1: 53 of 60;
   round 2: 58 of 60 when it was recorded, and what TADWS12b reports under `First try:` with its rules, 57 expected; name the brief that changed it).
   Then `Tuned on these briefs:` the prompt was tuned against these 60 briefs: it was improved after seeing misses on these same 60 briefs, so the
   reading may flatter the prompt; the live run `TADW-1` is the independent figure. The tool writes the same note into the entry `KAD9` of
   autobuild/kpi.json and its row in docs/KPI_LOG.md: see that both have it after your run (the gate does), and report it when not.
5. `Limits of the recording:` the lines of the report of the last measuring step (TADWS09f, or TADWS09h when there was a round 3).
6. `Licences:` `pnpm check:licences`; whether THIRD_PARTY.md needed a row (a copied file) or "nothing copied".
7. `Not confirmed:` every rule with `"confirmed": false`, by id.
8. `Imports:` `git grep -n '@erp/ads-text' -- apps packages ':!packages/ads-text'` names only packages/server.
9. `Deleted files:` `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing.
10. `Deploy:` expected `Deploy: nothing` (no variable, no start-up check, no migration; nothing calls `writeAdTexts`; the key
    `advertising.text` is off).
11. `Settled details:` each rule the steps settled beyond spec and design, with its step, marked "recorded" when
    docs/DECISIONS.md has it, else "missing". `For the chain session:` what the reports left for it, or "none".
12. A `- TADWS13:` line in docs/DECISIONS.md naming difference 5 and difference 8 of `autobuild/CHAIN_C.md`: the acceptance gate
    runs the three `--only` phases and takes the builder's full `pnpm verify` in place of the `verify` suite; it runs again at
    closing; no limit raised, no test removed or loosened.
13. Last: the full `pnpm verify` with the script of the gate note, and the `Verify:` line.

## Done when

- the commands of 1, 3, 4, 6, 8 and 9 end as described; the `- TADWS13:` line stands
- the report has every heading above
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- last: the full `pnpm verify` as the gate note says

## Out of scope

- Repairs; the documents (TADWS14); merging `main`, `pnpm test:e2e` and the closing message (the track session).
