STATUS: DONE

`readDocument` reads PDFs. `packages/intake-docs/src/pdf/`: `columns.ts` puts the runs of a page in rows and in reading order (`LINE_RULES`, `readingOrder`); `lines.ts` makes the lines (`pageLines`: runs, text, box, role, no numbers); `resume.ts` checks what comes back (`PdfRest`, `restOf`); `read-pdf.ts` reads up to `pagesPerCall` pages and sends each page's parts and state. One entry in `src/core.ts`.

Done when:

1. `pdf-lines.test.ts`. Command: `pnpm test packages/intake-docs/test/pdf-lines.test.ts`. Output: `34 tests`, all passed, 2.3 to 3.0 s run alone; 3.8 to 4.4 s when all 14 files of the package run at once on this machine.
   - Order, roles, boxes: two and three columns, a heading over all or some of them, 4 lines side by side (no split; 5 are split), right-to-left page, mixed directions, raised and lowered text, a table that stays rows.
   - A document of 27 pages (two columns, a page that cannot be read, a picture page, hidden text, an empty page) read in calls of 1, 2, 25 and 27 pages gives equal pages, lines, numbers and notices. Cut by `maxChars` it is equal in calls of 9 and of 27.
   - Through `readDocument` with real processes: a page that holds the process is `page_unread` and the page after it is read, in calls of 25 and of 1; a `maxMs` of 2 s gives the pages read and a `resume` that goes on without a gap.
   - An aborted signal gives `time`.
2. Values in the made-up PDFs. Test "have every value in one line, or wrapped in two neighbours, whose box holds it": over 1,500 values of the groups `clean` and `text` and the border documents, no fault. Tables are included, not only the PDFs without them.
3. `encrypted`, `corrupt`, `empty`, `too_many_pages` out of `readDocument`: test "encrypted, corrupt, empty, too_many_pages; pages that cannot be read; a wrong state". Passed.
4. `Speed lines: 0.38 ms a page` (0.3 to 0.6 with nothing beside it, up to 3.3 when all test files run at once). This is making the lines alone, without reading the page.
5. Commands of the gate note, each exit 0:
   - `timpu1-checks.mjs guard TIMPU1S07B`: `nothing out of bounds`
   - `timpu1-checks.mjs tests TIMPU1S07B`: `Test time: 28.8 s of 100 s for 14 files`
   - `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok`
   - `timpu1-checks.mjs report TIMPU1S07B`: run after this file was written

Verify: exit 0 in 1585.5 s

1,482 test files passed and 26 were skipped, none of them in this package.

Rule 14: nothing copied and no dependency added, so `THIRD_PARTY.md` has no new row. No case defeated the gutter rule of design 10.1, so `officeparser`'s `textLayout.js` was not opened. No search on npm or GitHub was made.

Deviations:
- A gutter over 5 lines splits only when the columns are prose (3 words a line and 0.6 of the width filled, in half of the lines). The brief also says table rows stay lines until TIMPU1S08, and a table has gutters too. As a result, blocks of short lines side by side (two addresses, a menu with prices in two columns) are read across.
- `corrupt` for a document of which nothing can be read holds when the reading process that began the document reads none of its pages. If a page was ended for time in that first call, the answer is a document with `page_unread` notices: the process cannot tell a new process of the first call from a second call.
- `LINE_RULES` stands in `columns.ts` and is exported again by `lines.ts`, so that the two files do not import each other.
- The multi-call tests, the abort and the error codes run through `readDocument` or `openReader` with a runner inside the test process, to stay in the 4 s. The held page and `maxMs` use real processes; the caller's clock is moved by hand there, so they do not depend on the speed of the machine.
- The other choices are 9 lines `- TIMPU1S07B:` in `docs/DECISIONS.md`.

Skipped: none.

Notes from the earlier reviews:
- TIMPU1S01B, `rest` with the last page: the last page is given without `rest`, as nothing waits there.
- TIMPU1S04, a smaller `maxChars` in a later call: no text is given, only `text_cut`; test added.

For TIMPU1S08:
- Call `pageLines({ width, height, runs })` with the runs that are left after a table was taken out.
- Add the open table and its rows as members of `PdfRest`, and check them in `restOf`, which drops members it does not know.
- To give what waits after the last page, `read-pdf.ts` must then send `rest` with that page and give it when it starts with `resume.page` past `pages`. Today it reads no page then and answers nothing.
- `text_cut` in later calls counts at the page of the cut (`cutPage`).

Known limits:
- A page whose text is turned as a whole gives each run as a line, possibly in a wrong order: a run does not say which way it is turned.
- When an entry of the tree of pages is damaged, pdf.js can count the pages again and stop there. The pages after it are lost, and only `page_unread` on that page says so (seen with a page replaced by a number).
- A page whose `/Contents` is no stream is `empty` without a notice: pdf.js reports no error (seen while looking for test files).
