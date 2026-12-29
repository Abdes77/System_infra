# TADBS10 · Figures and the places file

## Outcome

The server can ask for daily figures at five levels, wait for them and read the zipped file. Wrong or
missing figures would let spending run on, so a file that does not fit is an error, never fewer rows. The same reading of packed files
gives the ids of places from Microsoft's own file.

## Read

- autobuild/SPEC.md: Q41.814 (`placesFileUrl`, `placesFile`), Q41.816 to Q41.818, "Decisions taken by default"
- docs/research/advertising-wire-microsoft.md: the headings of these five operations, "Open points", "Corrections to the spec"
- packages/ads-wire-microsoft/src/wire.ts; the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- packages/ads-wire-microsoft/src/{request,errors,money,time-zones,languages,note}.ts (use them; write no second one)
- packages/ads-wire-microsoft/test/fixtures.ts and the folders of these operations in test/fixtures
- Microsoft's page of an operation only where these leave a gap

## Owns

- packages/ads-wire-microsoft/src/{report,report-file,places-file,unpack}.ts, src/vendor/countries.json,
  test/{report,report-file,places-file}.test.ts
- a correction of a fixture of these operations, with its row

## Do not change

- `packages/ads-wire-microsoft/src/wire.ts`, `test/wire.test.ts`, `test/imports.test.ts`: the
  contract and the proof that the package stays pure
