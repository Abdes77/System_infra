# Plan review of track TIMPK

The planning agent wrote the plan from `autobuild/SPEC.md` (step outline TIMPKS01 to TIMPKS11) and
`docs/design/part-40.md` (M2, M3, M14, M15, 13, 14.1, 14.3). Three read-only critics then reviewed it as
`autobuild/CHAIN.md` prescribes: completeness and architecture (C), step design (S), model, effort and cost (K).
The coordinator settled the points where they conflict. The first plan had 11 steps; after round 1 it has 13:
TIMPKS02 and TIMPKS09 are each split in two. `node autobuild/ab.mjs validate`: valid, 0 errors, 0 warnings.

## Settled by the coordinator

- Reviewers run their step's checks, not the full `pnpm verify`; exceptions TIMPKS01 and TIMPKS09B (shared root files, `tools/kpi`).
- A third of the fixture tables is held out: only its figures are printed, and the targets are asserted on it separately.
- A clear mark that differs from the plan's currency is the issue `unknown_currency`.
- Where a rule prevents wrong fields but makes a target harder to reach, the rule wins.
- No agent on fable (`models` is haiku, sonnet, opus) and never effort max; `verify_timeout_s` stays 1000.

## Round 1: completeness and architecture

| # | Finding | Outcome |
| --- | --- | --- |
| C1 | Distinct amounts such as `1234.50` read as `identifier` | Applied. TIMPKS03 R13: never an identifier when the column reads as numbers and one cell has a sign, brackets, decimals or grouping; at least 6 cases, and such a column in the mixed fixtures. |
| C2 | `Name, Email, Phone, City` becomes an organisation | Applied. TIMPKS09 O1: 0.1 ahead of the second type, with all columns and again without a bare `Name`/`Namn`; else `type_unknown`. At least 5 cases; six such lists in the fixtures, 3 a language, 2 held out. They are expected as `person`, so they count against the 80 % (about 10 % of the tables). |
| C3 | A header that names a field exactly can end in another | Applied. TIMPKS05 H5: an exact key or label of any field, writable or not, ends the search. |
| C4 | Likeness overrules the dictionary and joins different words | Applied, a little stricter: a header the dictionary knows never reaches H6, and a differing word of the header that is a known word (not only when both are) refuses the match. Both pairs are pinned; TIMPKS04 D5 makes sure `contact` and `contract` are known words. |
| C5 | `sourceId` checked only on the sample | Applied. O5 and O7 look at the whole column; a case with a repeat outside the sample. |
| C6 | KIMP2a is circular | Applied. TIMPKS02 and 02B do not read the rules; the brief gives only the notation of formats. Their reviewers settle each difference against design 14.3 (`Rule finding:` lines bind TIMPKS03), the reviewer of TIMPKS03 the rest. |
| C7 | KIMP2b can be tuned to the answers | Applied. H1 to H8 are off the reading list; the held-out third is in files of its own that TIMPKS03, 05 and 09 may not open. |
| C8 | No floor under KIMP2b's denominator | Applied. TIMPKS02B asserts 250 columns with a field, 70 a group, 50 to 60 a target, 80 held out, every mappable field twice; the gate counts the main totals itself. |
| C9 | The gate greps only for numbers | Applied. The limits are constants in the protected `test/score.ts`; the gate runs `kindFailures` and `mappingFailures` itself and checks that the tests use the limits. |
| C10 | Matching by kind alone gives wrong fields | Applied. H7 needs nearly all values distinct, and for phones a `+`, `00` or separator in most examples. |
| C11 | `MMM` reads one letter as a month | Applied. T8 needs one of the twelve short forms; both cases pinned. |
| C12 | Conflicting currencies settled silently | Applied. T6: always `unknown_currency`, for `fixed` too. O3 prefers the currency column, so a conflict shows. |
| C13 | Matching cost without a bound | Applied. Normalized once, skipped by length and word count, `maxDistance` of `leven` 4.1.0; `Time:` lines with an aim (5 s for `rankTypes`, 10 s for `proposePlan`), probed again in TIMPKS10. |
| C14 | TIMPKS10 may not do what it is told | Applied. The builder reports a dangerous rule under `Test findings:`; the reviewer changes rule, tests and fixture together. |
| C15 | Phones without a country are dropped; `pins.mjs` is not a named shared file | Applied. O2 leaves such a column open. TIMPKS01 reports `pins.mjs` in its checked line `For the chain session:` (`autobuild/CHAIN_D.md` is not this track's to edit). |

## Round 1: step design

| # | Finding | Outcome |
| --- | --- | --- |
| S1 | A missing test file passes the count | Applied. `kpi-kinds`, `shapes` and `detect.node` are counted each on its own with fixed titles. |
| S2 | One missing protected path switches the whole protection off | Applied. Every step checks that the files protected later exist, and the steps depend on all earlier ones. The planner checked that every protected path exists at the start or is guaranteed by an earlier step. |
| S3 | As C14 | Applied. |
| S4 | A reviewer's change can pass without a new full verify | **Not applied** (coordinator): the review gate repeats the step's checks, no package imports this one, and TIMPKS10's and TIMPKS11's builders run the full verify after all earlier reviews. TIMPKS01 and TIMPKS09B keep the second run by their brief. |
| S5 | TIMPKS09 too large | Applied: TIMPKS09 and TIMPKS09B. |
| S6 | TIMPKS02 too large | Applied: TIMPKS02 and TIMPKS02B; the totals are asserted in 02B. |
| S7 | Minimums asserted only by the builder's own test | Applied. Fixed titles, and the gate counts `FIXTURES` with a one-liner. |
| S8 | Signature and surface tests can be missing | Applied. `signature:` (3) and `surface:` (2) are counted alone. |
| S9 | No step may add a fitting package | Applied. The five set-up files are open to TIMPKS03, 05, 06 and 07, for that purpose only. |
| S10 | TIMPKS11's brief contradicts itself | Applied. Its machine section says `STATUS: BLOCKED` and names `autobuild/kpi.json`. |
| S11 | `reference_cycle` always gives several issues | Applied. One issue for each object of the cycle and no other code. |
| S12 | "No figure worse" is not proven | Applied. The command prints a `READINGS` line; TIMPKS10's gate compares it with TIMPKS09B's report. More wrong fields always fail; fewer right ones pass only with the reviewer's line `Figures lowered:`. |
| S13 | TIMPKS09 cannot add a header that differs between the languages | Applied. The list is `test/language-differences.json`, open to TIMPKS09 for added lines. |
| S14 | K6 is logged under S081 | Applied. `K6_STEP=TIMPKS11`, and the gate looks for that row. |
| S15 | Two trivial tests satisfy `date-format.test.ts` | Applied. `accepts:` 34, `refuses:` 15. |

## Round 1: model, effort and cost

| # | Finding | Outcome |
| --- | --- | --- |
| K1 | A second full verify by every reviewer | Applied, with the two exceptions above. |
| K2 | TIMPKS11's gate runs the whole suite twice | Applied. The shards are gone. |
| K3 | TIMPKS11 orders verify first and last | Applied. The full verify is its last point. |
| K4 | Agents read the 65 kB plan file | Applied. Every brief gives the command that prints its own checks. |
| K5 | TIMPKS06 on sonnet | Applied: sonnet high, opus high review. Counted: 19 codes, 13 limits twice, 252 pairs, 34 and 15 patterns. |
| K6 | TIMPKS08 on sonnet | Applied: sonnet high, opus high review. Exact answers for each object of `goodPlan()`, and the gate runs 1,000 rows with its own seed. |
| K7 | 10,000 hand-written cells | Applied. A throwaway seeded script writes them; about 12 rows a table; `fixtures/show.ts` prints a reviewer's sample. |
| K8 | Matching rules on TIMPKS02's reading list | Applied, and the detection rules are off it too (C6). |
| K9 | The readings command as a step of its own | Applied as TIMPKS09B, sonnet medium, together with the generated tables. It keeps an opus medium review: no command shows whether generated tables mean something. |
| K10 | Tuning has no bound | Applied. Three rounds, then `STATUS: BLOCKED` with the misses by cause, without a verify. |
| K11 | No order of proof | Applied in every brief: own checks first, full verify last. |
| K12 | Checks that run twice in one gate | Applied. TIMPKS01 lost the four that `--only check` holds; the selftest run is TIMPKS11's builder's, the gate reads `docs/acceptance/suites.json`. |
| K13 | K6 measured three times | Applied. Once, by the builder. |
| K14 | TIMPKS10: `TZ=UTC`, repeated probes, review at medium | Applied but for one part. `TZ=UTC` is gone, the other two zones run only the date, transform and edge files, existing titles are listed before probing. **Not applied:** the review stays at high, because since C14 the reviewer changes rules, tests and fixtures without a guard; the finding assumed repairs guarded by protected tests. |
| K15 | Reading lists too long | Applied. Signatures instead of files in TIMPKS09, no dictionaries in TIMPKS10, one `grep` over the reports in TIMPKS11. |

## Changed by the planner in passing

- A `user` column that holds e-mail addresses expects its field (before: none), because H3 lets it be filled; else a right answer would count as wrong.
- TIMPKS10 has a tenth probe: small tables that a rule reads wrongly with nothing in `open`.

## Warnings of `node autobuild/ab.mjs validate`

None. TIMPKS02 and TIMPKS03 are close to the limit of 140 lines a brief.
