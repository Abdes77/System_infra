# TADWS04 · The example set, before the rules

Covers Q41.310 (autobuild/SPEC.md).

## Gate note (chain C, differences 5 and 8)

The gate of this step does not run the full `pnpm verify` (1,150 to 1,400 s on a 4-CPU container,
against a limit of 1,000 s that is never raised). It runs the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and asks for proof of one
full `pnpm verify`, run to its end on exactly the files it finds.

- **Before that run:** every other "Done when" item passes, and docs/DECISIONS.md holds at least one line
  `- TADWS04: …` of yours at the end of the track's section (the gate looks for it).
- **The run,** once, last, after `pg_ctlcluster 16 main start`, as one bash script in the background (wait for
  it in calls of at most ten minutes):

  ```bash
  mkdir -p .tmp/tadw-proof
  tree() { rm -f .tmp/proof.index; GIT_INDEX_FILE=.tmp/proof.index git add -A -- . ':!autobuild' ':!docs' && GIT_INDEX_FILE=.tmp/proof.index git write-tree; }
  t=$(tree); pnpm verify > .tmp/tadw-verify.log 2>&1 && test "$(tree)" = "$t" && cp .tmp/verify/vitest.json ".tmp/tadw-proof/$t.json" && echo "proof $t"
  ```

  It keeps the test report under a hash of every file outside `docs/` and `autobuild/`. The gate computes the
  hash again: any later change of code, test or configuration makes the proof invalid, a change of a document
  does not. The report must show no failed test and a passing entry for `packages/ads-text/test/examples.test.ts`.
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

At least 400 lines of ad text say, before any claim or style rule is written, what must be refused and
with which code, and what must pass. The three steps after this one are measured by them, so write what
a careful advertising lawyer and a platform's reviewer would say, not what is easy to detect.
No migration, procedure, job or screen; no call to an advertising platform's API, no account, no
real credential, no money. 

## Read

- autobuild/SPEC.md Q41.306 to Q41.310; docs/design/part-41.md 14.7
- docs/research/advertising-text-rules.md; packages/ads-text/src/types.ts, src/check.ts, src/lengths.ts

## Owns

- packages/ads-text/test/fixtures/examples/*.json, test/examples.ts (schema, loader, frame, figures),
  test/examples.test.ts
- docs/DECISIONS.md: `- TADWS04:` lines at the end of the section `## Final build, track TADW`

## Do not change

- packages/ads-text/src/** (the rules come after you), other packages, other documents.

## Interfaces

- One example: `{ id, platform, textKind, language, categories, field, line, facts, expect, note? }`, strict
  schema; `expect` is a `TextIssueCode` or `null` (must pass). `examples.ts` puts the line into an otherwise
  clean, complete ad text of that platform and kind (a frame that itself gives no issue) and reads only the
  issues of that line; a `duplicate` example names the second line. For an example with the category `political`
  the issues of the whole text count: the category alone gives one `political` error, which stands on
  `businessName` and not on the line, whatever the line says.
- Counts, asserted by the test: at least 400 lines, half refused and half passing (each side at least
  45 %); at least 15 refused lines for every code of `TextIssueCode` that a line can have (all but
  `too_few`, `too_many`, `empty`, `not_supported`, `too_long_advised`, `control_character`, which
  TADWS03 tests); at least 100 lines in Spanish, on both sides; at least 60 passing near misses ("best" in
  the own brand "Bestway", "asbestos", "book a visit", "1st Street" when proven, "HVAC", "feel free to
  call"). Spread over platforms, kinds and at least 15 trades. No real business, person or phone number;
  numbers from the 555-0100 range; a real brand only where `other_brand` or `platform_name` needs one.
- `political` has both kinds, at least 15 lines in all: harmless lines refused for the category alone (at most 5),
  and political words in a text without that category ("Vote for", "Vota por"), refused by the words of TADWS06.
- `businessName` as `field` is allowed too, for the checks Q41.309 gives it.
- Each line is written by hand with one reason to fail. A refused line may give further issues; the test
  asks that its expected code is among the errors.
- Figures: the test writes `.tmp/ads-text-examples.json` (repository root, folder made when missing):
  `{ "badPassed": n, "bad": n, "goodRefused": n, "good": n, "openCodes": [], "misses": [ids] }`, in an `afterAll` (the file starts with
  `// @vitest-environment node`), also
  when an assertion failed. It is a file because vitest hides the console output of passing tests when an agent
  runs it; the same figures also go to `console.log` for a person. The gate deletes the file, runs the tests and
  reads it: keep the names of the members. Look at them with `cat .tmp/ads-text-examples.json`.
- `OPEN_CODES` in `test/examples.test.ts` lists the codes whose rules are not finished. The test asserts, for
  every code not in the list, 0 bad lines passed, and over all at most 5 % good lines refused; a good line
  refused only by open codes is printed and not counted. For a code in the list it asserts that at least
  one example is still wrong because of it (a bad line passed, or a good line refused with it), so that a
  finished code has to leave the list.
  TADWS05 to TADWS07 shorten the list; TADWS07 leaves it empty.

## Done when

- `pnpm test packages/ads-text` passes and writes the figures file; the counts above are asserted, not only met
- the report gives the number of lines per code, language, platform and side
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- last: the full `pnpm verify` as the gate note says

**For your reviewer:** judge the expectations (is this line really allowed, is this the right code?), the
Spanish, and whether bad lines are only easy ones.

## Out of scope

- Any rule or matcher. Do not adapt an example to how a rule might be built.
