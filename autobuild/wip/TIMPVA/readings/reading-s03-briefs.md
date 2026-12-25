# Reading: airtable.ts of TIMPVAS03, and the briefs of TIMPVAS03b and TIMPVAS04

Read in /home/user/va-s03 at fcde3cdc8 plus its uncommitted files. Nothing there was changed. No test, type check, phase or server was run.
Snippets (pure functions, or the source with a made-up `ctx.call`): /tmp/claude-0/s/290077890994/scratchpad/rd/{a,b,c,c2,d}.mts, run with `nice pnpm exec tsx`.
PROVEN = the output of a snippet is given; PROVEN by reading = two texts compared, nothing run; SUSPECTED = follows from the code, not shown.
`S/` = packages/server/src/intake/sources/, `T/` = packages/server/test/intake/sources/. The connector here is the snapshot; the one in /home/user/System_infra
already tells a body `null` from no body (`readingRows`), so I do not list that.

## Part 1 · The source

### P1 · PROVEN · medium · a whole base is lost without a word when the pages of bases move
S/airtable.ts 139 to 163 and 188 to 189; the cursor's form in autobuild/steps/TIMPVAS03.md, "objects".
The page of bases is asked anew for each base of `left`, but `left` is from the first answer and `next` from the newest one. If a base of that page
is taken from the grant meanwhile, the first base of the next page moves up. It is not in `left`, and `next` begins after it.
```
bases A B C D E, two a page
plain                                  A B C D E, no notice
appA taken from the grant after page 1 A B D E,   no notice      <- appC lost
appN granted, listed first             A B C D E, base_gone 1    <- counted as gone, and listed all the same
```
It needs more than one page of bases (Airtable: over 1,000). If the vendor's order of bases is not stable, it happens without any change of the grant.
**Correction:** the cursor also carries `last`, the id of the last base of the page as first listed, only when the page had a `next`. If the page asked
again ends with another id: `cursor_expired`. TIMPVAS03's form becomes `{ n, at, left, last? }`; test line 229 (one page) stays as it is.
Test: `basesPerPage: 2`, take the first base away after page 1, expect `cursor_expired`.

### P2 · PROVEN · medium to high · one page can hold the worker for 7 s of CPU
S/airtable-cells.ts 50 (`JSON.stringify([code, column])` for each notice), 433 (`cleanText` of the label for each notice), and `sumNotices` (S/airtable.ts 238), which does the first again.
Input: 498 number fields with names of 8,000 characters (a schema of 4.0 MB, under the limit), 100 records, each cell `[{error},{state:'x'},'x']` (2.0 MB).
```
names of 8 characters      331 ms CPU
names of 8,000 characters  6,963 ms CPU      (one notice a cell: 2,218 ms)
```
All of it blocks the event loop of a worker other tenants share, page after page. The review of TIMPVAS03a measured short names only.
**Correction:** in `counter`, a map of maps (code, then column) in place of the JSON key; line 433 asks whether the label is empty without cleaning it
(`airtableFields` has cleaned it). Tried on a copy: 337 ms with the long names, the same 983 notices. Test: this input under H7's budget.

### P3 · PROVEN (the stop) · medium · one base that never answers well hides all bases after it
S/airtable.ts 185. Only 403, 404 and `too_large` are left out. A schema that always takes over 6 s, always gives 5xx or 422, or is `bad_answer` (one table id of
another form, nesting over 64 levels) ends the list, and each new try ends at the same base.
```
appB always 'unavailable'  -> [A], code unavailable at page 2       appB 'bad_answer' -> [A], code bad_answer at page 2
```
It is as the brief says ("any other of `import_tables` ends the question"), so the brief is what to change.
**Correction:** `bad_answer` and `refused` of one base's tables: leave it out and count it (`base_not_readable`; for no body too). `unavailable` must stay a
code, since it may pass: a line for TIMPVW in DECISIONS that a base may refuse for ever, and that what was listed before stays usable. Test lines 308 to 320 change with it.

### P4 · PROVEN (1,001 items on one page) · low · a base with over 1,000 tables ends the list
S/airtable.ts 174 to 182; run.ts `pagedOf` takes 1,000 items, so it is `bad_answer`, at the same place each time. Whether Airtable allows so many was not checked.
**Correction:** over `SOURCE_LIMITS.pageRows` tables: `count('base_too_large')`, no items.

