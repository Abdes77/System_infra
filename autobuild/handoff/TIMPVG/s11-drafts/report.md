# TIMPVGS11 · Documents

## Done when

1. **The four documents have their sections, HOWTO its row.** `docs/ARCHITECTURE.md`: "Reading from Google (track TIMPVG)" and
   `replacer` in the exports of `@erp/egress`. `docs/HUMAN_TODO.md`: 12.TIMPVG-3 to 12.TIMPVG-8, each with a `Confirm:` line.
   `docs/HOWTO.md`: the row `pnpm test:live intake-google`. `docs/BUILD_REPORT.md`: "Final build, track TIMPVG". Sentences were
   read against `connectors/types/google.ts`, the two sources and `google-sheets-cells.ts`. No fact is given as checked against
   Google.
2. **No line of another track is removed; no file outside this track's and TIMPV1's differs from main.** The one changed
   sentence is the list of exports of `@erp/egress`; everything else is added lines.
3. **`node tools/verify.mjs --only check`:** <<CHECK RESULT>>

## Screens owed

Shown by the screens of TIMPVW (chain D's hand-over, order 79); the list of notices and texts is `autobuild/handoff/TIMPVG/NOTICES.md`.

- The field for 1 to 20 links to sheets (parameter `spreadsheets`), with help on sharing a sheet with the connected account and on saving an Excel file in Drive as a Google Sheet.
- Both platforms, Google Sheets and Google Contacts, in the picker of systems, with connect and remove; on removal, that the access at Google stays until the person takes it away in the Google Account.
- Words for `cursor_expired` of a sheet: "the sheet was changed while it was read", with the offer to read it again.
- Words for each notice code (`connectors:importNotices.<code>`), added up over the pages by code and column.
- The sentence before an import of a sheet starts, key `connectors:google_sheets.importNote`, and the texts of the notices.
- The names of the objects of contacts (`connectors:google_contacts.objects.contacts` and `.contact_groups`).

Deviations: none. `docs/ARCHITECTURE.md` points to NOTICES.md for the notices instead of repeating them.

Skipped: the live check against Google (`docs/HUMAN_TODO.md`, 12.TIMPVG-5; `pnpm test:live intake-google`).

Rule 14: documents only, nothing searched for or copied.
