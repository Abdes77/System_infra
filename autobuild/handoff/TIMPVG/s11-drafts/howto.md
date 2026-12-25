In docs/HOWTO.md, table "Commands", directly under the row that starts "| `pnpm test:live intake-pipedrive` |", add:

| `pnpm test:live intake-google` | reads a test sheet and the address book of one Google account with `INTAKE_GOOGLE_ACCESS_TOKEN` (scopes `spreadsheets.readonly` and `contacts.readonly`, lives one hour) and `INTAKE_GOOGLE_SPREADSHEET` (the sheet's link), writes nothing and prints counts, lengths, statuses and codes only; each part is skipped without its variables (`docs/HUMAN_TODO.md`, 12.TIMPVG-5) |
