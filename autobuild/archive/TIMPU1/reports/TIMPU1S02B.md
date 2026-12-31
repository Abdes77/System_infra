STATUS: DONE

The 24 documents of group `text` stand in `packages/intake-docs/documents/` (data, files, expected), made by the script of TIMPU1S02a with three new parts: `tools/documents/marks.mjs` (values marked where they stand in the text), `flow.mjs` (their places in a PDF), `mail.mjs` (e-mails and pasted text).

## Done when

1. `node packages/intake-docs/tools/make-documents.mjs --check` exits 0; counts; `clean` and `borders` unchanged; size: **holds**.
   - `make-documents: 36 documents as committed`, exit 0.
   - Counts (tested): 12 English, 8 Swedish, 2 German, 2 Arabic; 10 PDF (`text-04`, `-07`, `-10` by LibreOffice), 5 Word, 5 e-mail, 4 pasted (2 text, 2 HTML); without rows: `text-05`, `-19`, `-24`.
   - All 36 were made again by the changed script; `git status` shows no change under `clean-*` or `borders/`.
   - Files of `clean` and `text` together: 985,964 bytes of 3,000,000.
2. `documents.test.ts` covers the group: **holds**. 147 tests pass, the file runs in under 1 s. The checks of TIMPU1S02a run over the group. New: every value outside a PDF is looked up at its place in text decoded by the test itself (`postal-mime`, `fflate`, `htmlparser2`), and the cases of the brief are tested. Values in a PDF are checked by the script, not by this test: it lays the whole text of the data beside the whole text of the print, letter by letter, and stops on any difference.
3. Looked at: **holds**. Every PDF as a picture: nothing cut, overlapping or empty. Boxes drawn over the first page of `text-01`, `-03`, `-08`, `-10`: each holds its value. This showed wrong boxes in the Chromium files (letter widths taken from the wrong font); repaired in `flow.mjs`, all documents made again, the four drawn again. The Word files were looked at as printed by LibreOffice; the pasted files and e-mails as text, of the longer or encoded e-mails the first part of the file and the content in the data.
4. Commands of the gate note: **holds**. `guard`: `nothing out of bounds`; `docs`: `34 documents`; `tests`: exit 0, `Test time: 0.5 s of 100 s for 4 files`; `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each. After those three only `docs/DECISIONS.md` got one more line. `report` is run on this file as the gate note asks.

The cases of the brief:
- Two columns of prose: `text-03` (heading over both), `text-08` (none over them).
- Price lists and menus whose section headings are the category: `text-01`, `-02`, `-06`, `-09`, `-11`, `-13`, `-15`, `-21`, `-23`; in `text-07` the heading is the day.
- A price or telephone number in a sentence: `text-01`, `-03`, `-08`, `-09`, `-10`, `-12`, `-16`, `-18`. Values of a row on different lines: `text-04`, `-14`, `-22`. Values that repeat: `text-02`, `-04`, `-07`, among others.
- E-mails: `text-17` (table in HTML), `text-18` (attachment), `text-20` (plain and HTML). Numbers that are no values: `text-10`, `text-16`.

No full `pnpm verify`: nothing changed outside `packages/intake-docs`, `docs/` and this report. `autobuild/state.json` was already changed when the step began.

Rule 14: only the installed packages were looked at, for writing e-mails; the npm registry was not searched. `nodemailer` (MIT-0) is installed, but only for `packages/server`: using it needs a new dependency and a changed lockfile, and its composer labels text bodies UTF-8 while `text-19` is ISO-8859-1. So `mail.mjs` is a small writer of our own. Used: `fflate`, `pdfjs-dist`, `postal-mime`, `htmlparser2`, `file-type`. Nothing copied, no new row in `THIRD_PARTY.md`.

Deviations:
- Rows are not written out as rows in the data files: the values are marked in the text and the rows come from the marks.
- A value wrapped in the middle of a paragraph of a PDF has a box that also holds neighbouring words, since a `Place` has one box. TIMPU1S03, KIMP33 and any comparison of boxes should expect that.
- Both Arabic documents are no PDF; the only Arabic PDF is `clean-06`.

For later steps: places outside a PDF count lines without the blank ones, the subject of an e-mail being line 1 (docs/DECISIONS.md). TIMPU1S04 to S06 must number lines the same way before these places can be compared with theirs.

Skipped: none.
