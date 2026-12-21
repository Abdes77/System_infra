# Part 40, documents: independent review

Review of `docs/design/part-40-documents.md` and of the specs TIMPU1, TIMPU2, TIMPU3 and TIMPU, done
on 21 December 2026 by an agent that did not write them. Checked against `origin/main` at
`25c73fd5`, the npm registry of that day, the branches of T13D (`3af8f694`), T13E (`e326a8ae`) and
T13F (`c360b7e1`), and the design of the intake core (`origin/claude/part-40-design-core`,
`54216c67`, "the core" below). Experiments ran in a scratch folder on Node 22.24.

**Outcome.** The approach holds: exact reading first, the model for the rest, structured output, a
place for every value, one confirmation before anything is sent. The package choices and nearly all
claims about existing code are right. Five things would have lost a track real work or a customer
data; they are repaired in the design and in TIMPU2, TIMPU3 and TIMPU. TIMPU1 is already being
built, so its spec is unchanged and its changes are the numbered lines of section 2. No code was
changed.

Section 1 is sorted by how much a track would lose. "Changed" names the place repaired.

## 1. Findings

### A. Would lose data, or a whole step

**A1. A second document could overwrite the records of the first.**
*Where:* design 3 ("Source id: `<piece id>:<n>`"). *Evidence:* in the core `intake_rows.read_id`
becomes `source_key`, the row's identity in the links; piece ids depend on the document's shape and
the limits only, so two price lists of one length have the same ids. The second would *update* the
records made from the first. *Changed:* `read_id` stays null, so the core's content key (its C12)
applies; a row is written once because rows and state go in one commit (design 3, Q40.474, attack
case 13).

**A2. Ten photos of business cards would leave one.**
*Where:* design 3, Q40.471. *Evidence:* the core gives a new table with a known signature the key of
the table it resembles and replaces that table's rows ("Keeping the same object across files"). All
cards have the same columns. *Changed:* a document's table is keyed `<file name>: <table name>` and
stays out of that rule. *Cost, not solved:* each photo is its own table in the plan; joining them is
listed as out of scope in TIMPU.

**A3. One small file can stop the server process, and the planned cure does not work.**
*Where:* D14, design 10.1, TIMPU1 "Decisions" (time checks between pages; a `worker_threads` worker
if that fails). *Evidence:*

| File | In the same process |
| --- | --- |
| PDF, 102 kB, 10 million text operators on one page | 8.7 s, during which other timers ran 6 times instead of 87 |
| PDF, 778 kB, a page that unpacks to 800 MB | 11.3 s, 1,708 MB |
| PDF, 2 million lines, drawn | more than 120 s |
| Word, 14 kB, 1.5 million empty paragraphs, inside the 100 MB limit | 14.3 s, 2,603 MB |

Ended at 5 s, the drawing in a worker thread stopped only after 16.8 s, and a worker's memory is
the host's (932 MB with the second file). A child process was gone at 5.0 s in every case and the
host stayed at 43 MB. So KIMP12 cannot be met as designed, and the first step to discover it would
have been S11 of 13. *Changed:* design D14 and 10.1 (own process, limits per page, elements and
memory); TIMPU's `page` uses the same process; lines 1 and 2 for TIMPU1.

**A4. A table that crosses the 25-page border falls apart.**
*Where:* design 10.1, Q40.411. *Evidence:* a call passes on only three numbers (`nextPage`,
`nextLine`, `nextTable`). The next call knows neither the columns' ranges nor the header, so it
cannot see that the table goes on, nor drop the repeated header; the requirement contradicts its own
interface. *Changed:* design 10.1 (`resume`; `FoundTable.number`, `continues`); line 3 for TIMPU1.

**A5. The model reading might never start a turn.** *Where:* D6, Q40.435, Q40.474. *Evidence:* no
text was stored, so every run would fetch and read the document again (up to 12 s) and then find
less than the required 15 s left. A hosted run may have less than 20 s from the start: `drain.ts`
gives it `min(20 s, what is left)`, down to 3 s. *Changed:* the lines left for the model are kept in
staging, `readPieces` never reads the document, a turn takes what time there is and needs 10 s (D6,
design 3 and 10.2, Q40.435, Q40.452, Q40.474).

