# TADWS14 · Documents of track TADW

Covers Q41.316 (autobuild/SPEC.md).

## Gate note (chain C, difference 8)

This step changes documents only. Its gate runs its document checks and `node tools/verify.mjs --only check`; it neither runs
nor asks for a full `pnpm verify`.

## Outcome

A developer finds how the ad text package works and how to change a rule, the owner finds what to run once there is an AI key and
what to read again each year, and the build report says what was built, what was measured and what is not known. Sections and
lines are added; nothing other tracks wrote is changed.

## Read

- autobuild/SPEC.md Q41.316, "KPIs of this track", "What changes for people using the app"
- autobuild/reports/TADWS13.md, all; `git show HEAD:autobuild/kpi.json` (KAD9, KX1, KX2, KX7, K6)
- packages/ads-text/src/index.ts, src/check.ts, src/rules/ and src/data/ (file names, one rule of each kind); packages/server/src/ai/ads-text/index.ts
- docs/ARCHITECTURE.md lines 1 to 133 (package table, dependency list) and the section "26. The model adapter, routes and the evaluation set
  (track T13C)" (shape of a section; find it by its heading);
  docs/HOWTO.md "Add an AI task", "Run the AI evaluation"; docs/BUILD_REPORT.md, section "Final build, track T14U" (shape);
  docs/HUMAN_TODO.md, the section "Advertising (part 41): applications with the platforms" and the two lines that start "- After 5.5 (AI key)"
- in autobuild/FABLE_OWED.md the line that starts "- T13F T13FS02b:" (shape; the file's last lines are now table rows of T14E)

## Owns

- docs/ARCHITECTURE.md: a row in the package table, the lines of the dependency list (`ads-text -> (none)`, below `ads-signals`; server), and a section
  `## Ad text (track TADW)` at the end
- docs/HOWTO.md: `## Add or change an advertising text rule` and `## Add a language to the ad text rules` at the end
- docs/BUILD_REPORT.md: a section `## Final build, track TADW` at the end
- docs/HUMAN_TODO.md: the lines `TADW-1` and `TADW-2` of Q41.316 at the end of the section "Advertising (part 41)", which is no longer the
  last one: "Part 40: switching in (imports)" follows it
- docs/DECISIONS.md: at least one `- TADWS14:` line, and a line for each item TADWS13 marked "missing", at the end of the track's section
- docs/research/advertising-text-rules.md: corrections of wording only
- autobuild/FABLE_OWED.md: **one added line** at its end (this brief allows it, as the one exception to builder rule 11):
  `- TADW TADWS10b review: independent review of the AI task ads.text, website text and CRM data as untrusted input, no tool that writes (design part 41, 10.1); was fable high, ran on opus high (autobuild/CHAIN_C.md difference 4) — commits: <"TADWS10b: …">, <"TADWS10b: review">`
  with the commits from `git log --oneline --grep='^TADWS10b'`

## Do not change

- packages/**, apps/**, tools/**, every line that already stands in these documents, docs/KPI_LOG.md, THIRD_PARTY.md.

## Interfaces

- The architecture section: what the package is, the frozen types, the rule files, the order of the checks, what a proven claim lifts (a claim of one bare word such as "licensed" lifts nothing),
  the eight points of `writeAdTexts` in short, time and usage, the evaluation (recorded answers, manifest hashes, rounds, and that the prompt was tuned
  on the briefs it is measured on), KAD9.
- The how-to for a rule: open the vendor's page, edit the JSON, `source`, a row in the research file, an example that fails and a near
  miss, `pnpm test packages/ads-text`, `node tools/kpi/ads-text.mjs --gate`; that a change of a length or of the prompt changes the
  requests, so answers are recorded again by an agent that sees only the rendered prompts (`recording.ts render`, `check`, `assemble`).
- `TADW-1`: after item 5.5, `pnpm ai:eval --task ads.text --live --models default --efforts high --repeat 3`, commit the report under
  `docs/ai-eval/`, target 95 % quality and 100 % safety; say that this is the independent figure for the first try, because the prompt was
  tuned against these 60 briefs. `TADW-2`: once a year, and when a platform refuses a text the checker
  passed, read the pages of docs/research/advertising-text-rules.md again. Name the unconfirmed rules there.
- The build report section: one paragraph (nothing changes for people using the app); the step table; the commands and results; the KPI
  table (KAD9a, KAD9b "recorded answers", KAD9c, the example set, KX1, KX2, K6 before and after, with what the merge of main changed, as TADWS13 reports it; K1 and K2 "not moved: no table,
  procedure or job"); `Limits of the recording:`; beside KAD9b
  the reading of each round, that the rules of TADWS12b changed that of round 2 (as TADWS13 reports it), and the note of TADWS13: the prompt was tuned against these 60 briefs (improved after seeing misses on them), so the reading may
  flatter the prompt, and the live run `TADW-1` is the independent figure (keep "tuned against these 60 briefs" on one line; the gate looks for it);
  `Not verified:` (the live model, `TADW-1`; every unconfirmed rule; `pnpm test:e2e`, run at
  closing). The first cell of a row is never a bare suite or KPI id (write `KAD9 ad text`, `pnpm verify`). Every number is read from a file above.
  Say "the track adds no security finding" (or name what `Open:` of TADWS12 and TADWS12b holds); never put "none" and "open" in one sentence.

## Done when

- no line was removed from any of these documents since the TADWS13 commit, apart from the two lists of docs/ARCHITECTURE.md where one line gains a word
- `node tools/checks/findings.mjs --report` and `node tools/verify.mjs --only check` exit 0
- the headings, `TADW-1`, `TADW-2` and the FABLE_OWED line stand once each
- the report lists every file changed

## Out of scope

- Code; the pull request, the merge of `main`, the trunk's copies of these lists (the track and chain sessions).
