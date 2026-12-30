STATUS: DONE

# TIMPUS03a · Exact reading, in slices

`intake.collect` reads documents through the port. The reader `documents` is `packages/server/src/intake/document-collect.ts`; `collect.ts` got the ways
for a source to wait; `JobContext` got `deadline`. Nothing fills the port yet, so on a running server every document ends as `reader_unavailable`.

## Done when

All on the code as it is now.

1. `node autobuild/steps/timpu-gate.mjs tests packages/server/test/intake/document-collect.test.ts` (run together with `document-reader.test.ts`):
   `Test Files 2 passed (2)`, `Tests 155 passed (155)`, `timpu-gate tests: ok`. 61 of them are the new file. Where each case of the brief stands:
   - Real parsers: two PDFs of over 25 pages (two calls each), Word, web page, e-mail; hidden text in a PDF, a Word file and a web page.
   - Time and waiting: no reader; away five times and then back, and a sixth time; behind a good CSV with 14 s on the test clock; the job with `timeLimitMs: 12_000`.
   - Cuts: every commit of a run refused once, one project per commit, in the same run and going on in a new one; also right after `beginObject`; 20,000 rows
     by 25 columns killed between two pages; `resume` with other bytes.
   - Untrusted answers: all ten error codes; 10 million lines (as a list, as a number, as a count); page 0; a table that continues none; `detail` with text; 10,000 tables;
     the same page again and again; a `resume` with `1e-300` numbers; a box with `1e-300`.
   - Two files of one name; 20,000 rows and one more, 50 columns and 51, the project's limits of rows and bytes.
2. `node autobuild/steps/timpu-gate.mjs tests packages/server/test/intake/collect.test.ts packages/server/test/intake/collect-job.test.ts packages/server/test/intake/no-values.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/isolation/jobs.test.ts packages/jobs`:
   `Test Files 33 passed | 1 skipped (34)`, `Tests 575 passed | 3 skipped (578)`, `timpu-gate tests: ok`. This step skips no test.
3. `timpu-gate outside: ok`, `timpu-gate fences: ok`, `timpu-gate phases: ok`.
4. `Later:`, `Measured:` and `Not verified:` below.

Also run, before a last edit that only shortened one call in `collect.ts`: 11 files of the intake (store, uploads, stage, sweep, projects, propose job, whole path and others), `Tests 345 passed (345)`.

`timpu-gate.mjs start TIMPUS03a` was the last command on code or database. Its result is not known here; it stands in `.tmp/timpu-verify-TIMPUS03a.*`.

Later: what the person sees. The document stays in the project as `uploaded`, with its file and a code, and the other files are read:
- `reader_unavailable`: there is no reader, or it was away and asked again five times, a minute apart.
- `reader_no_time`: six slices in a row had less than 18 s.
- `documents_off`: the feature was switched off since the upload.

If anything was read, the run is `done`; if not, it is `failed` with the first of these codes instead of `no_source_read`. The next `collect.start` clears the
code and reads the document again, going on where a reading had stopped. No screen shows this yet.

Measured: one HTML table of 20,000 rows and 25 columns (500,000 cells with places, the most the port lets through) is written in one slice of 3.9 to 5.2 s, at most 0.45 s between two commits.
- Memory of the test process, its own test data included: with a heap limit of 500 MB it went from 381 to 643 MB resident; with 4 GB, where garbage is collected later, from 399 to 1,152 MB.
- 500,000 lines with boxes: 2.0 s. 50 tables of 200 rows and 50 columns: 4.8 s.
- These were single runs with a scripted reader, so without the time of a call, and with a local database (`fsync=off`). The script was temporary and is not in the tree.

Deviations:
- Outside "Owns": `store.ts` `startCollect` clears the codes (one statement); `jobs/intake-run.ts` `accountNow` also answers the features and hands them to the job's work, for `documents_off`;
  `packages/server/test/intake/collect-job.test.ts` needed no change.
- `ReadAnswer` gained two more answers beside `later`: `away` and `short`. The counting is in `collectFiles`, so the reader only says what it met.
- A file of tables never replaces a table of another source's document. Without this, a CSV with the same columns would take the place of the document's rows. Side effect: when a document and a CSV hold the same columns, a further CSV
  under a new name becomes a table of its own instead of replacing the first CSV.
- Ending the tables is a commit for each, after the reader's last answer is written. A slice that finds only this left asks no reader.
- `corrupt` is also: a page left out, a line or table number given twice, a table that goes on with other columns, over 5,000,000 characters of lines over all calls, a cell that names a line that is perhaps hidden.
- NUL in a cell becomes U+FFFD, as in lines, instead of being removed. Names of tables and columns are cut to 200 characters.
- Lines are emptied only when none has a visible character. A line that is perhaps hidden counts as one left, so TIMPUS04 can still tell how much was left out.
- One existing test changed its expectation: "reads documents of each format for real" in `document-reader.test.ts` now expects the rounded boxes this brief asks for.

All but the first two and the last are in `docs/DECISIONS.md`. `docs/ARCHITECTURE.md` has the row of `deadline` and one paragraph.

Reuse: no package was searched for (rule 14: staging, runs and jobs are this platform's own). Used: `beginObject`, `stagePage`, `endObject`, `partsOf`, `noticesOf`, `sourceStaged`, the page rule of the tables reader (now `pageEnd`), its one-file-in-memory flag (now `oneInMemory`).

Skipped: nothing.

What later steps should know:
- `position.part` is the first part of the answer being written, not the next part; how many are written is counted.
- `position` and `resume` null with the source still `uploaded` means that only the end is left.
- Attachments of an e-mail are dropped here (TIMPUS03b). `ReadInput.hint` is set from the extension `eml`, `html` or `htm`; `read_as` is not looked at yet.

Deploy: nothing to run. Uploads of documents need `intake.documents`, which is off in every plan.

Not verified:
- A hosted server without a worker gives a job at most 12 s and so reads no document: it ends as `reader_no_time`. Tested with the limit of 12 s, not on a hosted server. A worker has to run before the feature is switched on.
- A reading by a machine outside the server, and whether its call keeps to 14 s (TIMPUS10).
- That the real parsers keep lines that are perhaps hidden out of tables was not tried here with such a file: the real files hold text that is certainly hidden, the "perhaps" case is scripted.
- That a table's name does not come from a line that is perhaps hidden rests on the reader: its answer does not say where a name comes from.
- The whole `pnpm verify` (started, not awaited).