### P5 · SUSPECTED · low to medium · "at most 2 calls a second per connection" is not what the runner does
S/airtable.ts 21 to 24, and TIMPVAS03 "Pace". `notBefore` stands in the `ReadState` of one object (run.ts, `readSlice`). Two objects of one connection read
side by side make 4 a second, three tables of one base 6, over Airtable's 5. After an object's last page nothing makes the next object wait.
**Correction:** write "for one object read at a time"; the line for TIMPVW says: one object of a connection at a time, and 500 ms between two of them.

### P6 · SUSPECTED · low · a cursor of `read` that is no offset is `refused`, not `cursor_expired`
S/airtable.ts 222 to 227. The connector's pattern throws `ConnectorInputError` → `invalid_input` (connectors/call.ts 560) → no status → `refused` (run.ts `codeOfCall`).
Input: a cursor of `objects` (it has braces) given to `read`. The caller is told to stop; `objects` answers `cursor_expired` for the same mistake.
**Correction:** before the call, `if (cursor !== null && !OFFSET.test(cursor)) return failed('cursor_expired');` (`OFFSET` is in the file). H3 of TIMPVAS04 meets this.

### P7 · PROVEN · low · twins go through without a word
Two tables with one id in one answer give two items with one key; one record twice on a page gives `ids: ['rec1','rec1']`. The runner does not look either.
**Correction:** none is needed if the caller stores by id; say so in the head for TIMPVW, or make a repeated id on one page `bad_answer`. H4 should pin what was chosen.

### P8 · PROVEN · low · 403 for every base looks like a finished, empty list
Five pages, no item, `ok`, `base_not_readable` 1 on each. The same comes of a sign-in without `schema.bases:read` for tables. As the brief wants it, but the line
for TIMPVW must say: no items and only `base_not_readable` is not "nothing to import".

### Read and found right
`n` ends lists whose offsets take turns; the text of the cursor is measured after it is written; `__proto__` in a cursor is refused (PROVEN: `cursor_expired`); a base in `left`
that is not listed is never asked for; an empty body after the first page; `size` is kept after `cursor_expired`; no text of the vendor or customer in a code or log line;
a value of another type after a field was changed is empty and counted.

### Tests that only seem to cover (T/airtable.test.ts)
- 265 "a base … listed no longer": `basesPerPage: 3`, one page, so P1 cannot show.
- 396 "a field goes or comes during the read": the field is gone from the first page on; no read has it on page 1 and not on page 2.
- 599 "a table that goes is not listed": `from: 1`, so it was never there. 611 is the same for `fields`.
- 419 the limit of notices: names of 4 characters, so P2 cannot show.
- 676 the pace: one object after another, never two at once (P5); that gap is the caller's.

## Part 2 · TIMPVAS03b

- **B1 · PROVEN by reading · high for the step (it cannot be done inside "Owns").** Line 29 allows one change in airtable.test.ts, but the test at 180 to 192 wants `airtable.files` to be
  undefined and says so in its title: red as soon as `files` exists. **Add to "Owns":** that test, and the head and line 41 of the file.
- **B2 · PROVEN by reading · low.** `{ ...airtableFake, files: undefined }` (line 29) stands nowhere. The file has `const { files: _files, ...fake } = airtableFake` (line 42), used by the kit (44), the
  token entry (789) and the small helpers. The gate's `grep 'files: *undefined'` can therefore never match and proves nothing (the kit's `lists-complete` does go red). **Name line 42; gate on `files: _files`.**
- **B3 · SUSPECTED · medium.** Line 40: a 422 on an offset at size 100 is `cursor_expired`, and at size 1 too. `cursor_expired` begins the **whole** list anew, all bases, with no size kept. One table whose offset always dies
  (H5) therefore hides the files of every table after it, for good; in `read` it is one object. **Correction:** at any size the same table again from its first page with half the size; at size 1 count `table_not_readable` and go on.
  That is at most 7 new starts for a table. `cursor_expired` stays for the offset of `import_bases` and a cursor that is not ours.
- **B4 · SUSPECTED · medium.** Timeouts are missing. The runner halves a `read` after two of them; `askSource` never does, and the source sees only `unavailable` without a status. 100 heavy records that take over 6 s stop the list there for ever.
  **Correction:** a `known gap:` line and one for TIMPVW, or: `unavailable` without a status on an `import_page` over size 1 is an empty page with half the size.
