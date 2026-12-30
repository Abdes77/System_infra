STATUS: DONE

# TIMPVGS11 · Documents

## Done when

1. **The four documents have their sections, HOWTO its row: holds.** `git diff --numstat`, before this report was written:

   ```
   132	0	docs/ARCHITECTURE.md
   110	0	docs/BUILD_REPORT.md
   2	0	docs/DECISIONS.md
   1	0	docs/HOWTO.md
   13	0	docs/HUMAN_TODO.md
   ```

   `docs/ARCHITECTURE.md`: "Reading from Google (track TIMPVG)" and a new line that `replacer` is exported by `@erp/egress`.
   `docs/HUMAN_TODO.md`: 12.TIMPVG-3 to 12.TIMPVG-8, each with a `Confirm:` line. `docs/HOWTO.md`: the row
   `pnpm test:live intake-google`. `docs/BUILD_REPORT.md`: "Final build, track TIMPVG". Sentences were read against
   `connectors/types/google.ts`, the two sources and `google-sheets-cells.ts`. No fact is given as checked against Google.
2. **No line of another track is removed; no file outside this track's and TIMPV1's differs from main: holds.** The numstat
   above has 0 removed lines in every file. `git diff --name-only` against the merge base with `origin/main`, without the
   files under `autobuild/`, lists files of these two tracks and the shared files they add to.
3. **`node tools/verify.mjs --only check` exits 0: holds.** Exit 0, `verify: pnpm check ok in 101.8 s`, after the texts were
   placed. Tests ran beside it. No full `pnpm verify`, as the gate note says.

## Screens owed

Shown by the screens of TIMPVW (chain D's hand-over, order 79); the list of notices and texts is `autobuild/handoff/TIMPVG/NOTICES.md`.

- The field for 1 to 20 links to sheets (parameter `spreadsheets`), with help on sharing a sheet with the connected account and on saving an Excel file in Drive as a Google Sheet.
- Both platforms, Google Sheets and Google Contacts, in the picker of systems, with connect and remove; on removal, that the access at Google stays until the person takes it away in the Google Account.
- Words for `cursor_expired` of a sheet: "the sheet was changed while it was read", with the offer to read it again.
- Words for each notice code (`connectors:importNotices.<code>`), added up over the pages by code and column.
- The sentence before an import of a sheet starts, key `connectors:google_sheets.importNote`, and the texts of the notices.
- The names of the objects of contacts (`connectors:google_contacts.objects.contacts` and `.contact_groups`).

Deviations:

- `docs/ARCHITECTURE.md` names the failure codes and points to NOTICES.md and the catalog for the notices instead of repeating them.
- The K1 figure in the build report is from `pnpm kpi:k1 --gate` as the orchestrator ran it beside this step (`.tmp/m-k1.log`: 0 leaks,
  3831 cases, 0 failed); no row of it stood in `docs/KPI_LOG.md` when the texts were placed.
- `docs/KPI_LOG.md` has three K6 rows of TIMPVGS10 of 25 December (69.5, 95.5 and 89.1 ms); the build report gives all three.
- That `main` f4948a84c was merged after the full run, and that typecheck and lint exit 0 after it, is as the orchestrator
  told this step; typecheck and lint were not run here.

Skipped: the live check against Google (`docs/HUMAN_TODO.md`, 12.TIMPVG-5; `pnpm test:live intake-google`).

Rule 14: documents only, nothing searched for or copied.