**A6. "No migration" is not possible.** *Where:* design 3, TIMPU. *Evidence:* in the core
`intake_rows.cells` is an array without room for places, `intake_runs.cursor` holds "numbers and ids
only", and `progress` belongs to connected sources and may hold no name, while `ExtractState` holds
table and column names. *Changed:* migration `4050` with `tenant.intake_documents` and
`intake_rows.places` (design 3, Q40.470).

### B. Would fail in use, or let something leave

**B1. The hosted build was proven only in TIMPU3.** TIMPU can ship before TIMPU3 and already needs
`pdfjs-dist` with its worker, fonts and character maps, the canvas (for `page`) and the reader's
process file in the built output. *Changed:* Q40.482 in TIMPU, step S03; Q40.457 builds on it.

**B2. Two settings, and the stricter one was not seen.** The core has `ai.sends` with `off`: nothing
of an import leaves. Documents would still have been sent. *Changed:* `off` blocks documents
(`setting_none`), attack case 12. The core's other values (`names`, `examples`, `rows`) do not limit
a document, whose own confirmation says what is sent; that choice is mine and is written in D16. The
key `documentsToAi` broke the rule of `docs/HOWTO.md` (dotted lower-case segments): it is now
`documents.sends` of the module `intake`.

**B3. Hidden text in Word still came through.** *Evidence:* `officeparser` returned white text,
1-point text and an embedded HTML part (`altChunk`) with its `display:none` text. Q40.405 removes
only `vanish`. For HTML, dropping `<style>` would make text hidden by a class visible. *Changed:*
D8; line 4 for TIMPU1. *Left open and stated in D8:* text under a drawn shape, combined CSS
selectors.

**B4. "The tokens used are still counted" is not true of a time-out.** *Evidence:* run through the
installed SDK, a cut-off or misfitting answer rejects with a `usage`, an empty answer or a refusal
with `NoOutputGeneratedError` and none; an aborted request has none either. The limits on tokens and
the customer's allowance would miss just the turns that go wrong. *Changed:* the estimate of the
piece is counted (D15, 10.2, Q40.435).

**B5. Errors carry the document.** `NoObjectGeneratedError.text` is the answer and
`APICallError.requestBodyValues` the request, pictures included. *Changed:* they become codes inside
`readPieces` and the adapter (10.2, Q40.435, Q40.450, attack case 15).

**B6. 2,000 tokens for an answer are too few.** The task runs at effort `high`; the thinking of the
owner's `AI_MODEL` cannot be switched off and counts in the limit, so an answer can be cut off
before it begins. *Changed:* 4,000 (D14, Q40.430); the 15 s still bound the turn. Not measured: no
key.

**B7. Structured output is not safe for every model id.** *Evidence:* the request bodies of the
installed SDK. For the ids it lists as able, it sends `output_config.format`. For an id newer than
its list on the EU route it sends a `json` tool with `tool_choice: any`, which the provider's
current models refuse. *Changed:* a test reads the body on both routes (D9, Q40.433).

**B8. An invented name of a column or table could reach the preview.** Values were looked up, names
were not. *Changed:* D7, Q40.434.

**B9. A value with `<` or `>` came back altered.** The neutralising helper replaces them by `‹` and
`›`, so the value is found and is not the document's. The helper is also in `knowledge/model.ts`,
not in `knowledge/extract.ts`, and not exported. *Changed:* 10.2, Q40.432, Q40.434.

**B10. No rule for a failed opening turn.** All later pieces depend on its columns. *Changed:* D6,
Q40.435: tried twice, then the rest is reported unread.

### C. Disagreements with the core, repaired on the documents' side

