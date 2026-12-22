# Plan review of track TADT

Two critics read the plan of 21 December 2026 (completeness and architecture; step design, gates and cost). Each finding
below was applied on 22 December 2026; none was refused. The vendor facts were read again on TikTok's pages before they
went into a brief. Numbers missing from the B list (B1, B5, B17) were not sent for applying.

## Architecture

| Finding | Result |
| --- | --- |
| A1 removed objects vanish from reports and lists | Applied. TADTS10: `campaign_status`, `adgroup_status`, `ad_status` with `IN` `["STATUS_ALL"]` (doc 1751443975608321 confirms the default); level `account` has none, because a filter of another level is an error, and its note must say what the sum includes. TADTS05: `primary_status: 'STATUS_ALL'` on all six list paths, `getObject` and `findByMarker`; the pages of Smart+ campaigns and ads name no default, so their notes say so. Both in the gate |
| A2 40050 is `conflict` with outcome `unknown` | Applied: rule and test in TADTS03, error fixtures in TADTS06, 07, 13, gate cases in TADTS06 and 13, DECISIONS line |
| A3 paragraph on the red test of `main` | Removed from every brief |
| A4 TADTS13's gate needed all other steps | Applied: deleting `src/not-built.ts`, the empty `OPEN` and "28 of 28" are TADTS14's; TADTS02's sentence follows |
| A5 success of a creation | Applied in TADTS06, 07, 08 by one helper `sameAsSent`; gate cases for each field, a different bid included |
| A6 success of a transfer | Applied: account, Business Center and every named payee and remitter must match; seven doubtful answers in the gate; the line for the chain session on `accountOf` |
| A7 updates must return the asked value | Applied: present and equal, `SCHEDULE_START_END` for the end day; gate cases |
| A8 empty `data` of the ad group budget | Applied: `unknown`; WIRE_NOTES and DECISIONS. So `setBudget` on an ad group never answers success, only a read-back proves it |
| A9 automatic enhancements | Applied: `creative_auto_enhancement_strategy_list: []` always, in the gate; the page does not say outright that `[]` means none, so the note says it |
| A10 refusal codes | Applied: `day_invalid`, `amount_invalid`, `id_invalid`; and `marker_missing`, which A12 needs |
| A11 end not after the start, or already past | Applied by `runTimes` in both creates and in `setEndDay`; gate cases |
| A12 named exceptions; a name without its marker | Applied in TADTS07 and TADTS08 and their notes; all three creates refuse with `marker_missing` |
| A13 `fields` of `/advertiser/info/` | Applied in TADTS04, fixture and gate; people's data of the balance list appears nowhere |
| A14 lead task after an error | Applied: note, chain session line, fixture of an expired file; TADTS15 carries it into docs/ARCHITECTURE.md |
| A15 TADTS02 | Depends on TADTS01; writes nothing to docs/HUMAN_TODO.md |

## Design, gates, cost

| Finding | Result |
| --- | --- |
| B2 no Fable by escalation | `models` is haiku, sonnet, opus |
| B3 time-limit wording | Removed from briefs and checks; only `VERIFY-END exit 0` counts |
| B4 vitest's exit code | `vitest … && node …` |
| B6 test files of TADTS03 | All named under Owns, Done when and in the gate, `cursor.node.test.ts` included |
| B7 blank facts in the research document | Refused by the check; "Error codes" and "Corrections to the spec" must have a body |
| B8 stale verify record | Refused while no review report exists: the run's `startTime` against the newest file of the package |
| B9, B10 reviewers and the full verify | Reviewers run the package's tests and the three `--only` phases; TADTS15 runs the full verify on the final code |
| B11 comparing fixtures with the pages | Gone from TADTS02, 03, 03b, 15; three operations and changed fixtures in TADTS14. TADTS03's reviewer still compares the error and currency tables, which are vendor facts |
| B12 frozen test files | `leadHook`'s form is built in TADTS03b; conformance, support and account tests are in `protect` from TADTS04 on; `OPEN` stays in test/open.ts |
| B13 lists of test files | TADTS14 and 15 require every test file of TADTS02 to 13 and eight named files in test/harden/ |
| B14 behaviour in the gate | Added for TADTS05 and TADTS10, also for TADTS04, 06, 07, 08, 09, 13 |
| B15 split of TADTS03 | TADTS03b has `accountOf`, the fixture form and the conformance test, with the independent review and the Fable line |
| B16 reading and order | objects.ts gone from TADTS10; TADTS05 depends on TADTS04 |
| B18 TADTS11b | Built by sonnet at high, review unchanged |
| B19 K6 once | The gate measures it, only before the review; the builder reads an existing row, the reviewer puts the reading into the report |

## Warnings of the plan check, answered

- Briefs over 140 lines (TADTS05 to 09, 12, 13): about 60 lines of each are the shared blocks on reading TikTok's pages,
  the track's rules and the verify run, repeated so that each builder has them; the steps themselves are one operation family.

## How the checks were tried

Every check command parses. The behaviour checks were run in a scratch folder against a small stand-in of the package: all
passed there, and each of 31 deliberate mistakes was caught. The verify check was run on a real report of this machine
(good, stale, red, missing file), the vitest check on `packages/stock`.
