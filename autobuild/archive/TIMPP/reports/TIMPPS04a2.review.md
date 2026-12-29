# Review of TIMPPS04a2

One small gap in the README found and repaired. Makers, files, expected values and tests are right as built and were not changed.

1. **Low, README: a header from memory without its source.** The list marks `Person - Phone - Work` as `memory`, and TIMPP-DETAILS D2 wants the README to say so. It named the header beside `Person - Email - Work` with no source for either. It now says that the first is from memory and the second from the notes, marked [M]. No test, since only text changed.

## What was checked

- The diff against the brief, TIMPP-DETAILS A, B, D, E, G, the list `timpp-noted.json`, and the notes on both vendors.
- **The expected values against the real import.** A throwaway profile, made from the `to` of the fixture columns and removed again, went through `planExport`, `runExport` and `score` on the committed state, so after the last changed row the build report names. Recognised, rows and columns are 100 % for `hubspot-en` (57 columns), `hubspot-sv` (66) and `pipedrive-en` (47), with no miss. Limits and missing required fields are those the build report gives.
- Pipedrive: a won or lost sale keeps its stage in the cell and gets `won` or `lost`; the two organizations `Marlpit Cleaning` are rows 34 and 45 with one person each, as the README says; no link names a row whose name was emptied.
- The change of `crm-exports.test.ts`: the two rules of the brief and one more `broken:` case. The change from `nickname` to `star_sign` in an older case was needed, because `nickname` is now a field; the rule is the same.
- `files/hubspot-en` is unchanged, and every earlier expected value and issue is kept.
- Nothing copied, no secret, no screen. No frozen contract file changed.

After the README change all checks of the step were run and exit 0: typecheck, lint, check, the three test files with the counted titles, `timpp-noted.ts fixtures hubspot pipedrive`, the comparison of the expected values, `tsc`, the size and the file names. The full verify was not run, as TIMPP-DETAILS A says for reviewers.

## Decided on the fixture findings

- **A name of one word** stays out of the fixtures. The rule in `crm-exports.test.ts` that refuses such a row is outside the two rules this step may change, and the finding keeps no check from passing. The fixtures prove `name_part` for two to four words only.
- **`Activity - Due time` and `Activity - Location`** stay in the README only. They come from memory, the notes do not know them, and B4 binds a profile only to columns the notes know. In a real file they would be columns unknown to the profile.
- `Activity - Duration` as `scale` is right: hours and minutes of every type are not the seconds of a call.