| Documents said | The core says | Now |
| --- | --- | --- |
| needs TIMPS | three tracks: TIMPS1 (tables, files, collect), TIMPS2 (undo), TIMPS (preview, load) | TIMPU S01 to S05 need TIMPS1, from S06 TIMPS |
| `files.add`, `fileId`, reading starts by itself | `intake.files.start` and `.complete`, `sourceId`, `intake.collect.start` | taken over |
| own job `intake.document` | `intake.collect` with a collector for files, which also asks the scanner | exact reading is part of it |
| rights as `files.add` and `projects.get` | a project is its maker's alone, administrators included in the refusal | taken over |
| one reading per project, two per tenant | one active run a project; `bulk` runs one job a workspace | one reading per workspace |
| state in the run | run kinds are fixed by a check | kind `collect`, phase `documents` |
| kinds of files | a list of extensions without documents; `.txt` goes to the table reader | ten extensions added; `.txt` is a document when the table reader refuses it or finds one column |
| a document read by nobody yet | "no source read" fails the run | not for a document that waits for confirmation |
| deleted 30 days after the project ends | 30 days after the last activity | taken over |
| KIMP11 to KIMP16 | KIMP11 is "silence"; the sources use KIMP20 to KIMP22 | KIMP31 to KIMP36 |

The core needs no change for this. `SourceTable` and `SourceBundle` of `part-40.md` 14.1 are used
alike by both; the one addition is the kind `'document'`.

### D. Smaller (numbered E, as D1 to D18 are decisions of the design)

- **E1. The forced tool.** The claim is right for the provider and not provable from this
  repository. `askModel` does send `toolChoice` (`packages/server/test/ai/model.test.ts:895`), and
  no test shows a refusal. What the installed SDK does depends on the model's id: for the owner's
  `AI_MODEL` it sends `auto` instead, so there is no error and the model may answer without the
  tool; for a newer id it sends the forced choice, which the provider documents as an error 400.
  *Changed:* D9 and 11.6. The conclusion stands, for TIMPA too.
- **E2. The evaluation's folder.** `caseFolder` of T13F throws on a dot, so `cases/intake.extract/`
  would not load; `readCases` is not exported. *Changed:* `cases/intake-extract/`. TIMPA's
  `cases/intake.map/` (Q40.66) has the same fault.
- **E3. TIMPU2 does not need TIMPA.** All it takes from it its first step can add, as design 10.3
  itself said; it needs TIMPK for the types. *Changed.* The other needs are exact: TIMPU3 waits for
  T13E because of the file, for T13D by rule only, and TIMPU needs T13F for `textModelReady` only.
- **E4. `officeparser` also reads PDFs**, and builder rule 14 asks why that is not used. *Evidence:*
  of a 71-row, 3-page price list it returned a table of 5 rows and paragraphs, and kept white text.
  *Changed:* D3 says so.
- **E5. A document read twice** may give a row in slightly other characters, hence a second record.
  *Changed:* a file still staged is not read again (`already_read`). After the staging is gone this
  risk remains.
- **E6. An instruction that carries its own false value** passes the lookup, as the design says
  plainly. The preview is the only guard; that is acceptable since a person confirms it.

### Confirmed as written

- Adapter: `output`, `content` as a string, the cap on output, `maxRetries`, `abortSignal`, the
  stand-in's matching and counting. `AI_TASKS` holds `chat` only; its test is no contract test.
  `countModelUsage`, `countDaily` and its 200 a day. `RUN_LIMIT_MS` 20 s. `files.sweep` takes only
  attachments. The steps of `docs/HOWTO.md` that the specs point to.
- Chain B: T13D changes one comment in the adapter, T13E rewrites `runModelSteps`, T13F brings
  `textModelReady(route, task)`.
- Packages, whole trees, with `tools/checks/licences.mjs`: `officeparser` 8.9.1 (without and with
  `tesseract.js`), `postal-mime` 4.2.2, `htmlparser2` 12, `file-type` 22.3, `pdfjs-dist` 6.5.438,
  `@napi-rs/canvas`, `image-size` 2.4 and `fflate` pass. `mammoth` 1.13.1 fails on `argparse`
  (PSF-2.0) and `pako` (MIT AND Zlib), as said. `pdf-lib` depends on `pako`. Every maintained HEIC
  decoder is or wraps `libheif` (LGPL-3.0).
- `pdfjs-dist` gives text without a canvas installed (warnings only). A Word file is read without
  `tesseract.js`, also with code generation from strings switched off.
- Sizes and prices of pictures: 1,344 × 896 is 1,536 tokens; an A4 page is 3 bands; the token prices
  are those of the owner's model.

## 2. Lines for the track TIMPU1

Its spec is unchanged. Each line says what replaces what; the exact shapes are in design 10.1 as it
is now. When this was written its branch held no code yet.

