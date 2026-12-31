STATUS: DONE

# TADWS14 · Documents of track TADW

Documents only; no code, test or configuration changed. The gate note applies: the document checks and
`node tools/verify.mjs --only check` were run, a full `pnpm verify` was not.

Attempt 2: attempt 1 failed at the gate because the section `## Final build, track TADW` of docs/BUILD_REPORT.md
lacked the words "no security finding". The sentence now reads "The track adds no security finding to
`docs/security/findings.json`.", the list of known gaps stands as it was with its severities, and one line (Low) was
added with the gaps the review of TADWS12 left. The other documents are as attempt 1 wrote them.

## Files changed

- `docs/ARCHITECTURE.md`: the row `packages/ads-text` in the package table; `ads-text      -> (none)` below
  `ads-signals`; `, ads-text (TADW)` on the second line of `server`; the section `## Ad text (track TADW)` at the end.
- `docs/HOWTO.md`: `## Add or change an advertising text rule` and `## Add a language to the ad text rules` at the end.
- `docs/BUILD_REPORT.md`: `## Final build, track TADW` at the end.
- `docs/HUMAN_TODO.md`: the lines `TADW-1` and `TADW-2` at the end of the section "Advertising (part 41)".
- `docs/DECISIONS.md`: three `- TADWS12 (review):` lines (the items TADWS13 marked "missing") and one `- TADWS14:`
  line, at the end of the track's section.
- `autobuild/FABLE_OWED.md`: the one added line at its end (commits `b48bb269e`, `6c9f2dca6`).
- `autobuild/reports/TADWS14.md`: this report.

`autobuild/state.json` shows as modified in the working tree; this step did not write it.

## Done when

All nine `checks` of the step in `autobuild/plan.json` were run in order after the last edit of the documents, each
exit 0. Checks 1 to 7 print nothing (lines removed, the four headed sections and their words, the HUMAN_TODO and
FABLE_OWED lines, the `- TADWS14` line in DECISIONS).

1. No line removed since the TADWS13 commit (`da712c3c7`), apart from the one in the dependency list.
   `git diff -U0 da712c3c7 -- docs autobuild/FABLE_OWED.md | grep -E '^-'` prints the file headers and one line:
   `-              + tax (T15T), einvoice (T15X)` (it now ends `, ads-text (TADW)`).

2. - `node tools/checks/findings.mjs --report`: `findings ok: docs/BUILD_REPORT.md tells what
     docs/security/findings.json says`, exit 0.
   - `node tools/verify.mjs --only check`: `selftest ok: 203 fixtures of 37 checks`, `verify: ok in 77.4 s`, exit 0.

3. Each stands once (`grep -c`):
   - `## Ad text (track TADW)` 1 (ARCHITECTURE); `## Add or change an advertising text rule` 1 and
     `## Add a language to the ad text rules` 1 (HOWTO); `## Final build, track TADW` 1 (BUILD_REPORT).
   - `TADW-1` 1 and `TADW-2` 1 (HUMAN_TODO).
   - `TADWS10b review` 1 (FABLE_OWED).

4. The files changed are listed above (`git status --short`).

## Deviations

- `docs/research/advertising-text-rules.md` is not changed: I saw no wording that needed a correction.
- The three decision lines for the "missing" items carry `TADWS12 (review)`, the step that chose them, and say
  "Recorded by TADWS14".
- K6 after the track: `git show HEAD:autobuild/kpi.json` holds 59.6 ms and 319.77 kB, written with the TADWS13
  commit; the TADWS13 report gives 98.9 ms and 319.71 kB for main when merged. The build report gives both.
- The how-to for a language names more places than the brief or the spec: the test files that fix the number of
  briefs, the case that uses `fr`, and the data files.
- The build report adds one closing paragraph for the next tracks (bare-word claims, the first try at its floor),
  taken from the TADWS13 report.
- The line on the gaps left by the review of TADWS12 is taken from `autobuild/reports/TADWS12.review.md`, "Still
  open"; those inputs were not run again here.

## Skipped

- The live reading (no AI account): `docs/HUMAN_TODO.md`, `TADW-1`,
  `pnpm ai:eval --task ads.text --live --models default --efforts high --repeat 3`.

Existing code (rule 14): documents only; nothing searched or copied. Screens left out (rule 16): none.
