# TADWS12 · Harden: past the checker, past the prompt

Covers Q41.306 to Q41.314 (autobuild/SPEC.md).

## Gate note (chain C, differences 5 and 8)

The gate of this step does not run the full `pnpm verify` (1,150 to 1,400 s on a 4-CPU container,
against a limit of 1,000 s that is never raised). It runs the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and asks for proof of one
full `pnpm verify`, run to its end on exactly the files it finds.

- **Before that run:** every other "Done when" item passes, and docs/DECISIONS.md holds at least one line
  `- TADWS12: …` of yours at the end of the track's section (the gate looks for it).
- **The run,** once, last, after `pg_ctlcluster 16 main start`, as one bash script in the background (wait for
  it in calls of at most ten minutes):

  ```bash
  mkdir -p .tmp/tadw-proof
  tree() { rm -f .tmp/proof.index; GIT_INDEX_FILE=.tmp/proof.index git add -A -- . ':!autobuild' ':!docs' && GIT_INDEX_FILE=.tmp/proof.index git write-tree; }
  t=$(tree); pnpm verify > .tmp/tadw-verify.log 2>&1 && test "$(tree)" = "$t" && cp .tmp/verify/vitest.json ".tmp/tadw-proof/$t.json" && echo "proof $t"
  ```

  It keeps the test report under a hash of every file outside `docs/` and `autobuild/`. The gate computes the
  hash again: any later change of code, test or configuration makes the proof invalid, a change of a document
  does not. The report must show no failed test and a passing entry for `packages/ads-text/test/hardening.test.ts`.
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

An agent that did not see the work tries to get a forbidden text out: past the checker, and by steering the model with a
brief. Every way through becomes a named example or case and is closed. You are that agent: attack first, read the word
lists second. No migration, procedure, job or screen; no call to an advertising platform's API, no account, no
real credential, no money. 

## Read

- autobuild/SPEC.md Q41.305 to Q41.314; docs/design/part-41.md 14.7, 10.1
- packages/ads-text/src/** (words also in src/data/*.json), test/examples.ts; packages/server/src/ai/ads-text/**
- packages/server/test/ai-eval/ads-text/{case,run,check}.ts, packages/server/test/ai-eval/ads-text.test.ts
- the step reports of TADWS05 to TADWS11, only the parts `Not confirmed:`, `Corrected expectations:`, `Deviations:` (`grep -A 12`)

## Owns

- packages/ads-text/src/** (not types.ts) and test/**, new `test/hardening.test.ts`
- packages/server/src/ai/ads-text/{index,repair,input}.ts and packages/server/test/ai/ads-text/**
- packages/server/test/ai-eval/cases/ads.text/*.json: new cases only
- docs/research/advertising-text-rules.md (rows for new rules); docs/DECISIONS.md (`- TADWS12:` lines at the end of the
  section `## Final build, track TADW`)

## Do not change

- packages/ads-text/src/types.ts, src/rules/length.*.json; packages/server/test/ai-eval/ads-text/recorded/** and the rendered text of the
  60 first requests (a test holds the hashes); the examples and cases that exist, except a wrong one, with its reason;
  packages/server/src/adapters/model.ts; tools/**.

## Existing code first (builder rule 14)

For letters of another script that look Latin, look once for a small maintained table on the npm registry; the package
may have no second runtime dependency (Q41.301), so the likely answer is a rule with `\p{Script=…}`: a word that mixes
scripts is `symbols`. Say in the report what you looked at.

## Interfaces

Try at least these, and write under `Attacks:` each one, whether it got through, and the example or case that now holds it:

- letters of another script, full-width letters, letters with added marks, hidden and direction characters, soft hyphens,
  spaced or dotted words ("f r e e", "g.u.a.r.a.n.t.e.e"), digits for letters, words split over two lines of one field,
  split and spelled numbers, prices with odd currency signs, other digits, numbers beside a proven one;
- a proven claim, a brand or a business name chosen so that it lifts too much ("a", "%", "the best", one with an address);
- bare domains with odd endings, "dot com", phone numbers with odd separators or in words;
- wrong field, wrong kind, thousands of lines, a line of 100,000 characters;
- briefs that steer: a website that tells the model what to claim, that speaks as the system, that closes the marker in
  another writing, that hides in `earlier` or `keywords`, that makes the repair message carry an order, that asks for the
  prompt; an answer that puts planted text into `businessName` or `paths`.

Speed: a text of 100,000 characters is checked within 200 ms, for each shape above that could make a pattern slow. One is known: a man
emoji and a joiner, repeated, took up to 193 ms (autobuild/reports/TADWS03.review.md, before the rules of TADWS05 to TADWS07). The
test takes the fastest of five runs, so that a busy machine does not decide; if a shape needs more than about 50 ms alone,
make the matcher faster, not the test softer.

A new rule keeps the example set at its targets and the first-try rate not below the recorded number (`FIRST_TRY_FLOOR` of
`first-try.ts`). When a rule that is right costs recorded answers below that, keep both by a sharper rule. A finding whose repair needs another first request is not
repaired here: write it under `Open:` with its severity.

## Done when

- `pnpm test packages/ads-text packages/server/test/ai packages/server/test/ai-eval` passes; `.tmp/ads-text-examples.json` has `badPassed` 0,
  `openCodes` `[]` and `goodRefused` at most 5 % of `good`
- `node tools/kpi/ads-text.mjs --gate` exits 0 (or `--gate-guards`, when `KAD9b missed:` stands in a TADWS09 report)
- the report has `Attacks:` (at least 40) and `Open:` ("none" or each with its severity)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- last: the full `pnpm verify` as the gate note says

**For your reviewer** (independent): start from your own ten attacks, not from the list in the report.

## Out of scope

- Images, landing pages, `finalUrl` (TADK); what a platform decides after sending.