1. **Q40.412, Decisions.** `readDocument` and `drawPage` do their work in a child process of Node,
   killed by the parent, from the first reader on, not in the harden step; no `worker_threads`
   worker. Pattern: `packages/script-sandbox/src/local.ts`. The limits `maxPageMs` 5,000 and
   `maxMemory` 512 MB are new. A killed PDF page is `empty` with the new notice `page_unread` and
   reading goes on; after three the document answers `time`.
2. **Q40.405, Q40.407, Q40.412.** New limit `maxElements` 300,000 for Word and HTML, checked before
   parsing, in the package's own pass over the XML too; `officeparser`'s
   `decompressionLimits.maxXmlElements` gets the same value.
3. **Q40.401, Q40.411.** `resume` (opaque JSON, at most 16 kB) replaces `fromPage`, `firstLine` and
   `firstTable` of the input and `nextPage`, `nextLine` and `nextTable` of the result. `FoundTable`
   gains `number` and `continues`. A fixture: a table over the border of two calls, with a repeated
   header, and one whose first two rows end a call.
4. **Q40.405, Q40.407, Q40.408.** Hidden in Word is also: white on no shading, under 2 points,
   comments, `altChunk` parts. Hidden in HTML is also: a `<style>` rule with one tag, class or id.
   Headers, footers and notes of a Word file are visible: they become lines. In a PDF the colour and
   the drawing mode of text come from the page's operator list, not from its text content.
5. **KPIs.** KIMP11 is now KIMP31, KIMP12 is KIMP32 (the numbers are taken by the core). KIMP32
   reads "none over 5 s a page or 512 MB, and the host's event loop never held over 1 s".
6. **Q40.400.** Write in `docs/DECISIONS.md` that `officeparser`'s PDF reader was tried and why it
   is not used (finding E4). Its `engines` ask for Node 22.23.4 or later, the repository for 22.12:
   note it, or pin a version that asks for less.

## 3. Corrected texts for TIMPA

For the chain session; that spec is not changed here.

> - **Q40.62 What the model may answer.** One structured answer through `askModel`'s `output`; no
>   tool and no `toolChoice`. It is `{ tables: { source, typeKey, newType, fields }[], unsure: {
>   table, column, why }[] }` using the `PlanField` of design 14.3, written for structured output:
>   every field required with `null` for "none", no size limits in the schema, and every open map a
>   list (the `map` of a choice is a list of `{ value, option }`) that our code turns back into a
>   map. Exactly one of `typeKey` and `newType` is not null. An answer that does not fit is an empty
>   answer; its tokens are counted.

> - **Q40.64 The call.** `proposeWithModel({ tenantId, userId, tables, targets, hints, samples,
>   route, signal }) → { plan, open, source: 'rules' | 'rules+ai', usage }`: runs the rules; if
>   nothing is open, or the feature is off, or the tenant has no credit, or the model is
>   unavailable, refuses, runs out of time or tokens or answers outside the schema, the rules' plan
>   is the answer (never an error to the caller for the AI's sake); otherwise one model turn, merged
>   as Q40.63. Usage is recorded as for `chat`; a turn that ends without a usage is counted at its
>   estimate. At most one turn a call, no retries, a time limit of 60 s. It is called in a request
>   and outside any database transaction (`part-40-core.md` 5.2), never from a job, whose run ends
>   after 20 s.

Besides: the word "tool" in TIMPAS03 becomes "answer", and `cases/intake.map/` of Q40.66 becomes
`cases/intake-map/` (E2).

## 4. What could not be checked

- Anything live: no provider key was used. How well the model reads, how long a piece takes at
  effort `high`, and whether 15 s, 4,000 tokens and the sizes of D6 fit are open until the measuring
  steps. If most turns run out of time, D6 itself has to be looked at again.
- The provider's refusal of a forced tool was read in its documentation, not provoked.
- The hosted build: whether it carries the canvas, `pdfjs-dist`'s files and a child process, and how
  long that process takes to start there. Q40.482 must answer it before more is built on it.
- The core is a design on an unmerged branch; if it changes, section C has to be read again.
- The changed design was not reviewed by anyone but its reviser.
