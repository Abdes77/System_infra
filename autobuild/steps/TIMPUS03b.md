# TIMPUS03b · Pasted text, the same file twice, attachments

## Outcome

A pasted text is read as what it is, a file that is in the project already is not read again, and the tables somebody attached to an
e-mail come in beside it.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/CORRECTIONS.md 2, 5, 11, 18; autobuild/SPEC.md Q40.471; docs/design/part-40-documents.md section 4 (first paragraph, "Jobs"); docs/design/part-40.md 15.4
- packages/server/src/intake/document-collect.ts and `collectFiles`, the reader of tables in collect.ts; `addSource`, `removeSource`, `MAX_SOURCES`, `SOURCE_TYPES` in uploads.ts; `cleanFileName`, `extensionOf` in files/detect.ts

## Owns

- packages/server/src/intake/{document-collect,collect,uploads,document-store}.ts; packages/server/test/intake/{document-sources.test.ts (new),collect.test.ts,uploads.test.ts}; packages/server-admin/test/restore/intake.test.ts

## Do not change

- As TIMPU-common.md says; `files/detect.ts`

## Interfaces

**Text.** `read_as` of the source set: the document reader, with that `hint`, never the tables reader. A `.txt` without it goes to the tables reader first, as today, and to the document reader only when that refuses it or finds one column **and** `intake.documents` is on (CORRECTIONS 11).

**The same file again.** Same `sha256` as a source of the project that is `staged` with its tables not `stale`: `staged` with the notice `already_read`, nothing read. `removeSource` puts the `already_read` sources of that `sha256` back to `uploaded` when the one that was read goes, so that the next collect reads one of them.

**Attachments** of an e-mail, untrusted: name through `cleanFileName`; only `csv`, `tsv`, `xlsx` and `vcf` by that name go on, as `addSource` (scanned and read like any upload, its kind judged by its bytes), one whose `sha256` is in the project already is not added
twice; the stated kind is ignored. Others, and those past `MAX_SOURCES`, the size or the storage, count in the notice `attachment_skipped`. A cut between two attachments adds none twice. A file that is tabular by name only fails as such a file does.

## Done when

- `timpu-gate.mjs tests packages/server/test/intake/document-sources.test.ts` passes: with the real stand-in a pasted tab-separated text read as a document, a `.txt` of one column and one of three, with the feature on and off, an e-mail with two tabular attachments and a picture; with the scripted one attachments called `../../x.csv`, `x.csv.exe`, with direction marks, 1 MB long, 30 of them;
  the same file twice, then the first removed, then collected again; a cut between two attachments; a not yet scanned and an infected file (the port is never called)
- `timpu-gate.mjs tests packages/server-admin/test/restore/intake.test.ts` passes: a tab-separated text is pasted, the restore hook runs, the next collect still reads it as a document
- `timpu-gate.mjs tests packages/server/test/intake/collect.test.ts packages/server/test/intake/uploads.test.ts packages/server/test/intake/no-values.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/isolation/jobs.test.ts` passes
- `node autobuild/steps/timpu-gate.mjs outside`, `fences` and `phases` exit 0

## Out of scope

- The estimate and the model.
