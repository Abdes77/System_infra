STATUS: DONE

# TIMPVJS10 · Documents

Added: `## Reading from Jobber (track TIMPVJ)` in `docs/ARCHITECTURE.md`; the paragraph `**Jobber (track TIMPVJ).**` in `docs/THREAT_MODEL.md`; 12.TIMPVJ-1 to 12.TIMPVJ-7 in `docs/HUMAN_TODO.md`; one row in `docs/HOWTO.md`; `## Final build, track TIMPVJ` in `docs/BUILD_REPORT.md`; eight lines (TIMPVJ-P1, P3, P4, P5, P6, P8, P14, P15) in `autobuild/FINDINGS.md`; two lines in `docs/DECISIONS.md`. Nothing was checked against Jobber.

## Screens owed

None of them may be offered before the terms allow it; the upload of an export file stays the first way (board order 507). The spec of TIMPVW (`autobuild/specs/TIMPVW/SPEC.md`) builds no screen.

- Jobber in the picker of platforms. TIMPVW gives the procedure (`intake.sources.list`); nobody builds the screen.
- The sign-in at Jobber and "sign in again". The procedure `connections.oauth.start` exists, the page of connections shows nothing of OAuth; TIMPVW lists "sign in again" as a screen for later; nobody builds it.
- The list of Jobber's objects with the person's choice (Jobber gives no counts). TIMPVW gives `intake.sources.objects`; nobody builds the screen.
- The words for `not_allowed`: which scope is missing on the app, or that one record is hidden. TIMPVW hands on the code only; nobody covers the words.
- The words and the progress for a long wait (a large account can take hours) and for a stopped run. TIMPVW gives the state and code (`projects.get`); nobody builds the screen.
- The notices of a read, with the sentences below. TIMPVW puts them into the catalog; nobody builds the screen.
- Removing a connection: a line that the app has to be disconnected at Jobber too. Nobody covers it.

## Notices

- `currency_unknown`: Jobber does not say which currency these amounts are in.
- `list_cut`: Some lists (tags, assigned people or jobs) are longer than what was read, or hold entries that could not be read.
- `value_not_read`: Some values came in a form we could not read, and their cells are empty.
- `unknown_choice`: Some choices are not among the ones we know; they are kept as Jobber wrote them.
- `notes_not_read`: Up to this many notes on these records were not read; Jobber may show one note on several records, client notes that were read included.
- `lines_not_read`: This many lines of jobs, invoices or visits were not read.
- `custom_value_unplaced`: Some custom field values could not be put into one column with certainty.
- `custom_value_not_read`: Some custom field values could not be read, links among them.
- `custom_value_unsure`: Some custom field values may be in the wrong column, because Jobber has more custom fields than we can keep.
- `too_many_fields`: There are more fields than we can keep; the rest were left out.
- `assigned_users_unseen`: No visit here names anyone; the app at Jobber may lack the right to see users.
- `custom_fields_hidden`: The custom fields of users could not be looked at.
- `custom_fields_not_read`: The custom fields of users are not read; this is how many there are.
- `rows_fewer`: Rows may be missing, because they were deleted during the read or passed over; a new full read settles it.
- `rows_moved`: The list moved while it was read, so a row may be missing until it is read again; a new full read settles it.
- `row_repeated`: Jobber sent some rows twice; each is kept once.
- `order_unsure`: Jobber did not sort the jobs as asked, so changed jobs may be missing; a new full read settles it.
- `parent_gone`: A quote or client could not be found any more while its lines or notes were read; it may be deleted or hidden.
- `parent_cut`: One line or note was too large to fetch, so the rest of that list was left out.
- `version_old`: Jobber answered with another version of its interface than the one we asked for.

## Left out

- The salesperson of a quote and the order of quote lines: not counted.
- Lines of requests; notes of properties and users: not counted.
- Notes of requests, quotes, jobs, invoices and visits: `notes_not_read` (an upper bound).
- Lines of jobs, invoices and visits: `lines_not_read`.
- Form answers and the assessment of a request: not counted.
- Contacts and the tax rate of a property: not counted.
- Payments of an invoice (their total is a column): not counted.
- Further people of a client: not counted.
- The author and last editor of a note, whether it is pinned, and its attachments: not counted.
- Custom fields of team members: `custom_fields_not_read`, or `custom_fields_hidden`.
- Custom values of kind LINK: `custom_value_not_read`.
- Tags beyond 20, assigned users and jobs of an invoice beyond 10: `list_cut`.
- Tasks, events, products, tax rates and files: not counted.
- When a user was created, and when a quote changed state: not counted.
- Archived rows and leads, if the lists leave them out; users of a third state: not counted.

## Done when

- Documents have their sections, THREAT_MODEL its paragraph, HOWTO its row: `node autobuild/steps/timpvj-checks.mjs documents` (run after this report was written, the named exception to rule 13).
- The terms line with address, date and four answers is the first of the track; the report has its three lists: the same command.
- No line of another track removed, no file outside this track differs from main: the same command and `node autobuild/steps/timpvj-checks.mjs outside`.
- `node tools/verify.mjs --only check`: run after this report was written. No full `pnpm verify` (gate note).

Deviations: the THREAT_MODEL paragraph also names the untrusted text of cells (asked for by the report of TIMPVJS04). The notices list adds `too_many_fields`, which the shared step that joins the field pages gives. The brief's "tests red on main too": none is known; two tests outside the track failed once and were not tried on main (build report).

Skipped: none in this step (documents only). The live check of the track is `docs/HUMAN_TODO.md`, 12.TIMPVJ-6.
