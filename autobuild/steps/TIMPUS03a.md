# TIMPUS03a · Exact reading, in slices

## Outcome

`intake.collect` reads documents through the port: found tables stand in the staging with the place of every cell, the rest of the
text is kept for the model. Cut anywhere, it goes on without a row lost or doubled. Where there is no reader the document stays, says so, and
is read later.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/CORRECTIONS.md 1, 2, 5, 6, 7, 9, 18, 19; autobuild/SPEC.md Q40.472; docs/design/part-40-documents.md section 3, section 4 "Jobs", D14's table; docs/design/part-40.md 15.2 to 15.4
- packages/server/src/intake/collect.ts: `ReadAnswer`, `collectFiles`, `sourceStaged`, `failSource`, `PAGE_BYTES`, `Place`, `noticesOf`; stage.ts: `placeOf`, `beginObject`, `stagePage`, `endObject`; store.ts: `nextSource`, `runAtWork`, `saveProgress`
- packages/jobs/src/{registry.ts (`JobContext`),run.ts (`runHandler`, `RUN_LIMIT_MS`),drain.ts (`timeLimitMs`)}; packages/server/src/intake/document-{reader,store}.ts; packages/intake-docs/src/types.ts; `madeUpDocuments` of its testing entry

## Owns

- packages/server/src/intake/document-collect.ts (new: the reader `documents`), `collect.ts`, `store.ts` (`nextSource`), `document-store.ts`, `document-reader.ts` (the rounding), `jobs.ts`; packages/server/src/jobs/intake-collect.ts
- packages/jobs/src/{registry,run}.ts and a test of theirs: one added field and nothing else; its row in docs/ARCHITECTURE.md
- packages/server/test/intake/{document-collect.test.ts (new),collect.test.ts,document-reader.test.ts}

## Do not change

- As TIMPU-common.md says; how tables are read; how long a job may run

## Interfaces

**Time.** `JobContext` gains `deadline?: Date`, set by `run.ts` from the limit of this run: the drain of a server without a worker gives a job what is left of its 12 s. A test context without it means 20 s from the start.
A call of the outside reader starts only as the first work of a slice, and only with at least 18 s left (14 s for the call, 4 s for fetching and writing); else `again` after 0 s, before the bytes are fetched. The sixth time in a row that a slice had too little time for
one source it is `later` with `reader_no_time`: a server without a worker must not turn round for ever.

**Later.** `ReadAnswer` gains `{ state: 'later'; code: string }`. `collectFiles` leaves the source `uploaded` with that `error_code`, keeps its file, notes its id in the run's `progress` and goes on with the others
(`nextSource` passes noted ones by). At the end: something staged, `done`; else `failed` with the code, not `no_source_read`. The next `collect.start` reads it again and clears the code.
- No reader in the port: `later`, `reader_unavailable`, at once. A reader that is `away`: the other files first, then `again` after 60 s, five times for one source, then the same.
- `intake.documents` switched off since the upload: `later`, `documents_off`.

**One slice is one call of the reader** (at most 25 pages of a PDF, going on with `resume`), written in **several commits** when it is large: a Word file, a page or a text comes whole, with up to 500,000 cells, and a commit holds at most 5,000 rows and `PAGE_BYTES`. First the parts
(`document-store`), then the rows, page by page, each commit with `position`; the last one sets `position` null and moves `resume` on. A slice that finds a `position` asks the reader the same again, compares the heads of the tables with the stored part (`corrupt` when they differ) and
writes on from there. All of it stands in `intake_documents`, not in the run's `cursor`, so a new run goes on too. `resume` is given back only while `sha256` of the bytes is the one stored. At most one document is in memory in a process, together with the tables reader's flag.

**From the reviews of TIMPUS01a and TIMPUS01b.** `beginDocument` does not look at the state of the source: call it only for an `uploaded` one, inside the commit that holds the project. The port rounds the fractions of every box to six decimals (a `1e-300`
takes 302 characters in `jsonb`). A `resume` the table refuses (`23514`, numbers like that within 16,384 bytes) ends the source `corrupt`, never the run. An answer with a page that is stored already, or a `resume` without a new page, is `corrupt`: a reader could else be asked without end.

**Tables.** Key and name `<file name>: <table name>`, `bySignature: false`, `read_id` null, `places` for every cell (`{ place, from: 'text' }`). `beginObject` is a commit of its own and gives the free number itself: pass as `taken` the keys that other sources of the project hold and those that `objects` holds for this document's other tables.
A table begun just before a cut is then found again by its key and its `source_id`, still empty, and goes on; `objects` notes it with its first rows. At the end of a source its tables without a row are deleted. `continues` adds to the table of that number. A table that became `stale` meanwhile: the document's rows of both tables go and it is read from the start.
No cell, column or name comes from a marked line: a test with hidden text in a PDF, a Word file and a web page.

**Limits** (D14, CORRECTIONS 19): more than 20,000 rows of one document: the source ends `failed` `too_many_rows`; of the project's limits as for a file. Tables past the 50th, and tables of more than 50 columns, are not begun: notice `tables_over_limit` with their count.

**Read to its end.** The source is `staged`, also when nothing but unread pages was found (then the run is `done`, not `no_source_read`). Its `notices` hold codes and counts only (at most 100, `more_notices`). A document whose every line stands in tables needs no
confirmation; only its `lines` are emptied then, `pages`, `tables` and `notices` stay (the estimate and `page` need them). The other lines wait in the parts for TIMPUS04.

## Done when

- `timpu-gate.mjs tests packages/server/test/intake/document-collect.test.ts` passes: with the real stand-in a PDF of over 25 pages, Word, web page; with the scripted one: no reader; away five times and then back; a document behind a good CSV, with a reader that takes 14 s on the test clock; a run of the job with `timeLimitMs: 12_000`;
  cut between any two commits, also right after `beginObject`; one HTML table of 20,000 rows and 25 columns, killed between two pages; `resume` of another file; every error code; a reader that names 10 million lines, page 0, a table that continues none, `detail` with text, 10,000 tables; two files of one name; both limits; a box and a `resume` with `1e-300`; the same page again and again
- `timpu-gate.mjs tests packages/server/test/intake/collect.test.ts packages/server/test/intake/collect-job.test.ts packages/server/test/intake/no-values.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/isolation/jobs.test.ts packages/jobs` passes
- `node autobuild/steps/timpu-gate.mjs outside`, `fences` and `phases` exit 0
- The report holds `Later:` (what the person sees), `Measured:` (seconds and MB of the largest slice), and under `Not verified:` that a hosted server without a worker (12 s) reads no document

## Out of scope

- `.txt`, pasted text, the same file twice, attachments (TIMPUS03b); the estimate and the model; picture pages (counted as unread); the outside machine.