- the shared lists (`tools/checks/**`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`): TADBS02 added this track's lines, and nothing else may change there
- the root configuration, `tools/verify.mjs`, `tools/accept`, `autobuild/checks`, `autobuild/specs`,
  `docs/design`, `docs/plan`, `docs/contracts`, `docs/REQUIREMENTS.md`: they judge or rule this track

## Interfaces

- `report.ts`: `submitReport`, `pollReport`, `downloadReport`. `report-file.ts`: `readReportFile(bytes, ctx,
  input): WireAnswer<WireFigure[]>`. `unpack.ts`: `unzipSingle(bytes, max)`, `gunzipLimited(bytes,
  max)`. `places-file.ts`: `placesFileUrl` takes `{ language: 'en' }` and gives `{ url; modified }`; `placesFile`
  takes `{ url; country: string | null; text: string | null }` and gives `{ id; label; kind; country }[]`.
  Both are side operations: `WireOperation`s that obey 14.1; export their types.
- `REPORT_NOTES: Record<string, WireNote>` in the same file as the operations (type from
  `src/note.ts`): `page`, `read`, `confirmed` and `note`, which says what is not sent, what is refused and what a
  caller must know. TADBS12b joins them. `PLACES_NOTES` likewise.

Settled (do it so):

- One reader for both files: `csv-parse/browser/esm/sync`, by column **name**, unpacked with `fflate`; the
  limit of 64 MiB is checked **while** unpacking, never by the size the file claims.
- The places file is **GZip**, not zip (Microsoft's page): `placesFileUrl` asks for `Version` `"2.0"`, `LanguageLocale` `"en"` (the country is read from English names) and `GZip`. The first two bytes
  tell (`1f 8b`): a file that is not packed is read as it is. Only rows with the `Status` `Active` are given. The size of the file and its host stand on no page: the limits stay, and a file that is cut off or
  too large is `places_unreadable` or `places_too_large`, class `unknown`; the note says that both are unconfirmed.
- **There is no country column.** `country` is the code of the last part of `Bing Display Name` (between bars) in `src/vendor/countries.json`, name to code, made
  from the table "Country Codes" (227 rows) of the page `guides/geographical-location-codes`. No such name: `country: ''`, and the row is given out under every `country` asked for, never
  dropped in silence. Microsoft advises against reading the name in this way (note): it serves the search box, the id decides. `label` is the name with `, ` in place of each bar; `text` is looked for in it without regard
  to case; `kind` is `Location Type` unchanged. An unknown column is ignored; a missing one or a row without a usable id: `places_unreadable`.
- The address is checked by `downloadRequest` (TADBS04) and by nothing else. No page names the host; the list stays closed, so a new one shows as `unexpected_host` (note).
- **Columns, at all five levels:** `TimePeriod`, `AccountId`, the id of the level (only once for `account`), `Spend`, `Impressions`, `Clicks`, `ConversionsQualified`, `Revenue`. `TimePeriod` must be there, or
  Microsoft gives one sum in place of days. **Never `Conversions`**, not as a fallback either: it has been 0 since 2022 and would look like "no leads". A file without a column asked for is `report_unreadable`. The note says that
  `ConversionsQualified` is not open to every account yet, and that what such an account gets is unconfirmed.
- **Numbers.** Digits with or without commas between thousands (`1,234.50`), in every column. An empty text or `--` is 0 for `Impressions`, `Clicks`, `ConversionsQualified` and `Revenue`; **in `Spend` it makes
  the file `report_unreadable`**: spending that was not read must not look like none. Anything else, a sign too, is `report_unreadable`.
- **Whose day.** `ReportTimeZone` is `toVendorZone(ctx.timeZone, 'report')`; it only settles what "today" is. Whether a row is a day in UTC or in the campaign's zone is unconfirmed: the pages disagree. The wire
  gives the day as it stands and shifts nothing. The note says so, and that a daily limit is not to be judged by one row alone near midnight but by two days together.
- No rows is `ok` with `[]`; an empty body with status 200 is not: `report_unreadable`. An answer that is not 2xx from the download
  host is not Microsoft Advertising's JSON: classify by status only (403, 404 and 410: `notFound`, code
  `link_expired`, because the link works 5 minutes; 408, 429 and 5xx `transient`; all others `unknown`; code `http_<status>`). The same for the places file.
- `done` with `downloadUrl: null` means no rows: `Success` with an address that is `null`, missing or empty. Poll's `Error` is `failed`, not a `WireError`; a word that is not known is `unreadable`.
- Spending keeps the sum exact: rows are added in minor units. `leads` is rounded half up **after** adding
  up. An amount that cannot be read makes the whole file `report_unreadable`, unlike a budget.
- `level: 'account'` uses the account's id as `id`. `reportId` over 40 characters: in `pollReport`'s input
  it is refused; in `submitReport`'s answer it is class `unknown`.
- `maxResponseBytes` for the download is 8,388,608 (design 14.1's most). `from` after `to` is refused.

## Rules

- **Fixtures are the specification**, written from Microsoft's pages by another agent. Make the code
  meet them. If a fixture contradicts the page it names, the contract or this brief, correct that
  fixture and add a row to `test/fixtures/CORRECTIONS.md`:
  `| `<operation>/<file>.json` | TADBS10 | <page address, or "contract", or "repository rule"> | <what it says> |`.
  The gate refuses a changed fixture without its row, and the reviewer opens the page of every row.
  Never bend a fixture to the code. New fixtures need no row.
- **A fault in an earlier file of `src`** is repaired there, with a test in that file's test, and named
  under "Deviations". Never work around it and never write a second copy.
- **Pure code.** Under `src`: no clock, no random value, no `fetch`, no Node built-in, no `@erp`
  import, no `Buffer` or `process`; time comes from `ctx.now`. JSON is imported
  `with { type: 'json' }`. A word the `no-crm-code` check refuses (Microsoft's "Company",
  "Contact") stands in `src/vendor/words.json`; the check is never changed.
- **The contract.** `src/wire.ts` is `autobuild/specs/part-41/wire.ts.txt` byte for byte and is
  never edited. Where the spec and design 14.1/14.2 disagree, the design wins; what this brief
  settles stands. If the contract itself cannot be met, report `STATUS: BLOCKED` and say why.
- **A refusal** (an input Microsoft or this contract does not allow) is
  `refuse(code, field, message)` of `src/request.ts`: a `TypeError` whose `cause` is a `WireError`
  (class `invalid`, outcome `not_applied`). An input that is allowed but only partly sent is never
  refused; it is named in the operation's note. `parse` never throws.
- **No call to an advertising platform**, no account, no app, no real credential, no sandbox token.
  Microsoft's documentation may be read, one page at a time and only its REST part:
  `curl -s "https://learn.microsoft.com/en-us/advertising/<path>?view=bingads-13&accept=text/markdown" -o <scratch>/<name>.md`,
  then `sed -n '/zone pivot="rest"/,/zone-end/p'` or `grep -n`. The scratch folder is `.tmp/ms/`. Test values are invented: ids like `9000000101`, addresses under
  `example.com`, telephone numbers from the 555-0100 to 555-0199 range.
- **Existing code first** (builder rule 14): an installed package, then npm, then GitHub; licences
  MIT, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL only; a copied file gets its row in
  `THIRD_PARTY.md`; nothing from n8n or a project of `docs/SPEC.md` section 4; no vendor SDK. The
  report says under `Rule 14:` what was used.
- **No screen, no migration, no procedure, no feature key, no Fable, no commit.** Files outside
  "Owns" are other tracks' ground.
- A choice you had to make gets one line: `printf '%s\n' '- TADBS10: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** you did not see this work being made. Run the package's tests, the three
`verify.mjs --only` phases and the checks below; the full `pnpm verify` belongs to the builder and
to TADBS14b (after a repair in `src` say so in your report). Leave the report line `Verify: exit 0` as it is. Look hardest at: rows lost without an error, a day in the wrong zone, unpacking without a limit.

## Done when

- `runFixtures` passes for every operation of this step, with `accountOf`
- a file of 65 MiB of zeros packed small is refused, and the test counts the bytes given out before the
  stop: at most the limit and one chunk (no clock in the test); a file cut at every tenth byte never
  throws
- `node autobuild/checks/tadb-checks.mjs tests …` (this step's files), `fixtures …`, `changed`, `wire` and `scope` pass;
  the report has `Rule 14:`
- the report has the line `Verify: exit 0` ("Full verify" below)

The orchestrator then runs the commands of this list again, with `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and `node autobuild/checks/tadb-checks.mjs scope`.

## Full verify

Once, after everything above passes (`CLAUDE.md`): `pg_ctlcluster 16 main start`, then in the background
`(pnpm verify > .tmp/v.log 2>&1; echo "exit $?" >> .tmp/v.log) & echo $!`. Wait only with `timeout 590 tail
--pid=<pid> -f /dev/null`, repeated until it ends (about 20 minutes; set no limit of your own), then
`tail -n 5 .tmp/v.log`; search the log with `grep`, never print it whole. Only a run that exited 0 gives the
report line `Verify: exit 0`, on its own, and `Verify time: <n> s`; name every earlier red run too.
If only tests outside this package fail, repair nothing: run those files alone, then verify again.
Known: `packages/server/test/limits/import-start.test.ts` can fail 9 of 9 with 404 NOT_FOUND on a fresh
test database (a fault of `main`, pull request 103); run verify again on the same database. After
three red runs of that kind report `STATUS: BLOCKED` with the names.

## Out of scope

- Search terms, hourly figures; results (TADBS11).
