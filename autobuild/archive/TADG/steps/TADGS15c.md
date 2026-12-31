# TADGS15c: the time a huge error answer takes (finding TADG-F1)

## Outcome

Reading an answer of 1 MiB full of small errors takes well under half of the 200 ms that
`packages/ads-wire-google/test/attacks.test.ts` allows, on an idle 4-CPU container, so the test no longer depends on how busy
the processor is. What `parse` answers does not change for any input that is not absurd, and changes nowhere without a line in the report.

## Context

`attack: a huge answer holds the server up` failed once in two full runs of `pnpm verify` (`googleAds.linkCampaignAssets`, 222.7 ms;
limit 200 ms) and passes alone. By itself that case takes 153 to 160 ms, of which `JSON.parse` is about 32 ms: the rest is this
package's own reading of about 350,000 empty errors in `GoogleAdsFailure.errors`. See `autobuild/reports/TADGS16a.md` and
`autobuild/FINDINGS.md`, TADG-F1. The rule is `docs/HOWTO.md`, "Keep pnpm verify under its limit": the cause is repaired, never the limit.

## Read

- `packages/ads-wire-google/src/errors.ts`, `src/read.ts`, `src/create/links.ts`, `src/keywords.ts`
- `packages/ads-wire-google/test/attacks.test.ts` (the case and its helpers `fastest`, `LONGEST_MS`), `test/errors.test.ts`
- `autobuild/SPEC.md` Q41.607; section 4 of `docs/research/advertising-wire-google.md`

## Owns

- `packages/ads-wire-google/src/errors.ts`, and `src/read.ts`, `src/create/links.ts`, `src/keywords.ts` when the measurement points there
- new cases in `packages/ads-wire-google/test/errors.test.ts` or `test/attacks.test.ts`
- the line TADG-F1 of `autobuild/FINDINGS.md`: write what repaired it, in the list form of the lines around it

## Do not change

`LONGEST_MS`, the sizes and the cases of the test, any existing expectation, any fixture, `src/wire.ts`, `src/index.ts`, and every path under `protect`.

## Do

1. Measure first: every case of that test by itself with plain node, `JSON.parse` apart from the rest, and where the rest goes. Write the table in the report.
2. Repair the cause in the source, for every case that takes over 80 ms outside `JSON.parse`. If you bound the number of errors that are read, the bound is
   far above what Google can send for the largest request of this package, every error up to it still counts, and an answer over it is never read as success,
   never as `not_applied` without ground, and never loses an entry of `createKeywords`, `addNegativeKeywords` or `sendResults`: test each of these at the bound and one over it.
3. Prove equality: over at least 500 generated error answers (all classes, several errors, partial failures, broken shapes) the old and the new code give the same
   answer. Take the old code from git into the scratch space for this; do not commit it. Name the seed and the number in the report.
4. Run `node tools/test/under-load.mjs --runs 20 --file packages/ads-wire-google/test/attacks.test.ts --name 'attack: a huge answer holds the server up'`
   alone in the container and put its result in the report. Then the full `pnpm verify`.

- At most three full runs of `pnpm verify`, each alone in the container. If a run fails only on a test outside this package that passes when run alone, add the
  finding to `autobuild/FINDINGS.md` (id `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and
  run again. If the third run also fails that way: `STATUS: BLOCKED`. Run verify in the background and wait for it in calls of under ten minutes.
- Add one line `- TADGS15c: …` to the TADG section of `docs/DECISIONS.md`.

## Done when

- `pnpm test packages/ads-wire-google` passes; the 200 ms, the sizes and every old expectation are as they were
- The report has the table before and after, and the line `Under load: 20 of 20` of the tool's run
- The conformance test still prints `KAD14 33 of 33 operations (100 %)`
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

The 8 MiB answers of TADGS15b's open point (nearly all `JSON.parse`), new operations, documents.

## For the reviewer

You did not see this work. Do not run the full `pnpm verify`; after a change run `pnpm test packages/ads-wire-google` and the three `--only` phases.
Judge from the diff before you read the report: can any answer now be read as success, as `not_applied`, or lose an entry, that was read rightly before; is
the class still decided by the same error; does a bound, if there is one, hold for the largest request; was anything in the test or its limit weakened.
Build three huge answers of your own, with the deciding error last.
