# Review of TIMPVNS10 · Documents

Nothing serious. The terms line is right and needed no change. Eight sentences elsewhere said more than, or something other than, the code or its sources; all are corrected in `docs/ARCHITECTURE.md` and `docs/HUMAN_TODO.md`, inside the track's own sections. No code, test, protected path or frozen contract file was changed, and nothing was sent to Notion.

## Found and changed

1. **Medium, a guess given as a fact.** ARCHITECTURE "Changes" said that a change of a formula, a rollup or the other side of a relation moves no time of the row. The only source is `docs/design/part-40-vendors/notion.md` line 248, marked as memory ("may not move"). It now says "probably", and the question stands in TIMPVN-4, where it was missing.
2. **Medium, when a missing table is announced.** "Most of these give `list_may_be_short` or `too_many_tables`" is wrong for the most usual cause: a table that was not shared, and that no database or page names, gives no notice at all (`notion-lists.ts`). Reworded.
3. **Low, a guess given as a fact.** "Notion cuts a list at 100 (text pieces, options, file names)": only the schema's maximum is known (TIMPVNS02b). Now called a guess, and TIMPVN-4 asks for options and files too.
4. **Low, `column_missing`** was explained with "renamed away". Columns are found by id, so a new name does no harm; and the notice counts rows.
5. **Low, `value_not_read` and `date_not_read`** were said to mean an empty cell. A file named by its address, or the end of a date, is left out while the rest of the value stays.
6. **Low, the search for tables**: a search that fits on one page of results is not repeated; "10 pages" now says pages of results.
7. **Low, labels**: the end of the id that tells equal labels apart was not named.
8. **Low, two limits from earlier reviews were missing**: a list over 100 values can hold values of both states (TIMPVNS07), and a person can come twice, so TIMPVW matches people by id (TIMPVNS06b).

## Checked, no change

- **TIMPVN-1** against the words quoted in the brief: 3.1(l), (c), (h) and (g) word for word, address, both dates, who read them and where. It is plain, promises nothing, is first and unticked, says that the token entry must not be switched on, and leaves the file import free. `Answer:` stands on its own line, indented by two spaces, and the live test's own reading of the item finds it empty, so locked.
- TIMPVN-2 to TIMPVN-5 against the vendor note (section 6, point 8), the live test and `docs/HUMAN_TODO.md` 12.TIMP-1.
- ARCHITECTURE against the six source files: requests, limits, window rule, groups, cut values, every notice and code, and the known limits of TIMPVNS08 and its review.
- BUILD_REPORT against the reports, the hand-over file and `docs/KPI_LOG.md`: runs, counts, readings, and the 0.42 kB of the shell told openly. HOWTO row against `tools/test/live.mjs` and the three locks.
- The head of `connectors/types/notion.ts` is right about the terms.
- Nothing copied, so no row in `THIRD_PARTY.md`.

## Commands, after the last change to the documents

All eleven checks of the step in `autobuild/plan.json`, each exit 0. Among them the live test with `INTAKE_NOTION_TOKEN=none` (stops at the terms; 2 passed, 1 skipped), no line of another track removed, no file outside the track, and `node tools/verify.mjs --only check`. The full `pnpm verify` was not run, as the gate note says.
