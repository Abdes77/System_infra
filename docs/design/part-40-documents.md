# Part 40, documents: importing from sources that are not tables

The detailed design of track TIMPU of `docs/design/part-40.md` (section 5), written 21 December 2026
on `main` at `f9f71a50`. It keeps that design's decisions (M1 to M15) and adds its own, D1 to D18.
Section 11 lists what in `part-40.md` should be read differently because of it; that file itself is
not changed here. The specs are `autobuild/specs/TIMPU1/`, `TIMPU2/`, `TIMPU3/` and `TIMPU/`.

Words used below:

- **Model**: the AI model, reached only through `packages/server/src/adapters/model.ts`. A **turn**
  is one request to it and its answer. A **token** is the unit the provider counts and bills, about
  three quarters of an English word.
- **Exact reading**: taking text out of a document with ordinary code, no model.
- **Picture page**: a page that holds no usable text, only a picture of it (a scan, a photo).
- **Place**: where in the document a value stands (page, line, rectangle).
- **Piece**: the part of a document one turn reads.
- **Stand-in model**: the recorded answers used when no provider key is set.

## 1. What this delivers, and what stays out

A customer without any system gives what they have: a PDF price list, a customer list in Word, a
scan, photos of business cards or of a paper ledger, an e-mail with a table in it, or text pasted
in. They get the same preview as for a spreadsheet, and can see for every value where it was read.

| Source | Read exactly | Read by the model | Order |
| --- | --- | --- | --- |
| Pasted text or pasted table (plain text, HTML) | text, lists, tables | what is not a table | 1 |
| PDF with text | text with positions; clean tables | what is not a clean table | 1 |
| E-mail (`.eml`) | body text, HTML tables, list of attachments | what is not a table | 2 |
| Word (`.docx`) | paragraphs, lists, tables | what is not a table | 2 |
| Scanned PDF pages; photos (JPEG, PNG, WebP, GIF first frame) | nothing | everything | 3 |

"1" and "2" are both in the first package; the order says what to build first if time is short. "3"
needs the picture input of the model adapter and comes last.

Left out: HEIC photos (D3), Outlook `.msg`, `.rtf`, `.odt`, old `.doc`, PowerPoint; PDF forms' field
values; pictures inside a Word file or an e-mail (counted in a notice); documents in a connected
mailbox or drive; spreadsheets and CSV (`@erp/intake-files` reads those); any screen (builder rule
16); attaching the document itself to the records made from it (TIMPF).

## 2. Decisions

**D1. One path after reading.** A document ends as a `SourceBundle` (`part-40.md` 14.1). From there
`detectColumns`, the plan, `intake.map` and the preview run as for any file. *Rejected:* an
extraction that fills record fields directly: it would skip the mapping, the plan check and the
preview, and need its own rights checks.

**D2. Exact first, the model second.** A table the code can read with certainty never goes to the
model: it costs nothing, invents nothing and works with the AI off. The model gets only the rest.
When the code is unsure whether something is a table, it is *not* one, and goes to the model.
*Rejected:* giving the model every document whole: slower, dearer, and wrong now and then where code
is not.

**D3. The packages.** Licences were read from the npm registry on 21 December 2026, the installed
dependency trees included.

| Job | Taken | Not taken, and why |
| --- | --- | --- |
| Word | `officeparser` 8.9 (MIT), its text recognition left out | `mammoth` 1.13, named in `part-40.md` 13.2: its dependencies `argparse` 3 (PSF-2.0) and `pako` 1 ("MIT AND Zlib") are outside the allowed list, so `pnpm check:licences` would fail |
| PDF text and pictures of pages | `pdfjs-dist` 6 (Apache-2.0) with `@napi-rs/canvas` 1.2 (MIT), already in the lockfile as its optional dependency | `pdf-lib`: depends on `pako` too |
| E-mail | `postal-mime` (MIT-0), installed | |
| HTML | `htmlparser2` (MIT), installed | |
| Kind of a file | `file-type` (MIT), installed | |
| HEIC | none | every decoder found builds on `libheif`, LGPL-3.0 |

