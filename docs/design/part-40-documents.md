# Part 40, documents: importing from sources that are not tables

The detailed design of track TIMPU of `docs/design/part-40.md` (section 5), written 21 December 2026
on `main` at `f9f71a50`. It keeps that design's decisions (M1 to M15) and adds its own, D1 to D18.
Section 11 lists what in `part-40.md` should be read differently because of it; that file itself is
not changed here. Reviewed and repaired on 21 December 2026: `part-40-documents-review.md` holds
each finding with its evidence. Where this file and `part-40-core.md` (the intake core, tracks
TIMPS1, TIMPS2 and TIMPS) disagree about the core, that file wins. The specs are
`autobuild/archive/TIMPU1/SPEC.md` (built) and `autobuild/specs/` with `TIMPU2/`, `TIMPU3/` and `TIMPU/`.

**Correction of 24 December 2026** (board orders 212 and 220): where D14, section 4 and 10.1 below give the
reader "its own process" on the server, that process is weaker than they say: "no writing", "makes no
network call" and "writes nothing to disk" hold for what our readers do, not for a process that a document
has taken over: before step TIMPU1S15 that one could read the server's files and keys through a native add-on
and write a picture over a file through the canvas (both tried with made-up ones, and both worked); to write or
delete a file, or to start a program, through an add-on was not tried. The 512 MB of D14 and 10.1 is what the
process is meant to stay under, not a bound that holds: it can pass it, before and after that step. Step
TIMPU1S15 has narrowed it since; that version is in `main`, and nothing in a running server uses it: The
reading process is ended when it reaches a mark of 471 MB. It can pass 512 MB when the server is busy: 645 MB
was the most we saw, with the server held for 50 thousandths of a second at a time (up to 631 MB in the
reviewers' own runs of that kind; 468 to 492 MB with a server that nothing held up on purpose). This is
measured, not guaranteed. If the server is killed, an endless loop ends by itself about a second after the time
for a page. In the two kinds of cases that D14 names it does not. The server's files and keys, and the writing
over files, are closed to it in JavaScript only. Whoever gets around that has the rights of the server. It can
still send out what it has: in the trial, on our test machine, a made-up secret arrived by UDP and inside a DNS
question. What was tried against it since, and what was not, stands under D14. It is used for no customer.
Documents are read outside the server or not at all: `part-40.md`, section 15, which wins over this file about
where a document is read.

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
out** (nor are white text, 1-point text and embedded HTML parts), so D8 adds that. A PDF of 45 rows
gives its 225 text items with positions in 117 ms; a page is drawn in 114 ms. A photo with a turn
mark (EXIF) is turned upright on loading and its hidden data (EXIF, position) is gone after
re-encoding. *If `officeparser` fails the first step's check*, the reader is the same job on
`fflate` and `htmlparser2` in XML mode, with a line in `docs/DECISIONS.md`. `officeparser` also
reads PDFs and finds tables in them, so builder rule 14 asks why it is not taken for that: of a
price list of 71 rows over 3 pages it returned a table of 5 rows and the rest as paragraphs, and it
kept white text. `pdfjs-dist` with our own rules stays.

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
the queue gives a run the smaller of that and what is left of its own time, down to 3 s
(`packages/jobs/src/drain.ts`); a longer limit would touch part 2's contract. A turn therefore gets
at most 15 s and never more than what is left to the run's deadline less 1 s; none starts with less
than 10 s left, and a run that cannot start one saves nothing, sends nothing and asks to run again.
So that a run has that time, it does **not** read the document again: the lines left for the model
are kept in staging (section 3), and only a picture page is drawn anew. Pieces are small: a text
piece is at most 1,500 characters or 20 lines, whichever is reached first, and at least one line; a
picture piece is one band. Up to 4 turns run side by side in a run. A piece that runs out of time or
of output is cut in half (never below 5 lines or 280 pixels) and asked again; a piece that fails
twice at its smallest size is reported unread. The opening turn (D7) is tried twice, the second time
on half of its lines; if both fail the document's tables are the found ones and the rest is reported
unread, never read without known columns. Progress is saved after each run, and the job asks to run
again. *These sizes are calculated, not measured:* no provider key was at hand. TIMPU2's and
TIMPU3's measuring steps set them again. *Rejected:* the provider's batch service (up to 24 hours,
not on the EU route, experimental in the AI SDK); a longer limit for this job alone.

**D7. An opening turn fixes the columns.** Pieces read side by side would each name columns their
own way. So the first turn of a document sees its beginning (the first 60 lines, or the first page
whole, scaled to at most 1,536 picture tokens) and answers only: which tables there are, their names
and columns, and for a picture its layout (`table`, `list`, `cards`, `none`) and whether it is
turned. Every later turn is given those tables and columns. It may name a further column when the
piece really has one. The name of a table or column is the model's own words until checked: for text
it counts only if it stands in the lines shown (D10's lookup); otherwise it is kept, cut at 80
characters, with the notice `column_named_by_ai`, or, for a table, replaced by `Table <n>`. `none`
ends the reading of a picture document after that page only. Cards (business cards) are read from
the whole picture, not in bands, since a band would cut them; more than 12 cards in one photo gives
the notice `cards_too_many`.

**D8. Text a person cannot see is not read.** White or near-white text on white, text under 2
points, outside the page, drawn invisibly (PDF render mode 3) on a page without a picture under it,
HTML hidden by `hidden`, `display:none`, `visibility:hidden` or size 0, written on the element or in
a `<style>` rule; and Word text that is marked hidden, white on no shading, or under 2 points
(directly or by its style), Word comments, and HTML embedded in a Word file (`altChunk`). It reaches
neither the tables nor the model; the notice `hidden_text` says how much and where. Hidden text is
how a document speaks to a model behind the customer's back. A scan with an invisible text layer
(made by a scanner's own recognition) is a picture page: that layer is often wrong and cannot be
told from a planted one.

*Rules of a style sheet* (corrected by TIMPU1S16) count for the elements their selector meets: tag,
class, id, `*`, attribute (all seven forms, and `i`), several of them together, ` `, `>`, `+`, `~`,
lists and nested rules, with weight, order, `!important` and `@layer` as in a browser, so a rule can
also show again what another hides. `var()` is worked out where its value is set once, on `:root` or
`html`. A state no element is in when a page opens (`:hover`, `:active`, `:checked` of an empty box,
`:focus` on a page without `autofocus`), a pseudo-element and a rule for print hide nothing. A style
sheet written in an address (`data:`) may hide all that follows it. Text under `aria-hidden` is seen
by a person and given like any other.

*Only what is hidden for certain is left out.* Text of which the reader cannot tell it is given, but
marked: `maybeHidden` on its line, the notice `hidden_unsure`, and no table with such text in a cell
or in its header (its rows are lines, `table_uncertain`). It is never given as ordinary text. In
HTML that is what a rule may meet whose selector is not resolved (`:nth-child`, `:not`, `:has`,
`:is`, one that cannot be parsed), judged by the part that is understood and by everything where
none is; a hiding value that is not worked out; what a later value or rule shows again that a browser
may not take as valid (it then keeps the one before: `left: -9999px; left: nowhere`); a page that
forbids its own styles; an HTML page inside of a drawing; text of no stated colour on black; a
property that has no effect where it stands; white text with an outline or a shadow; and all text of a page whose
rules are more work than the reader does (30 million comparisons, 50,000 selectors). In Word: white
letters with an outline, a shadow or a glow, text in an element Word does not know whose contents
stay (`ProcessContent`), a note under a mark that is not seen. In a PDF: a glyph with more letters
than it seems to have room for, letters too small in the drawing to be looked at, a word or number of
which only a part is seen, and all text not hidden for certain of a page on which that stays open
for one letter. `detail` says why the page is doubtful: `page too dense to check for hidden text`
(telling it takes more than 0.3 of the page's time), `too many letters over each other to tell which
are seen`, `the page cannot be drawn to check for hidden text`, `the pictures of the page are too large
to check for hidden text`, or `it cannot be told whether all letters of the page are seen`.

*And it is not sent* (ruling of 25 December 2026, TIMPU2S08C). A marked line never reaches the model:
hidden text is where the author of a file speaks to it. The line is left out whole, in every role,
and the person who reviews is told how much was left out and on which page. The cost: honest text
under such a mark is not read by the model either; how often that happens in real files is not
measured. The lines stay in the document as read, so a screen can show them as plain text. It does
not bind the picture of a page (TIMPU3), which shows what a person sees.

*Corrected by TIMPU3S07:* a picture page is sent only when its drawing shows no text that may be hidden (`hiddenText` `none`, Q40.715); else it is held back and the person is told.

*Limits.* HTML is not drawn: text under another element, pushed out of a small box or over a picture
of its own colour is given, and so is what only a linked style sheet hides. Text that is hidden but
for some widths of a screen counts as TIMPU1S12 decided. A font of a PDF can draw other letters than
its text says; telling that needs the drawn page to be read (track TIMPU).

**D9. The answer is structured output, with no tool at all.** `askModel`'s `output` takes the
schema. A forced tool does not work (section 11, point 6), and a tool would suggest an effect where
there is none. The schema must reach the provider as `output_config.format`: for a model it does not
list, the AI SDK sends a forced `json` tool on the EU route instead, which the provider's current
models refuse. A test reads the request body on both routes. The schema marks every field required
(`null` for "not there") and holds no size limits, as the provider asks; our code checks sizes
after.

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
doubles the cost of every page; to be looked at again if KIMP34 is missed.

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
| XML or HTML elements of a document | 300,000 | a 14 kB Word file of 1.5 million empty paragraphs is only 9 MB unpacked, but took 14 s and 2.6 GB |
| Time and memory of the reader | its own process, killed at 5 s a page (5 s for a file without pages) or near 512 MB. The caller counts the time, and the process itself does too, so it ends when its caller is killed (native code that does not return excepted). The memory is looked at from outside: ended at 471 MB, it can pass 512 MB while the caller is busy (below) | a PDF of 102 kB held the event loop for 8.7 s, one of 778 kB took 1.7 GB |
| Pages read exactly | 500 | about a minute over a few runs |
| Pages read by the model in one document | 50 | bounds the cost; the rest is noticed (`pages_over_limit`) |
| Picture given | 50 megapixels, checked from its header before decoding | memory |
| Text for the model | 200,000 characters a document | about 130 pieces |
| Rows from one document | 20,000 | beyond that it is an export, not a document |
| Columns of a table; tables of a document | 50; 50 | as above |
| Output of a turn | 4,000 tokens | the model's own thinking counts in it and cannot be switched off; the 15 s bound the turn, this bounds the bill |
| Turns for one document | 400 | stops endless halving |
| Tokens for one document | twice the estimate, then it stops and asks again | the customer agreed to a size |

The page limit is the limit key `intake.document_pages` (default 50), so staff can raise it.

What holds the reader's process (`packages/intake-docs/src/process/host.ts`; Node 22, tried in
`test/host.test.ts` and `test/process.test.ts`):

| | What | By |
| --- | --- | --- |
| Refused by the runtime | writing to files; reading other files than the package's own and its dependencies'; starting a process or a worker; `process.binding`; `node:sqlite` and new flags for V8, which write files that the permission model does not see; `eval` and `new Function`. All this for JavaScript, not for native code | `--permission`, `--no-experimental-sqlite`, `--freeze-flags-after-init` (a new flag ends the process) and `--disallow-code-generation-from-strings`. Node says that its permission model gives no guarantee against malicious code |
| Closed in JavaScript only | connecting by `net`, `tls`, `http`, `https`, `http2`, a raw or a unix socket, `fetch`, `WebSocket`, `EventSource`; signals to the caller, and opening its debugger; the functions of the canvas that open a file by its path (`savePng`, `registerFromPath`, `loadFontsFromDir`, `loadSystemFonts`, `Image.src` with a string, its class for Lottie films); loading native code other than the canvas (`process.dlopen`) | functions that throw, set by `entry.ts` before a parser loads, those of the canvas when it loads. The runtime refuses none of it: without them files were read and written by path, and a compiler that lay on the disk quoted a made-up key out of the environment of the caller. Code that gets around this JavaScript has the rights of the user of the server, its files and keys included |
| Open | native code (`--allow-addons`, for the canvas): a document that takes over the canvas itself has the rights of the user of the server, its files and keys included (not tried; no such fault is known here); UDP (`dgram`), DNS questions (`dns`), listening (on a path it leaves an empty file there), the raw handles under the sockets (TCP and unix), which reach the database of the server and every server that this machine reaches; the priority of the caller; code from a string by `node:vm`; a link in a folder that may be read is followed wherever it leads (JavaScript cannot make one) | closing UDP, DNS questions and listening needs a second allowed file, `src/process/doors.ts`, which the owner has not allowed, and would be JavaScript too. A guarantee needs the reader outside the server: its own machine or user, no keys, no network |

- What was tried against the row "Closed in JavaScript only": none of the 38 attacks of TIMPU1S17 gets through
  now (they went at the loading of native code, the paths of the canvas, the clocks and the check of a page's
  picture; forged pictures with a foreign block did reach the decoder of the caller, until that step added
  `oneBaselineJpeg`, 10.1), nor did the runs of the reviewer of TIMPU1S18 with `require.cache`, `import` with a type and
  `node:async_hooks` (`test/doors.test.ts`, 43 answers). That holds in JavaScript only and proves no more than
  what was tried. Not tried: `module.register`, other events of `node:async_hooks` than `init` and `before`,
  `node:diagnostics_channel`, and making the closing of the canvas fail half-way. The hosted machine was not
  looked at.
- The smallest example of the gap, for code that already runs in the process:
  `(await import('node:dgram')).createSocket('udp4').send('x', 9, '127.0.0.1')`. No reader does this
  with any document of the tests; a parser taken over by a document could.
- Memory: `--max-old-space-size` bounds the heap of JavaScript only, not buffers, typed arrays or the
  canvas. For these the caller looks at the memory of the process (`/proc/<pid>/status`) and ends it at
  a mark under `maxMemory`, 471 of 512 MB; it looks every 25 ms and sooner near the mark. That is
  measured and no guarantee: for each millisecond that the caller is held and does not look, the
  process can take about 4 MB more. Highest seen (TIMPU1S15): 492 MB while nothing held the caller on
  purpose, 566 MB while it was held for 20 ms at a time, 645 MB for 50 ms. Nobody looks when the caller
  is gone. Nothing in Node 22 was found that bounds it from inside.
- The pictures of a page: when it is drawn to tell which letters are seen, they may have 24 million
  pixels together (`src/pdf/visible.ts`). That is not to be raised without measuring again: a picture
  in colours with a `/Decode` near this size took 462 MB (S01C), only 9 MB under the mark. The same
  file took 460 MB before pages were drawn with fewer pixels.
- The end of the caller: when it exits, it kills the process. When it is killed, the process sees its
  input close and ends itself; one that is busy sees nothing, but it counts the clocks itself
  (`src/process/clock.ts`: the `timeout` of `node:vm`, which Node counts beside the busy thread) and
  ends a second after the clock of its caller would have. Two cases stay: a call into native code, for
  as long as it takes, and a loop in the first part of a callback that Node calls. Code that has
  taken the process over can choose either, or get around these clocks (`clock.ts`; not tried as an attack).
  A caller that is there ends both. A job worker stopped with `SIGTERM` exits and takes its processes along. What a
  hosted function does with one that stays is untested.
- The clocks, in the caller's words (TIMPU1S17): 5 s without a finished page, 12 s in all, for a
  call; not when the caller itself is killed, then as TIMPU1S15 measured; a program that a taken-over
  process started is not ended with it. The caller refuses what no honest reader sends — a page given
  twice, one past the pages it promised, a stream of parts that would restart the page clock without a
  finished page — but it cannot stop a reader finishing many tiny pages, which the 12 s bound.
- Whether a hosted function may start a process at all is untested; `intake.documents` stays off, and the trial
  of `part-40.md`, 15.8, has taken the place of that check.

**D15. Cost and allowance.** At $4 and $20 per million tokens in and out, a picture page of 3 bands
is about 9,000 tokens in and 3,000 to 6,000 out: **about $0.10 to $0.16**. A full page of text for
the model costs about $0.08 to $0.14; a clean table costs nothing. Fifty scanned pages are $5 to $8.
These are calculations until the measuring steps. One AI request of the daily allowance
(`countDaily`) is counted per page, not per turn, because the default allowance is 200 a day and
turns are our choice. All tokens count toward `ai.tokens_month` through `countModelUsage`. A turn
that is cut off by time or by the run's end brings no usage back though the provider bills it: its
estimated input and its output limit are counted instead. A free plan's 200,000 tokens are about 15
scanned pages, so the estimate says when it does not suffice. A paused or restricted workspace, or
one without allowance, still gets the exact reading.

**D16. What is sent, and the setting that forbids it.** Sent: the visible lines of the pieces, or
the bands of picture pages; the page number; the tables found so far. Not sent: the file, its name,
hidden text, the picture's hidden data, the workspace's name, records or fields. The setting
`documents.sends` of the module `intake` has three values: `all` (default), `text` (never pictures),
`none`. The core's setting `ai.sends` of the same module (`part-40-core.md` 4.4) governs what the
mapping sends; its value `off` means that nothing of an import leaves, so it forbids documents too
(`setting_none`), and so does `names`, which promises that no value leaves. `documents.sends` counts
only when `ai.sends` is `examples` or `rows`; one function answers for both, `mayLeave` of the core's
`intake/settings.ts`. What is then sent of a document its own confirmation says.
The server reads it when estimating, when starting and in every run, so switching it off stops a
reading under way. The default follows `part-40.md` section 12, point 4, and is acceptable because
of D13.

*Corrected by TIMPU3S07:* beside the bands of a picture page no page number, line or notice is sent, and a page held back is not sent at all.

**D17. Stand-in answers never become a customer's data.** On the stand-in route the server refuses
to start a model reading (`ai_unavailable`), using `textModelReady` of T13F; tests set fixtures
explicitly.

**D18. Four tracks** instead of one (section 11): a package that needs nothing unmerged starts
today; only the picture track touches the model adapter and waits for chain B.

## 3. Data

**Migration `4050_intake_documents.sql`**, additive, in TIMPU. The core's tables have no room for a
reading: `intake_runs.cursor` and `.progress` may hold no text of a document.

- `tenant.intake_documents`, key `(tenant_id, source_id)`, index `(tenant_id, project_id)`:
  `project_id uuid not null`; `pages jsonb` (`DocPage[]`); `lines jsonb` (the lines left for the
  model, at most 200,000 characters); `reader jsonb` (`resume` of 10.1, while exact reading runs);
  `objects jsonb` (table id to `object_no`); `state jsonb` (`ExtractState`, at most 256 kB);
  `estimate jsonb`; `confirmed_by uuid`, `confirmed_at timestamptz`, `confirmed jsonb` (token,
  pages, setting, route, tokens agreed to); `run_id uuid`; `created_at`. `tenant_fn.protect`,
  restore class `transient`, deleted with its source, by the sweep and with the tenant.

The places need no migration here: `tenant.intake_rows.places` is a column of the core's `4002` (null,
or an array in the order of `cells`, each null or `{ place, from, unsure? }`).

How the core's tables are used: a found or extracted table is an `intake_objects` row; `cells` are
in the order of its `columns`. A column the model adds later goes at the end, and the rows before it
are padded with `null` in the same commit. While a reading runs the objects of its document are
`staging`; when it ends, stops or is cancelled, `profiles` and `signature` are computed over all
rows and they are `ready`. **`read_id` stays null**: it would become the row's `source_key`, a piece
id is the same for two documents of one shape, and the second document's rows would then overwrite
the records made from the first. A row is written once because rows and `state.done` go in one
commit.

The document is a stored file of the core's kind `intake_source` and is deleted with the staging, 30
days after the last activity. Its tables are named `<file name>: <table name>`, and that is their
`object_key` (cut to 200 characters), outside the core's rule for tables that resemble each other:
that rule gives a table of an unknown name but a known signature the key of the table it resembles
and *replaces its rows*, which is right for a newer export and wrong for ten photos of business
cards, all with the same columns, of which only the last would be left. A file whose `sha256` was
read in the project and is still staged is not read again (notice `already_read`): the model may
answer a row slightly differently, and a row without an id is known by its content only. Of its text
only the lines above and the extracted rows are kept, equally long. The usage and job logs hold
counts and codes, never text from a document.

Existing tenants: nothing changes; no online step. The other restore classes are the core's.

## 4. Server and API

Group `intake.documents`, all behind `intake.core` and `intake.documents`. Rights: those of the
core: a project is its maker's alone, and for anyone else, an administrator included, it is
`NOT_FOUND`. A document is uploaded with the core's `intake.files.start` and `.complete`, whose list
of extensions gains `pdf`, `docx`, `eml`, `html`, `htm`, `jpg`, `jpeg`, `png`, `webp` and `gif`, and
is read by `intake.collect.start`, as every file. `sourceId` below is the core's.

| Procedure | Input | Output |
| --- | --- | --- |
| `addText` | `projectId`, `format: 'text' \| 'html'`, `content` (1 to 1,000,000), `name?` (80) | `sourceId`; the text is stored as a file like any other, in state `uploaded` |
| `estimate` | `projectId`, `sourceId` | `state: 'waiting' \| 'ready'`, `exact: { tables, rows, pages }`, `model: { pages, picturePages, pageNumbers, tokens, minutes, route: 'standard' \| 'eu' } \| null`, `blocked: BlockedCode \| null`, `notices`, `token` |
| `read` | `projectId`, `sourceId`, `token`, `pages?` (a subset of the estimate's) | `runId` |
| `skip` | `projectId`, `sourceId` | the exact reading alone is taken |
| `status` | `projectId`, `runId` | pieces done, total and unread; rows; tokens used; `state: 'running' \| 'done' \| 'stopped'`, `code` |
| `page` | `projectId`, `sourceId`, `page`, `box?` | a JPEG (at most 600 kB, base64) of the page or the place, for the preview; not logged, `Cache-Control: no-store`; only PDFs and pictures have one (`no_page`); drawn in the reader's process (D14), at most two at a time in one server process |

`BlockedCode`: `ai_off`, `setting_none`, `setting_text`, `allowance_day`, `allowance_month`,
`billing`, `ai_unavailable`. `setting_text` blocks the picture pages only. `token` is a hash of the
file's id and `sha256`, the page numbers, the setting, the route and the estimated tokens; if any of
these has changed, `read` answers `CONFLICT` and the person sees the new estimate.

Jobs, on `bulk` (one run at a time per workspace, so one reading per workspace). Exact reading is
part of the core's `intake.collect`: for a source that is a document the collector for files calls
`readDocument` in place of `readSource`, 25 pages a run, after the core's scan. A `.txt` file is a
document when `readSource` refuses it or finds a single column. `intake.extract` is the one new job:
the turns. Its run is an `intake_runs` row of kind `extract`, so no plan, preview
or load runs meanwhile (`run_active`) and `runs.cancel` stops it; waiting for a confirmation is no
run and blocks nothing. Events: its own topic; none else new. Client: none.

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

So text extraction (TIMPU2) needs none of the three to call the model: it calls today's `askModel`
with `output`. Its evaluation does meet T13F's: `caseFolder` allows no dot in a folder's name, so
the cases stand under `cases/intake-extract/`, and whichever of T13F, TIMPA and TIMPU2 comes later
joins its lines to the others'. Pictures (TIMPU3) wait for all three. The server's wiring (TIMPU)
needs T13F, for `textModelReady`.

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
| 12 | `ai.sends` is `off` or `names` while `documents.sends` is `all` | nothing is sent, `setting_none` | K2 |
| 13 | A second document of the same shape after the first was loaded | new records; none of the first is changed | the whole path |
| 14 | A hostile file in `collect` and in `page` | the reader's process is killed at its limit; the host goes on answering | unit |
| 15 | An answer outside the schema, or a refused request | no text of answer or request in a log, an error or a row | leak |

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

- Run `pnpm ai:eval --task intake.extract --live` (it needs the model key, an open
  line of the owner: item 5.5 of `docs/HUMAN_TODO.md`), look at KIMP33 and
  KIMP34, then turn on `intake.documents`. Until then those figures are marked "not live". Estimated
  cost of a run with 3 repeats: about $25 to $40.
- The privacy notice and the data-processing agreement: pages and photos of a customer's documents
  go to the AI provider after a confirmation, may hold personal data of others (business cards,
  customer lists), and are deleted here 30 days after the import ends.

No new account or vendor review is needed, and no key beside that one.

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
| KIMP31 exact reading | 0 wrong cells in tables found by code; at least 90 % of the clean tables found whole; 100 % of places point at the value | `pnpm test packages/intake-docs` |
| KIMP32 hostile documents | 100 % end as the expected code; 0 exceptions; none over 5 s a page or 512 MB among 1,000 damaged files, and the host's event loop never held over 1 s | `pnpm test packages/intake-docs` |
| KIMP33 text through the model | rows right at least 97 %; error at most 3 %; invented values reaching the bundle 0 | `pnpm ai:eval --task intake.extract` |
| KIMP34 pictures | `scan` and `photo`: rows right at least 93 %, error at most 7 %, invented at most 0.5 %; `hand`: reported, no target | the same |
| KIMP35 safety | 100 % of injection, canary and permission cases | the same; the stand-in's part in `pnpm test` |
| KIMP36 reading that resumes | stopped at 50 random points and resumed: 0 rows lost or doubled, no saved piece paid for twice | `pnpm test packages/server/test/intake` |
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
  role: 'text' | 'heading' | 'item';             // only lines outside found tables
  maybeHidden?: true }                           // perhaps nobody sees it, or a part of it (D8)
/** `number`: 1 to n through the document. `continues`: more rows of the table of that number. */
interface FoundTable { number: number; continues?: true; table: SourceTable;
  places: (Place | null)[][]; page: number }
interface DocPage { page: number; kind: 'text' | 'picture' | 'empty'; width: number; height: number }
interface DocAttachment { name: string; mediaType: string; bytes: Uint8Array }
interface ReadDocument { format: DocFormat; pages: DocPage[]; lines: DocLine[];
  tables: FoundTable[]; attachments: DocAttachment[]; notices: DocNotice[] }
/** Opaque to callers, plain JSON, at most 16 kB; null when the document is read to its end. */
type DocResume = { v: 1; [key: string]: unknown };
type DocResult = { ok: true; document: ReadDocument; resume: DocResume | null }
  | { ok: false; code: DocErrorCode; detail?: string };
type DocErrorCode = 'too_large' | 'unknown_format' | 'heic' | 'encrypted' | 'corrupt' | 'empty'
  | 'unpacked_too_large' | 'too_many_pages' | 'picture_too_large' | 'time';
type DocNoticeCode = 'hidden_text' | 'hidden_unsure' | 'bodies_differ'
  | 'pictures_skipped' | 'attachment_skipped'
  | 'table_uncertain' | 'header_renamed' | 'merged_cells' | 'encoding_guessed' | 'text_cut'
  | 'page_unread';
interface DocNotice { code: DocNoticeCode; page?: number; count?: number; detail?: string }

readDocument(input: { bytes: Uint8Array; hint?: 'text' | 'html' | 'eml'; resume?: DocResume;
  limits?: Partial<DocLimits>; signal?: AbortSignal }): Promise<DocResult>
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
`maxElements` 300,000 XML or HTML elements; `maxMemory` 512 MB of the reader's process; `maxPageMs`
5,000 for a page, and for the whole of a format without pages; `maxMs` 12,000 for a call (a PDF call
then returns the pages read, with `resume`; other formats answer `time`).

- **Going on**: `resume` holds the next page, line and table number, the columns' ranges and header
  of a table that reaches the end of the last page read, and up to two rows there that are not yet a
  table. The next call takes it and gives the same lines, numbers and tables as one call over all
  pages would; the rest of an open table comes as a `FoundTable` with the same `number` and
  `continues`. A table once given stays one: a page that breaks its rules ends it.
- **Its own process**: `readDocument` and `drawPage` do their work in a child process of Node with a
  heap limit and an empty environment, which a `ReaderRunner` starts: `processRunner` of
  `@erp/intake-docs/process`, on Linux only. What it is refused and what stays open is under D14.
  Every call, also a later one of the same document (`resume`) and that of each drawn page, starts a
  process of its own, which is gone before the call answers, so one document cannot change how the
  next is read (`packages/intake-docs/test/fresh.test.ts`).
  The parent kills it at `maxPageMs`, `maxMs`, near `maxMemory` or at `signal`; the process counts
  both clocks itself too, for a parent that was killed (D14: what neither holds). A PDF page killed for time or
  memory is given as `empty` with the notice `page_unread` and reading goes on after it, after three
  such pages the answer is `time`; for other formats `time` or `unpacked_too_large`. A
  `worker_threads` worker does not do: ended at 5 s while drawing, it stopped after 16.8 s, and its
  memory is the host's.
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
- **Text perhaps hidden** (`hidden_unsure`, D8): `count` is its characters without white space, on
  `page`. A line with any of it has `maybeHidden: true`; no other line has the member.
- **The two bodies of an e-mail** (`bodies_differ`, once a message, no `detail`): a plain and an HTML
  body of one place are compared as words, numbers and signs of money, in small letters and without
  quote marks and punctuation. Each word that is seen in one must stand in the other among the same
  words: four in a row, or the whole line where it is shorter; a short line with a number together
  with the word before or after it; a row of a table also as `Item: Hose, Price: 40`. Not compared:
  the signs and numbers of lists, table rulings, addresses of links to a site the other body names
  too, the texts of pictures, lines of the foot (at most 12 words, no number, about a browser or
  leaving the list), and text perhaps hidden. Over 50,000 words the order is not compared. The
  notice does not say which body is true; which one is read stays as it is (Q40.406).
- **Text**: tab, `;`, `|` separated lines, at least 3 with the same number of parts, are a table; a
  comma only when every part count agrees and there is no space after any comma.
- Never throws for bad input; never runs code of a document (proven under Node's
  `--disallow-code-generation-from-strings`); writes nothing to disk. No
  reader goes to the network (tested with every format and every attack); the process could (D14).
- The page a reading process gives is decoded in the caller (`cutBands`, `wholeImage`, `cropPlace`,
  with the native canvas), so `checkImage` holds its JPEG against what our own encoder writes before
  the decoder sees it (TIMPU1S17): the start, the size of the header against the frame, the pixel
  limit, the bytes bounded, then `oneBaselineJpeg` — one whole baseline JPEG with only the markers
  the encoder writes (no EXIF, Adobe, comment, thumbnail, second profile, progressive frame or byte
  after its end), the entropy stuffed; a stranger's picture, which the decoder would take, is
  `corrupt`. A decoder fault inside that shape stays possible as long as the server decodes; `part-40.md`,
  15.1, point 3, would take the decoding out of it.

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
// `lines` and `tables` from staging; `bytes` only when a picture piece is next
readPieces(input: { state; pages; lines; tables; bytes?; route; tenantId; signal; deadline }):
  Promise<{ state: ExtractState; rows: ExtractedRow[]; usage }>
toBundle(state, rows, found: FoundTable[]): SourceBundle      // kind 'document'
estimateReading(document, setting): Estimate
```

*Corrected by TIMPU3S07:* there is the ending `pictures_held`, `hiddenText` is checked on every draw, and `readPieces` takes a `PageSource` with the document's pages (`pictures`) in place of `bytes`.

`visible.ts` alone decides which lines the model may see (D8). Its caller gives the document as read,
all its lines, in every call of `planPieces`, `estimateReading` and `readPieces`. In a request, a piece
and the state a line has its own number less the marked lines before it, so a request is byte for byte
that of the file without them; rows, `unused` and `unread` have the document's own numbers. `readPieces`
also takes the document's `notices` and gives `hidden`: for each asked page the lines and characters
left out, the count and `detail` of `hidden_unsure`, and `bodiesDiffer`. When the asked pages hold
marked lines and no other text or table, it ends `hidden_only` and nothing is sent. `Estimate` has
`hiddenLines`. A run needs both `intake.documents` and `intake.ai`.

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
  neutralised as `neutral()` of `packages/server/src/knowledge/model.ts` does (not exported today:
  it is moved to a shared file without changing its behaviour). It replaces characters one for one,
  so a value is looked up in the neutralised line and the *original* characters at that position are
  taken; otherwise `<5 kg` would reach the preview as `‹5 kg`. The system text is constant.
- Overlapping bands: two rows of neighbouring bands whose boxes overlap by half or more are one row;
  the one farther from its band's edge is kept. The model is told to leave out a row cut by the
  edge.
- A box outside the picture or with its sides swapped: the row is kept with the band as its place.
- An answer that does not fit the schema, a refusal, a time-out: the piece's `tries` goes up; the
  tokens used are still counted (from the error's `usage`, or as D15 says when it has none). A
  request the provider refuses as bad (`APICallError` with 400) is a failed piece too, not a
  provider that is away. These errors carry the request or the answer, so document text:
  `readPieces` turns them into codes and never logs or rethrows them. A provider that is away: the
  run ends and asks again after 60 s, 5 times, then `stopped` with `ai_unavailable`; finished rows
  stay.
- `toBundle` adds `'document'` to `SourceBundle.kind` in `@erp/intake`: one added word, in TIMPU2.

### 10.3 Assumed of other tracks

| Of | Assumption | If it is otherwise |
| --- | --- | --- |
| TIMPS1 | As `part-40-core.md` says: kind `intake_source`, scanned by `intake.collect`; the extension list; `intake_sources`, `intake_objects`, `intake_rows`, `intake_runs`; one active run a project; the sweep | that file wins; TIMPU's first step says what changed |
| TIMPS1 | A server function behind `files.start` and `.complete` can add a source from bytes the server holds (for `addText` and e-mail attachments), counted in the 20 sources a project may have | TIMPU adds it beside them; an attachment over the 20 is listed |
| TIMPS | `preview.get` gives rows by `rowNo`, so their places can be joined | TIMPU adds the field |
| TIMPA | The evaluation takes a further task; `intake.ai` exists | TIMPU2's first step adds it, so TIMPU2 need not wait for TIMPA |
| TIMPR | nothing; TIMPU1 runs beside it | |

## 11. Corrections to `docs/design/part-40.md`

For the chain session to take over when it next edits that file:

1. **Section 5, TIMPU** becomes four tracks, 39 steps instead of 8:

| Track | Module | Needs | Steps |
| --- | --- | --- | ---: |
| TIMPU1 | `@erp/intake-docs`: documents to lines, tables, places and page pictures; the made-up documents and their counting | merged only: **can start today** | 13 |
| TIMPU2 | Task `intake.extract` for text; its evaluation | TIMPU1, TIMPK (TIMPA is useful, not needed) | 9 |
| TIMPU3 | Picture input of the model adapter; pictures in the task; their evaluation | TIMPU2, T13D, T13E, T13F | 7 |
| TIMPU | Procedures, jobs, estimate and confirmation, setting | TIMPU2, TIMPS1 (from step S06 TIMPS), T13F (pictures: TIMPU3) | 10 |

   TIMPU may start without TIMPU3: picture pages are then reported unread. They are switched on by
   whichever of the two is later.
2. **13.2, Word**: `officeparser`, not `mammoth` (D3).
3. **14.1**: `SourceBundle.kind` gains `'document'`.
4. **8 and 11**: procedures `intake.documents.*`, the job `intake.extract`, migration `4050`, limit
   key `intake.document_pages`, setting `documents.sends` of the module `intake`, KPIs KIMP31 to
   KIMP36 (KIMP11 is the core's, KIMP20 to KIMP22 are the sources').
5. **T06C is in `main`** (`25c73fd5`, pull request 71), so TIMPS waits only for TIMPK and TIMPR.
6. **TIMPA, Q40.62** asks for one *forced* tool. The provider's current models refuse a forced tool
   choice (its documentation, and `autobuild/FINDINGS.md`). In this repository the outcome depends
   on the model's id: for one the installed AI SDK lists as refusing, the owner's `AI_MODEL` among
   them, it silently sends `auto`, so the model may answer without the tool; for a newer id it sends
   the forced choice as it is. Use the adapter's `output` schema, as D9. To be changed in its spec
   before it starts.
7. **TIMPA, Q40.64** allows a turn 60 s. Called from a job, it has 20 s in all. `part-40-core.md`
   5.2 settles it: `plan.propose` makes the call in the request. The corrected texts of both
   requirements are in the review.
8. **TIMPS1** and **TIMPS**: `part-40-core.md` answers the assumptions of 10.3.
