# Review of TIMPVGS01

Seven problems found, all in the step's report (`autobuild/reports/TIMPVGS01.md`) or its line in `docs/DECISIONS.md`; all corrected there. No code changed, no frozen contract file changed.

## Found and changed

1. **Medium: a needed plan change stood only under "Not confirmed".** `import_heads` asks only `sheetId` of `properties`, so for tab 0 `properties` can be `{}` or missing. The orchestrator corrects the briefs only from "Plan changes needed". Added as change 2 (TIMPVGS04 line 79).
2. **Medium: the brief of the Sheets fake contradicts the fact "values 0 left out".** TIMPVGS02 does not leave out `sheetId` 0, although `Kunder` is tab 0, so no test would show that a missing `sheetId` is read as 0. It also does not say that with `ranges` only the asked tabs come. Added as change 1 (TIMPVGS02 lines 47 to 49).
3. **Medium: "Values 0 left out" could be read as covering cells.** A fake built so would turn a cell with 0 or FALSE into an empty one. Added a row (origin `memory`) that 0 and false are written in `effectiveValue`, and what happens if that is wrong under "Not confirmed" 4.
4. **Low: plan change for TIMPVGS07 line 54 was unclear.** "The failure `refused` of that link" fits no notice in the brief. It now says that a 400 of `import_heads` is returned as it is, like the other codes. The date rule for TIMPVGS06 line 72 now says "after rounding".
5. **Low: wrong origins.** 429 `RESOURCE_EXHAUSTED` with `RATE_LIMIT_EXCEEDED`, and the group types with `myContacts` and `starred`, are marked [S] in the note, so `note`, not `memory`. The system groups are now two rows. The rule on matching parameters is stated by the types for `connections.list` only; the row says so.
6. **Low: a false deviation.** The report said three facts go beyond the two notes; all three are in the Contacts note, marked [S]. Replaced.
7. **Low: wrong package dates.** npm shows the last release of `ssf` in 2020 and of `excel-column-name` in 2019, not 2022. Corrected in the report and in the decisions line. The choice stands.

Also added: a row for "does a revoke end the whole grant", which stood only under "Not confirmed". The plan changes are renumbered 1 to 7.

## Checked

- Facts against the two vendor notes and the types of `@googleapis/sheets` 18.3.0 and `@googleapis/people` 12.0.1, unpacked in the scratch folder.
- The functions named under "What exists" are in the repository, except that the kit's OAuth sign-in was not read closely. `kit.ts` has no `fixedFields`.
- `zonedInstant` was run: it throws for the two dates named, works at 0001-01-02 and 9999-12-30, and does not know `GMT-07:00`.
- Each plan change against the line it names. All five headings are there, every fact row has one of the three origins, and no sentence says Google was asked.
- `node tools/verify.mjs --only check`: exit 0 after the last change to the report and the decisions. The full `pnpm verify` was not run: the brief's gate note asks the reviewer for the check only, and no code changed.