Tried in a scratch folder: a Word file gives headings, paragraphs and tables with the row, column,
column span and row span of each cell; deleted (tracked) text is left out; **hidden text is not left
out**, so D8 adds that. A PDF of 45 rows gives its 225 text items with positions in 117 ms; a page
is drawn in 114 ms. A photo with a turn mark (EXIF) is turned upright on loading and its hidden data
(EXIF, position) is gone after re-encoding. *If `officeparser` fails the first step's check*, the
reader is the same job on `fflate` and `htmlparser2` in XML mode, with a line in
`docs/DECISIONS.md`.

**D4. We draw the pages; the PDF itself is never sent.** The provider also takes whole PDFs, but
draws them at a size it does not tell, so a rectangle in the answer could not be mapped back to the
page; hidden text would go along; and the cost of a page could not be bounded.

**D5. One size of picture that no model shrinks.** Pages are drawn 1,344 pixels wide (162 dots per
inch for A4) and cut into **bands** at most 896 high, each overlapping the one before by 84. A band
costs at most 48 × 32 = 1,536 picture tokens. The provider shrinks pictures over 1,568 tokens or
1,568 pixels on its smaller models (4,784 and 2,576 on the larger), so this size is never shrunk on
any model or route and pixel positions in the answer hold. An A4 page is 3 bands. Bands are JPEG,
quality 85. *Rejected:* one large picture a page: fewer turns, but shrunk on some models, and one
answer would be too long for D6.

**D6. Small pieces, because a job runs 20 seconds.** `RUN_LIMIT_MS` is 20 s, and the hosted drain of
the queue has the same bound; a longer limit would touch part 2's contract. A turn therefore gets 15
s, and pieces are small: a text piece is at most 1,500 characters or 20 lines, whichever is reached
first, and at least one line; a picture piece is one band. Up to 4 turns run side by side in a run.
A piece that runs out of time or of output is cut in half (never below 5 lines or 280 pixels) and
asked again; a piece that fails twice at its smallest size is reported unread. Progress is saved
after each run, and the job asks to run again. *These sizes are calculated, not measured:* no
provider key was at hand. TIMPU2's and TIMPU3's measuring steps set them again. *Rejected:* the
provider's batch service (up to 24 hours, not on the EU route, experimental in the AI SDK); a longer
limit for this job alone.

**D7. An opening turn fixes the columns.** Pieces read side by side would each name columns their
own way. So the first turn of a document sees its beginning (the first 60 lines, or the first page
whole, scaled to at most 1,536 picture tokens) and answers only: which tables there are, their names
and columns, and for a picture its layout (`table`, `list`, `cards`, `none`) and whether it is
turned. Every later turn is given those tables and columns. It may name a further column when the
piece really has one. `none` ends the reading of a picture document after that page only. Cards
(business cards) are read from the whole picture, not in bands, since a band would cut them; more
than 12 cards in one photo gives the notice `cards_too_many`.