- **B5 · SUSPECTED · medium.** Nothing is said of an answer without a body. At stage 3 it would read as the end of the table, at stage 2 as a table without attachments: files lost without a word. **Add:** `bad_answer` everywhere but the first `import_bases`, as in `objects` and `read`.
- **B6 · PROVEN · low to medium.** "Nothing that is left out goes uncounted" is not true of `attachmentsOf` (airtable-cells.ts 471 to 473): `[{filename:'a.pdf',size:1}]` (no id) and a single object in place of a list both give `[]`, no count.
  **Correction:** the step counts them (`file_broken`), with a test.
- **B7 · PROVEN by P1 · medium.** The cursor `{ n, at, left, … }` has the fault of P1: a base whose files are lost. Same correction.
- **B8 · SUSPECTED · low.** "One record with more: the first 1,000": say "a page with one record", not "at size 1", else a last page of one record is halved 7 times and may meet a 422 on the way.
- **B9 · SUSPECTED · low.** "`offsets` (422 and 400 with an offset, at each stage)": stage 2 has no offset. Stages 1 and 3 only.
- **B10 · SUSPECTED · low.** `n` ends at 200,000 for all tables together. A table brought down to size 1 with 200,000 records ends the whole list with `bad_answer`. Say so in the known limits.
- **B11 · SUSPECTED · low.** The strict schema of the cursor needs a pattern for `fields`. `airtableFields` takes any id up to 200 characters without `:`; a narrower one (`^fld…`) would refuse our own cursor each time. Use the same rule.
- **B12 · low.** Line 43 asks for a sentence in the head that is there already (S/airtable.ts 24 to 27). What is missing is the cost of `files` (line 29 there names `objects` only).
- **True as written:** `cursorAfter(place, given, most)` and `placeIn` can be used as they are; run.ts 565 to 600; `LISTS` in the kit; a loop without a wait passes five a second in the fake; the kit needs no `deleteRow('files')`, since the list is not read by number.

## Part 2 · TIMPVAS04

- **C1 · PROVEN · medium.** H5 "a table that grows during the read" shows nothing with the fake as it is: an offset goes on in the list as it was at its first page (fakes/airtable.ts 770 to 789).
  Output: `{ pages: 4, read: 340, added: 600, addedSeen: 0 }`. **Say:** by a fault that gives new records and a new offset on every page; the end is `too_many_rows` at 250,000 rows, so begin from a state near it.
- **C2 · SUSPECTED · low.** H5 "an offset that always dies, as it may after a 429": `tooFast` refuses one run of requests in the whole world, so a second start is not refused and ends whole. **Say:** `offsetDies: 0.4` with `clockOfWaits` (the pace is 500 ms), or a fault that gives a 429 to the first request with an offset of each start.
- **C3 · SUSPECTED · low to medium.** H9 plants the token in offsets. The gate makes `[secret]` of it, which passes `OFFSET` and is sent back; the vendor refuses it. So such a read ends with `cursor_expired`, not whole. **Name the expected end.**
- **C4 · SUSPECTED · low.** H14 "no name … in a cursor, after every page of every question": the cursor of `read` is the vendor's own text, unchanged. Hold the row to `objects` and `files`, and write `read` down as a known limit.
- **C5 · SUSPECTED · low.** H3 "the place of `files` in `objects` and the other way round": in `read` it is `refused` today (P6). Name the code each question must give.
- **C6 · SUSPECTED · low.** H8 "a 403 at every stage, alone and for every base" names no expected end. It is `ok`, no items, `base_not_readable` for each (P8).
- **C7 · PROVEN by reading · low.** Line 32's ranges end too soon. In run.test.ts `tokenFor` begins at 1223 and the wrapped gate is at 1272, so "1156 to 1230" cuts the first and misses the second; in kit.ts `setEgressForTests` is at 713, not within "640 to 705". **Write 1219 to 1300 and 640 to 720.**
- **True as written:** the files of the hash line exist but the three later tests; the tools, `.tmp/verify/vitest.json` and the section of docs/THREAT_MODEL.md exist; the query names of H12.

**Attacks that are missing**
1. Bases that move between two pages while the list is read (P1, B7), for `objects` and `files`.
2. Long field names with a notice in every cell (P2): H7 has "100 records of 500 fields" but says nothing of names.
3. One base, or one table in `files`, that is always slow, 5xx, 422 or odd: do the others still come (P3, B3, B4)?
4. Over 1,000 tables in one base (P4).
5. The same record twice on a page and on two pages (P7); H4 has twins of tables and fields only.
6. A field that changes its type, or is deleted, between two pages of one read: empty and counted, or empty and not.
7. Two objects of one connection read at once against `perSecond: 5` (P5): `known gap:`.
8. An answer without a body at each stage of `files` (B5), and attachments without an id (B6).
