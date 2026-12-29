# TIMPUS02 · Adding documents and text

## Outcome

With `intake.documents` on, a person can put a PDF, a Word file, an e-mail, a web page or a picture into an import project, or paste
text. With it off, nothing is different from today.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/SPEC.md Q40.471; autobuild/CORRECTIONS.md 1, 2, 11; docs/design/part-40-documents.md section 4 (its table, first paragraph and `addText`)
- packages/server/src/intake/uploads.ts; packages/server/src/procedures/intake/{files,projects,index}.ts; packages/api-contract/src/contract/intake/{files,projects,index}.ts; packages/api-contract/src/quota.ts
- docs/HOWTO.md: "Tell the assistant about a new procedure", "Set `effect` on a new procedure"; packages/server/src/assistant/rules/intake.ts
- packages/server/test/isolation-inputs/intake.ts; packages/server/test/isolation/intake-cases/every-procedure.ts

## Owns

- packages/server/src/intake/uploads.ts; packages/server/src/procedures/intake/{documents.ts (new),files.ts,index.ts}
- packages/api-contract/src/contract/intake/{documents.ts (new),files.ts,index.ts}, packages/api-contract/src/quota.ts
- packages/server/src/assistant/rules/intake.ts; packages/server/test/{isolation-inputs/intake.ts,billing-stage/matrix.test.ts}
- packages/server/test/intake/{document-files.test.ts (new),uploads.test.ts}; docs/ARCHITECTURE.md (rows of the procedures)

## Do not change

- As TIMPU-common.md says; `files/detect.ts`, `procedures/files.ts`, `adapters/{object-store,scan}.ts`

## Interfaces

- `SOURCE_TYPES` gains, with `reader: 'documents'`: `pdf`, `docx`, `eml`, `html`, `htm`, `jpg`, `jpeg`, `png`, `webp`, `gif`, with their media types. `announced` takes them only when
  the caller says that the feature is on; off, they are refused as today (`file_type`). The check stands in `startSource` and `addSource`, not in the procedure alone.
- `intake.documents.addText { projectId, format: 'text' | 'html', content, name? } → { sourceId }`: `content` 1 to 1,000,000 characters (`VALIDATION` `text_length`), `name` at most 80, cleaned with
  `cleanFileName`; the file is `<name or a catalog word>.txt` or `.html`, UTF-8, through `addSource`; so size, storage quota (`QUOTA_SITES`), `MAX_SOURCES` and the state `uploaded` are the
  core's. `read_as` of the source (TIMPUS01a) is set to the format in the same commit, so that TIMPUS03b reads it as a document also when a tables reader could.
- Every procedure of `documents` carries `feature: 'intake.documents'` and also asks `intake.core`: with either off the answer is the one of a feature that is off. Write that check once, in `procedures/intake/documents.ts`.
- All later procedures of this group (`estimate`, `read`, `skip`, `status`, `page`) follow the same: `ownProject` first, `changing` for what changes something, one entry in `isolation-inputs/intake.ts`
  that swaps project and source (and run), a line in the billing-stage matrix, a `never` row for the assistant (`PRIVATE`, `WRITES`).

## Done when

- `timpu-gate.mjs tests packages/server/test/intake/document-files.test.ts packages/server/test/intake/uploads.test.ts` passes: every extension with the feature on and off; a wrong extension; `addText` at 1, 1,000,000 and
  1,000,001 characters, with a hostile name (path, control characters, right-to-left marks), at 20 sources, without storage left, closed project, from a preview; no name in the audit row
- `timpu-gate.mjs tests packages/api-contract packages/server/test/billing-stage packages/server/test/assistant/parity.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/intake.test.ts` passes
- `node autobuild/steps/timpu-gate.mjs outside`, `fences` and `phases` exit 0
- The report holds `Frozen: none`; a frozen contract test that would have to change makes the step BLOCKED, with the clause

## Out of scope

- Reading anything; attachments of an e-mail (TIMPUS03b).