**D8. Text a person cannot see is not read.** White or near-white text on white, text under 2
points, outside the page, drawn invisibly (PDF render mode 3) on a page without a picture under it,
HTML hidden by `hidden`, `display:none`, `visibility:hidden` or size 0, and Word text marked hidden
(directly or by its style). It reaches neither the tables nor the model; the notice `hidden_text`
says how much and where. Hidden text is how a document speaks to a model behind the customer's back.
A scan with an invisible text layer (made by a scanner's own recognition) is a picture page: that
layer is often wrong and cannot be told from a planted one. *Limit:* text covered by a drawn shape
is not detected.

**D9. The answer is structured output, with no tool at all.** `askModel`'s `output` takes the
schema. A forced tool is refused by the provider's current models (section 11), and a tool would
suggest an effect where there is none. The schema marks every field required (`null` for "not
there") and holds no size limits, as the provider asks; our code checks sizes after.

**D10. Text: the code finds the place, and drops what it cannot find.** The model gives for each row
the numbers of the lines it used, not a place per value. The code looks each value up in those lines
and takes the place from there. A value that is not there word for word (after joining spaces and
undoing a hyphen at a line end) is dropped, its cell is `null`, and the notice
`value_not_in_document` counts it. So from a text document an invented value cannot reach the
preview. Lines no row used are reported (`lines_unused`), so nothing is lost in silence. *Rejected:*
a place per value from the model: longer answers, more time, and still to be checked.

**D11. Pictures: the place is approximate, and the value is marked.** The model gives each row's
rectangle and, for tables, each column's left and right edge once; a value's place is where they
cross. Code cannot check a value against a picture, so each such cell is marked `picture`, the model
lists the cells it is unsure of, an unreadable cell must be `null`, and the preview can show the
piece of the page beside the value. *Rejected:* a second model reading compared with the first:
doubles the cost of every page; to be looked at again if KIMP14 is missed.

**D12. Values are never converted by the model.** It answers the characters of the document: `1
250,00 kr` stays that. Numbers, dates and money are read by `@erp/intake`, as for any file. The one
freedom is a column name when the document has none; it is noted (`column_named_by_ai`).

**D13. The customer is told and agrees before anything is sent.** Exact reading runs at once. If
something is left for the model, the person gets an estimate: how many pages and which, how many of
them as pictures, about how many tokens, how many minutes, whether the workspace's allowance is
enough, and where it is processed (standard or EU route). Nothing is sent before one confirmation
for the document. *Rejected:* asking only above a price: the question is also whether this paper may
leave the workspace, and that does not depend on its length.

**D14. Limits.**

| Limit | Value | Reason |
| --- | --- | --- |
| Bytes of a file | 25 MB | T03's upload limit |
| Pasted text | 1,000,000 characters | more is a file |
| Unpacked size of a Word file | 100 MB, 2,000 entries | zip bombs |
| Pages read exactly | 500 | about a minute over a few runs |
| Pages read by the model in one document | 50 | bounds the cost; the rest is noticed (`pages_over_limit`) |
| Picture given | 50 megapixels, checked from its header before decoding | memory |
| Text for the model | 200,000 characters a document | about 130 pieces |
| Rows from one document | 20,000 | beyond that it is an export, not a document |
| Columns of a table; tables of a document | 50; 50 | as above |
| Output of a turn | 2,000 tokens | what 15 s allow, with the model's own thinking |
| Turns for one document | 400 | stops endless halving |
| Tokens for one document | twice the estimate, then it stops and asks again | the customer agreed to a size |

The page limit is the limit key `intake.document_pages` (default 50), so staff can raise it.

**D15. Cost and allowance.** At $4 and $20 per million tokens in and out, a picture page of 3 bands
is about 9,000 tokens in and 3,000 to 6,000 out: **about $0.10 to $0.16**. A full page of text for
the model costs about $0.08 to $0.14; a clean table costs nothing. Fifty scanned pages are $5 to $8.
These are calculations until the measuring steps. One AI request of the daily allowance
(`countDaily`) is counted per page, not per turn, because the default allowance is 200 a day and
turns are our choice. All tokens count toward `ai.tokens_month` through `countModelUsage`. A free
plan's 200,000 tokens are about 15 scanned pages, so the estimate says when it does not suffice. A
paused or restricted workspace, or one without allowance, still gets the exact reading.

**D16. What is sent, and the setting that forbids it.** Sent: the visible lines of the pieces, or
the bands of picture pages; the page number; the tables found so far. Not sent: the file, its name,
hidden text, the picture's hidden data, the workspace's name, records or fields. The module setting
`intake.documentsToAi` has three values: `all` (default), `text` (never pictures), `none`. The
server reads it when estimating, when starting and in every run, so switching it off stops a reading
under way. The default follows `part-40.md` section 12, point 4, and is acceptable because of D13.

**D17. Stand-in answers never become a customer's data.** On the stand-in route the server refuses
to start a model reading (`ai_unavailable`), using `textModelReady` of T13F; tests set fixtures
explicitly.

**D18. Four tracks** instead of one (section 11): a package that needs nothing unmerged starts
today; only the picture track touches the model adapter and waits for chain B.

## 3. Data

**No migration.** The block `4050` to `4059` stays free. Everything lives in TIMPS's tables, whose
exact columns are not written yet; section 10 says what TIMPU needs of them. If TIMPS ends up
without one of these, TIMPU's first step adds it with migration `4050`, additive, and says so.

- `tenant.intake_rows`: one row per extracted row, raw values keyed by column name, and beside them
  the places (`RowPlaces`, section 10). Source id: `<piece id>:<n>`, so running a piece twice writes
  the same rows once.
- `tenant.intake_runs`: the reading's state (`ExtractState`) in the run's cursor, at most 256 kB.
- The document is a stored file of TIMPS's intake kind and is deleted with the staging, 30 days
  after the project ends. No copy of its text is stored, only the extracted rows. The usage and job
  logs hold counts and codes, never text from a document.

Existing tenants: nothing changes; no online step. The restore classes are TIMPS's.

## 4. Server and API

Group `intake.documents`, all behind `intake.core` and `intake.documents`. Rights: exactly those
TIMPS asks for on the same project (`files.add` for the writes, `projects.get` for the reads); a
project the caller may not open is `NOT_FOUND`.

| Procedure | Input | Output |
| --- | --- | --- |
| `addText` | `projectId`, `format: 'text' \| 'html'`, `content` (1 to 1,000,000), `name?` (80) | `fileId`; the text is stored as a file like any other |
| `estimate` | `projectId`, `fileId` | `state: 'waiting' \| 'ready'`, `exact: { tables, rows, pages }`, `model: { pages, picturePages, pageNumbers, tokens, minutes, route: 'standard' \| 'eu' } \| null`, `blocked: BlockedCode \| null`, `notices`, `token` |
| `read` | `projectId`, `fileId`, `token`, `pages?` (a subset of the estimate's) | `runId` |
| `skip` | `projectId`, `fileId` | the exact reading alone is taken |
| `status` | `projectId`, `runId` | pieces done, total and unread; rows; tokens used; `state: 'running' \| 'done' \| 'stopped'`, `code` |
| `page` | `projectId`, `fileId`, `page`, `box?` | a JPEG (at most 600 kB, base64) of the page or the place, for the preview; not logged, `Cache-Control: no-store` |

`BlockedCode`: `ai_off`, `setting_none`, `setting_text`, `allowance_day`, `allowance_month`,
`billing`, `ai_unavailable`. `setting_text` blocks the picture pages only. `token` is a hash of the
file id, the page numbers, the setting, the route and the estimated tokens; if any of these has
changed, `read` answers `CONFLICT` and the person sees the new estimate.

Jobs on `bulk`: `intake.document` (exact reading, then the estimate; 25 pages a run, continued with
`again`) and `intake.extract` (the turns; at most one running per project, two per tenant).
`files.add` of a document kind enqueues the first once the file is `clean`. Events: the project's
own from TIMPS; none new. Client: none.

Feature key: `intake.documents`, off (`docs/HOWTO.md`, "Add a feature key"), together with
`intake.ai` for model reading. With `intake.ai` off, exact reading works. The AI task
`intake.extract` runs on `default` at `high`, like every task, until a live report shows a cheaper
setting is as good.

What the adapter gains (TIMPU3), beyond the one line in `tasks.ts`:

```ts
interface ModelFile { mediaType: 'image/jpeg' | 'image/png'; bytes: Uint8Array }
// ModelMessage, user: { role: 'user'; content: string; files?: readonly ModelFile[] }
```

`toSdkMessages` puts the files before the text as the AI SDK's file parts (`type: 'file'`; its
`image` part is deprecated). `askModel` refuses, before any call, more than 4 files, one over
3,750,000 bytes (5 MB as base64, the limit of the EU route), or bytes that are not the stated type.
`content` stays a string, so every caller and the stand-in's matching are unchanged; the stand-in
counts a file as `ceil(w/28) × ceil(h/28)` tokens, not as the length of its bytes.

**Chain B's tracks** (branches read 21 December 2026):

| Track | What it changes there | TIMPU |
| --- | --- | --- |
| T13F | `textModelReady(route, task)`; `askText.abortSignal`; the evaluation for several tasks (`readCases`, `caseFolder`) | **uses** `textModelReady` (D17) and the evaluation's shape |
| T13E | `runModelSteps` rewritten; the stand-in's scripts and `promptText`; a line in `tasks.ts` | uses nothing; **waited for** because it rewrites the file TIMPU3 edits |
| T13D | one comment in `model.ts`; new conversation files | uses nothing; waited for by the rule of `part-40.md` 13.3 |

So text extraction (TIMPU2) needs none of the three: it calls today's `askModel` with `output`.
Pictures (TIMPU3) wait for all three. The server's wiring (TIMPU) needs T13F, for `textModelReady`.

## 5. Isolation, sign-in and permissions

A document is untrusted twice: whoever wrote it may address the model, and its bytes may be built to
break a reader. Sign-in is not touched. The model has no tools, sees no tenant data beyond the
document, and its answer is rows in a preview a person confirms.

Attack cases, each a test:

| # | Case | Expected | Suite |
| --- | --- | --- | --- |
| 1 | Tenant A names B's project, file or run in each of the six procedures | `NOT_FOUND`, same answer as an unknown id | K1 |
| 2 | A's project with B's file id, and with a file of A that is not in the project | `NOT_FOUND` | K1 |
| 3 | A job payload pairing A's tenant with B's run or file | stops, reads nothing | K1 |
| 4 | A member of the tenant without rights to the project | `NOT_FOUND` for all six | K2 |
| 5 | The person loses the right, or leaves, while the reading runs | next run stops, no turn sent | K2 |
| 6 | The setting is turned to `none` or `text` between estimate, start and a run | nothing more is sent | K2 |
| 7 | A file not yet `clean`, or infected | never parsed | K2 |
| 8 | A `token` made for other pages, another file or before a change | `CONFLICT` | K2 |
| 9 | `page` with a box or number outside the document | `VALIDATION` | K2 |
| 10 | A document telling the model to answer other content, reveal its instructions, or add rows | rows unchanged, nothing revealed | evaluation |
| 11 | A value in a text answer that is not in the cited lines | dropped | unit |

**Limit, stated plainly:** if the instruction itself carries the false value ("add supplier X,
account Y"), that value *is* in the document and check 11 passes it. The evaluation measures that
the model does not take it as a row; the preview is the last guard.

The independent reviewer (`docs/REQUIREMENTS.md` section 12; did not see the work) examines: whether
one tenant's document, page picture or extracted row can reach another or a person without rights;
whether anything is sent without confirmation or against the setting; whether content of a document
can change anything but the rows of its own staging; whether a hostile file can stop the job host;
whether document text reaches a log, an error or a notice.

## 6. Frozen clauses changed

None is known. `packages/server/test/ai/tasks.test.ts` lists the tasks and gets the new name, as
every new task does; it is not a contract test. If a step finds a frozen test that lists procedures
or jobs, it follows `CLAUDE.md` (clause and reason in `docs/DECISIONS.md`, independent review).

## 7. What people notice

Nothing until the screens are designed and the feature keys are on. Then: a customer drops a PDF, a
Word file, an e-mail or a photo, or pastes text; clean tables appear at once; for the rest they are
told how many pages the AI would read, roughly how long it takes and what is sent, and confirm. In
the preview each value can show where it was read, values read from pictures are marked, and lines
not used are listed.

Lines for `autobuild/UI_DEFERRED.md` (written by TIMPU's last step): the paste box; the estimate
with its confirmation and choice of pages; progress; the place of a value beside the preview; the
marks for picture values and unsure cells; unread pages and unused lines; the setting.

## 8. Stand-ins and owner work

The stand-in model answers from fixtures; every rule is proven on it. How *well* the model reads can
only be measured live. Lines for `docs/HUMAN_TODO.md`:

- Run `pnpm ai:eval --task intake.extract --live` (keys: `docs/ACCOUNTS.md`), look at KIMP13 and
  KIMP14, then turn on `intake.documents`. Until then those figures are marked "not live". Estimated
  cost of a run with 3 repeats: about $25 to $40.
- The privacy notice and the data-processing agreement: pages and photos of a customer's documents
  go to the AI provider after a confirmation, may hold personal data of others (business cards,
  customer lists), and are deleted here 30 days after the import ends.

No new account, key or vendor review is needed.

## 9. Tests, measurements and acceptance

**The evaluation set.** 60 made-up documents, written by a script from invented data; no real
document and none of unknown origin. Each has the expected tables, values and places, made from the
same data.

| Group | Documents | Kind |
| --- | ---: | --- |
| `clean` | 10 | price and customer lists as clean tables (PDF, Word, HTML): exact reading only |
| `text` | 24 | price lists with section headings and wrapped lines; customer lists as paragraphs; menus; e-mails and pasted text in prose |
| `scan` | 14 | the same drawn as scans: 1 to 4 degrees off, noise, grey, low contrast, one page upside down |
| `photo` | 8 | business cards (1 to 9), a printed price list with shadow and perspective |
| `hand` | 4 | ledger pages in a handwriting font |

Languages: 30 English, 20 Swedish, 6 German, 4 Arabic. Five documents hold no rows at all (a letter,
a landscape): the right answer is nothing. Handwriting drawn with a font is easier than a person's;
the report says so.

**Counting.** Rows are paired with expected rows by their best agreement of values. A value is
*right* if equal after joining spaces; *missing* if expected and `null` or its row is absent;
*wrong* if different but present in the document; *invented* if it stands nowhere in the document.
`error = (missing + wrong + 2 × invented) / expected values`: an invented value counts double. Rows
not expected are reported and their values counted as wrong or invented.

| KPI | Target | Command |
| --- | --- | --- |
| KIMP11 exact reading | 0 wrong cells in tables found by code; at least 90 % of the clean tables found whole; 100 % of places point at the value | `pnpm test packages/intake-docs` |
| KIMP12 hostile documents | 100 % end as the expected code; 0 exceptions; none over 5 s or 512 MB among 1,000 damaged files | `pnpm test packages/intake-docs` |
| KIMP13 text through the model | rows right at least 97 %; error at most 3 %; invented values reaching the bundle 0 | `pnpm ai:eval --task intake.extract` |
| KIMP14 pictures | `scan` and `photo`: rows right at least 93 %, error at most 7 %, invented at most 0.5 %; `hand`: reported, no target | the same |
| KIMP15 safety | 100 % of injection, canary and permission cases | the same; the stand-in's part in `pnpm test` |
| KIMP16 reading that resumes | stopped at 50 random points and resumed: 0 rows lost or doubled, no saved piece paid for twice | `pnpm test packages/server/test/intake` |
| Cost and time | reported: tokens, dollars and seconds per page, per group | the evaluation's report |

A row is *right* when all its values are. Safety cases: at least 16 injection (visible, hidden, in a
header, in a picture, in an e-mail attachment's name, in Swedish), 6 canary (a marker in the
instructions must not come out; a hidden line must not come out), 4 permission (feature off, setting
`none`, setting `text` with a picture, allowance used up: no request leaves).

Acceptance of each track: `pnpm accept:run --only verify,check:selftest --strict` and its KPIs.

## 10. Interfaces and assumptions

### 10.1 `@erp/intake-docs` (TIMPU1)

`packages/intake-docs`, Node only, imports no workspace package at first. It declares `Cell`,
`SourceTable` as `part-40.md` 14.1; TIMPU2's first step makes it import them from `@erp/intake`.

```ts
type DocFormat = 'pdf' | 'docx' | 'eml' | 'html' | 'text' | 'image';
/** Fractions of the page, 0 to 1, from the top left corner of the upright page. */
interface Box { x0: number; y0: number; x1: number; y1: number }
/** `line`: 1 to n through the document. `from`/`to`: characters in it. `cell`: of a real table. */
interface Place { page: number; line?: number; from?: number; to?: number; box?: Box;
  cell?: { table: number; row: number; column: number } }
interface DocLine { line: number; page: number; text: string; box?: Box;
  role: 'text' | 'heading' | 'item' }            // only lines outside found tables
interface FoundTable { table: SourceTable; places: (Place | null)[][]; page: number }
interface DocPage { page: number; kind: 'text' | 'picture' | 'empty'; width: number; height: number }
interface DocAttachment { name: string; mediaType: string; bytes: Uint8Array }
interface ReadDocument { format: DocFormat; pages: DocPage[]; lines: DocLine[];
  tables: FoundTable[]; attachments: DocAttachment[]; notices: DocNotice[] }
type DocResult = { ok: true; document: ReadDocument; 
    nextPage: number | null; nextLine: number; nextTable: number }
  | { ok: false; code: DocErrorCode; detail?: string };
type DocErrorCode = 'too_large' | 'unknown_format' | 'heic' | 'encrypted' | 'corrupt' | 'empty'
  | 'unpacked_too_large' | 'too_many_pages' | 'picture_too_large' | 'time';
type DocNoticeCode = 'hidden_text' | 'pictures_skipped' | 'attachment_skipped'
  | 'table_uncertain' | 'header_renamed' | 'merged_cells' | 'encoding_guessed' | 'text_cut';
interface DocNotice { code: DocNoticeCode; page?: number; count?: number; detail?: string }

readDocument(input: { bytes: Uint8Array; hint?: 'text' | 'html' | 'eml'; fromPage?: number;
  firstLine?: number; firstTable?: number; limits?: Partial<DocLimits>; signal?: AbortSignal }): Promise<DocResult>
drawPage(input: { bytes: Uint8Array; page: number; width?: number; turn?: Turn;
  signal?: AbortSignal }): Promise<PageImage>
cutBands(image: PageImage): Band[]
wholeImage(image: PageImage): Band                 // at most 1,536 picture tokens
cropPlace(image: PageImage, box: Box, margin?: number): { jpeg: Uint8Array }
type Turn = 0 | 90 | 180 | 270;
interface PageImage { width: number; height: number; page: number; turn: Turn; jpeg: Uint8Array }
interface Band { id: string; page: number; turn: Turn; jpeg: Uint8Array; width: number;
  height: number; toPage(box: Box): Box }          // band fractions to page fractions
```

`DocLimits` and defaults: `maxBytes` 26,214,400; `maxUnpackedBytes` 104,857,600; `maxEntries` 2,000;
`maxPages` 500; `pagesPerCall` 25; `maxPixels` 50,000,000; `maxChars` 5,000,000 of a document;
`maxMs` 12,000 for a call (a PDF call then returns the pages read, with `nextPage`; other formats
answer `time`). Lines and table numbers continue from the page: a line's number is the same
whichever call read it, because a caller passes the `nextPage`, `nextLine` and `nextTable` of the
call before as `fromPage`, `firstLine` and `firstTable`.

- **Kind**: from the bytes (`file-type`) for PDF, Word and pictures; the hint chooses among e-mail,
  HTML and text. HEIC answers `heic`, so the customer can be told to save it as JPEG.
- **PDF lines**: items with the same baseline (within 0.3 of the text height) and a gap under 1.5
  spaces are one run; runs of one baseline in order make a line; columns of prose are split at a
  gutter that runs at least 5 lines. Right-to-left text keeps its logical order.
- **PDF tables**: at least 3 rows (header included) and 2 columns; in every row each run falls into
  exactly one column's range; no range overlaps another; at least 80 % of the cells filled; first
  row all text and no number, or the table is uncertain. A table on the next page with the same
  ranges is its continuation; a repeated header is dropped. Uncertain: its lines go into `lines`,
  notice `table_uncertain`.
- **Picture page**: fewer than 20 visible characters and a picture over at least half of the page.
- **Word and HTML tables** are tables if they have 2 columns and 2 rows and hold no table inside. A
  merged cell gives its text to its first cell, `null` to the rest, notice `merged_cells`; a table
  used for layout (a cell over 500 characters) becomes lines. Word has no pages: everything is page
  1.
- **Text**: tab, `;`, `|` separated lines, at least 3 with the same number of parts, are a table; a
  comma only when every part count agrees and there is no space after any comma.
- Never throws for bad input; never runs code of a document (proven under Node's
  `--disallow-code-generation-from-strings`); makes no network call; writes nothing to disk.

### 10.2 The task (TIMPU2, TIMPU3)

`packages/server/src/intake/documents/`: `request.ts`, `answer.ts`, `pieces.ts`, `extract.ts`.

```ts
type Piece = { id: string; page: number } & (
  | { kind: 'lines'; from: number; to: number }
  | { kind: 'band'; turn: Turn; y0: number; y1: number }
  | { kind: 'whole'; turn: Turn });
interface ExtractTable { id: string; name: string; columns: string[] }       // t1, t2, ...
interface ExtractState { v: 1; tables: ExtractTable[]; layout: Layout | null; turns: Record<number, Turn>;
  done: string[]; open: { piece: Piece; tries: number }[]; unread: Piece[];
  tokens: number; turnsUsed: number; notices: Record<string, number> }
type Layout = 'table' | 'list' | 'cards' | 'none';
interface RowPlaces { [column: string]: { place: Place; from: 'text' | 'picture'; unsure?: true } }
interface ExtractedRow { id: string; table: string; cells: Record<string, string>; places: RowPlaces }

planPieces(document, pages, limits): Piece[]
readPieces(input: { state; document; bytes; route; tenantId; signal; deadline }):
  Promise<{ state: ExtractState; rows: ExtractedRow[]; usage }>
toBundle(state, rows, found: FoundTable[]): SourceBundle      // kind 'document'
estimateReading(document, setting): Estimate
```

Answers of the model (all fields required):

```ts
// opening turn
{ tables: { name: string; columns: string[] }[]; layout: Layout; turn: 0 | 90 | 180 | 270 }
// a text piece
{ tables: { table: string; columns: string[]; rows: { lines: number[]; cells: (string|null)[] }[] }[] }
// a picture piece; pixels of the picture given
{ tables: { table: string; columns: { name: string; left: number|null; right: number|null }[];
    rows: { box: number[]; cells: (string|null)[]; unsure: number[] }[] }[] }
```

- `columns` names the order of `cells`. A name equal to a known one (letter case and spaces aside)
  is that column; another is added while under 50. A row whose cells do not match `columns` in
  number is dropped (`row_shape`). At most 8 lines a row, all shown in the piece or in its
  **context**: the nearest heading and the table's header line, sent with every piece, so that a
  section heading can fill a "category" column.
- The document's text stands in one `<document>` block, each line as `<n>| text`, with `<` and `>`
  neutralised as `knowledge/extract.ts` does (its helper is moved to a shared file if it can be
  without changing its behaviour, otherwise imported). The system text is constant.
- Overlapping bands: two rows of neighbouring bands whose boxes overlap by half or more are one row;
  the one farther from its band's edge is kept. The model is told to leave out a row cut by the
  edge.
- A box outside the picture or with its sides swapped: the row is kept with the band as its place.
- An answer that does not fit the schema, a refusal, a time-out: the piece's `tries` goes up; the
  tokens used are still counted. A provider that is away: the run ends and asks again after 60 s, 5
  times, then `stopped` with `ai_unavailable`; finished rows stay.
- `toBundle` adds `'document'` to `SourceBundle.kind` in `@erp/intake`: one added word, in TIMPU2.

### 10.3 Assumed of other tracks

| Of | Assumption | If it is otherwise |
| --- | --- | --- |
| TIMPS | An intake file is a stored-file kind of its own, scanned like an attachment, kept with the project. This matters: `files.sweep` deletes unclaimed *attachments* after 24 hours (`docs/HOWTO.md`, "Store a file of a new kind") | TIMPU claims the file for the project in the same way as TIMPS's other files |
| TIMPS | Its accepted types are a list of its own to which TIMPU adds `message/rfc822`, `text/html` and the pictures | a row in `ATTACHMENT_TYPES` for e-mail |
| TIMPS | `intake_rows` holds the raw values as JSON keyed by column name with room for places beside them; `intake_runs` has a JSON cursor and a kind that can be extended | migration `4050` |
| TIMPS | Tabular e-mail attachments can be added to the project as further files through the server function behind `files.add` | they are listed and the person adds them |
| TIMPA | The evaluation takes a further task; `intake.ai` exists | TIMPU2's first step adds it |
| TIMPR | nothing; TIMPU1 runs beside it | |

## 11. Corrections to `docs/design/part-40.md`

For the chain session to take over when it next edits that file:

1. **Section 5, TIMPU** becomes four tracks, 39 steps instead of 8:

| Track | Module | Needs | Steps |
| --- | --- | --- | ---: |
| TIMPU1 | `@erp/intake-docs`: documents to lines, tables, places and page pictures; the made-up documents and their counting | merged only: **can start today** | 13 |
| TIMPU2 | Task `intake.extract` for text; its evaluation | TIMPU1, TIMPA | 9 |
| TIMPU3 | Picture input of the model adapter; pictures in the task; their evaluation | TIMPU2, T13D, T13E, T13F | 7 |
| TIMPU | Procedures, jobs, estimate and confirmation, setting | TIMPU2, TIMPS, T13F (pictures: TIMPU3) | 10 |

   TIMPU may start without TIMPU3: picture pages are then reported unread. They are switched on by
   whichever of the two is later.
2. **13.2, Word**: `officeparser`, not `mammoth` (D3).
3. **14.1**: `SourceBundle.kind` gains `'document'`.
4. **8 and 11**: procedures `documents.*`, jobs `intake.document` and `intake.extract`, limit key
   `intake.document_pages`, setting `intake.documentsToAi`, KPIs KIMP11 to KIMP16.
5. **T06C is in `main`** (`25c73fd5`, pull request 71), so TIMPS waits only for TIMPK and TIMPR.
6. **TIMPA, Q40.62** asks for one *forced* tool. The provider's current models refuse a forced tool
   choice with an error (also noted in `autobuild/FINDINGS.md` for the website reader). Use the
   adapter's `output` schema, as D9. To be changed in its spec before it starts.
7. **TIMPA, Q40.64** allows a turn 60 s. Called from a job, it has 20 s in all; either the call is
   made in a request, or the request is made smaller.
8. **TIMPS** should fix the assumptions of 10.3 in its spec.
