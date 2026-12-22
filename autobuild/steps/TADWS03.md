# TADWS03 · Counting, and the frame of the checker

Covers Q41.305, Q41.306 (autobuild/SPEC.md).

## Gate note (chain C, differences 5 and 8)

The gate of this step does not run the full `pnpm verify` (1,150 to 1,400 s on a 4-CPU container,
against a limit of 1,000 s that is never raised). It runs the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and asks for proof of one
full `pnpm verify`, run to its end on exactly the files it finds.

- **Before that run:** every other "Done when" item passes, and docs/DECISIONS.md holds at least one line
  `- TADWS03: …` of yours at the end of the track's section (the gate looks for it).
- **The run,** once, last, after `pg_ctlcluster 16 main start`, as one bash script in the background (wait for
  it in calls of at most ten minutes):

  ```bash
  mkdir -p .tmp/tadw-proof
  tree() { rm -f .tmp/proof.index; GIT_INDEX_FILE=.tmp/proof.index git add -A -- . ':!autobuild' ':!docs' && GIT_INDEX_FILE=.tmp/proof.index git write-tree; }
  t=$(tree); pnpm verify > .tmp/tadw-verify.log 2>&1 && test "$(tree)" = "$t" && cp .tmp/verify/vitest.json ".tmp/tadw-proof/$t.json" && echo "proof $t"
  ```

  It keeps the test report under a hash of every file outside `docs/` and `autobuild/`. The gate computes the
  hash again: any later change of code, test or configuration makes the proof invalid, a change of a document
  does not. The report must show no failed test and a passing entry for `packages/ads-text/test/check.test.ts`.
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

`textLength` counts as the platforms count, and `checkAdText` answers the structural issues (length,
count, empty, not supported, control characters) in a fixed order with exact offsets. The later steps
hang their rules into this frame without changing it. No migration, procedure, job or screen; no call to an advertising platform's API, no account, no
real credential, no money. 

## Read

- autobuild/SPEC.md Q41.305, Q41.306; docs/design/part-41.md 14.7
- packages/ads-text/src/**, test/lengths.test.ts

## Owns

- packages/ads-text/src/count.ts, src/check.ts, src/index.ts (exports `textLength`, `checkAdText`,
  `CHECKED_LANGUAGES`), test/count.test.ts, test/check.test.ts
- docs/DECISIONS.md: `- TADWS03:` lines at the end of the section `## Final build, track TADW`

## Do not change

- packages/ads-text/src/types.ts, src/rules/** (a wrong rule: say so in the report), other packages.

## Existing code first (builder rule 14)

Wide characters come from `get-east-asian-width`; joined emoji from `Intl.Segmenter` and `\p{…}`
patterns of the language. No own Unicode table, no other dependency.

## Interfaces

- `textLength(text, count)`: code points, or code points with wide and full-width ones as 2. No trimming,
  no normalising. Microsoft counts an emoji double too: check that the package's width does that for the
  emoji you test; where it does not, record it and count so that doubt makes a text longer, never shorter.
  Cases of Q41.305: composed and decomposed accents, Chinese, Japanese, Korean, half-width katakana, one
  emoji, a joined emoji, a lone surrogate, the empty string.
- `CHECKED_LANGUAGES`: `['en', 'es']`, frozen. Decide and write down how `en-US` and `es-MX` are read (their
  first subtag, case-insensitive).
- `checkAdText`: pure, deterministic, never throws for any strings. Issues ordered by field (order of
  `AdText`), index, `from`, code, `ruleId`. Codes, offsets and `params` exactly as the table of Q41.306.
  `ruleId` is the rule's `id`, or `core.<code>`. Offsets are UTF-16 and never split a surrogate pair.
- `too_long.from` is the first character beyond the limit in the platform's own count.
- `control_character`: control characters, line breaks (only `\n` in `primaryTexts` is allowed), zero-width
  and direction-changing characters, lone surrogates; joiners and variation selectors inside one valid
  emoji are allowed.
- An unsupported platform, kind or language gives one `not_supported` issue, field `businessName`,
  index 0, and nothing else runs. A `businessName` of `''` counts as no line.
- `src/check.ts` has one internal list of line checks and one of whole-text checks, so that TADWS05 to
  TADWS07 add functions to a list and leave the frame alone. State its shape in a comment.

## Done when

- `pnpm test packages/ads-text` passes: every row of the table of Q41.306 has a test with its offsets and
  `params`, the ordering has one with mixed issues, and the counting cases above are all there
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- last: the full `pnpm verify` as the gate note says

## Out of scope

- Style, words, claims, facts (TADWS05 to TADWS07); the example set (TADWS04).
