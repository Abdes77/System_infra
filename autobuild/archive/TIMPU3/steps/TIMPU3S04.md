# TIMPU3S04 · Reading picture pages and mixed documents

## Outcome

`readPieces` reads scans and photos beside text: it looks at the first picture page, asks band by band or card photo by card photo, turns a page that lies wrong, stops and goes on like the reading of text, and keeps to budget, time and allowance. A page whose drawing may show text that a person cannot see is not sent, and the person is told, also when that is every page. (Q40.451, Q40.452, Q40.454, R-HIDDEN)

## Read

- packages/server/src/intake/documents/: extract.ts, whole; pictures.ts, picture-pages.ts, picture-request.ts, picture-answer.ts, join.ts, visible.ts, types.ts, estimate.ts; autobuild/reports/TIMPU3S03A.md and TIMPU3S03B.md, `Interface:`
- docs/design/part-40-documents.md: D5, D6, D7, D8, D13, D15, D16
- packages/server/test/intake/documents/extract-support.ts, extract.test.ts, extract-resume.test.ts, extract-errors.test.ts, visible.test.ts from line 360

## Owns

- packages/server/src/intake/documents/: extract.ts, types.ts, visible.ts, and the files of TIMPU3S03A and S03B where a fault of theirs shows (say which, under `Repaired:`); a new picture-loop.ts if extract.ts grows too long
- packages/server/test/intake/documents/: picture-support.ts, pictures.test.ts, pictures-resume.test.ts, pictures-hidden.test.ts (all new); docs/DECISIONS.md

## Do not change

- The existing tests: every one passes unchanged; a document read without `pictures` gives the same requests, state, rows, endings and results as today (visible.test.ts, "a file of marked lines only", among them). packages/server/src/adapters, packages/intake-docs, packages/server/test/ai-eval.
- `src` never imports page-source.ts or anything but types of `@erp/intake-docs`.

## Interfaces

```ts
// extract.ts, ReadInput gains
pictures?: { source: PageSource; pages: readonly DocPage[] };   // DocPage[] of the whole document
// Ending gains
| 'pictures_held' // no turn was needed or allowed: every page left was held back, `hidden` says why: final
// types.ts, ExtractState: `open` becomes { piece: Piece; tries: number }[]; new, only present once a picture page was planned:
pictures?: Record<number, PicturePage>;
interface PicturePage { rows: number; draws: number; lookTries: number; layout?: Layout; looked?: true; width?: number; height?: number;
  planned?: true; held?: 'some' | 'unknown'; out?: true }
// HiddenPage gains
held?: 'some' | 'unknown';       // a picture page that was not sent
```

Without `pictures` nothing changes: picture pages are passed over silently, as now. The turn of a page stands in `state.turns`.

## The hidden rule (R-HIDDEN)

1. `hiddenText` is known only once the page is drawn. So it is looked at **on every draw** (look, bands, strips), after `checkDrawn` says `fits` and **before any turn with that picture**. Only `'none'` goes on. `'some'` holds the page back as `some`; `'unknown'`, a missing field and any other value hold it back as `unknown`.
2. Held back means: no further turn of this page, also not with a picture drawn earlier in the run; its open and planned pieces are dropped; `held` stands in the state; one `unread` entry `{ page, kind: 'whole', turn: 0 }`; the notice `pictures_held_back` once for the page. Rows that an earlier drawing with `none` gave stay.
3. Every run judges every page it still has to ask anew, from its own drawing. The rule wins over what the state holds: pieces that stand in `state.open` for a page held back, not chosen, or not to be sent by today's setting are dropped before anything is drawn. A page held back is not drawn again in this reading; a new reading (`startState`) judges it afresh.
4. **The person is told in every run**, from the state: `hidden.pages` has the page with `held` (beside `lines`, `characters`, `unsure`, 0 where there is nothing else). `some` and `unknown` stay apart: nobody is told "hidden text" where it was only not known. A second run counts and lists nothing twice.
5. Endings. `hidden_only` as today, state unchanged, but only when no picture page may be asked. When nothing is left, the reading used no turn at all, no found table stands on an asked page and at least one page is held: `pictures_held`. Anything else that is finished: `done`. So a file of scans whose reader says `unknown` ends `pictures_held` with 0 turns, 0 requests counted and each page told.
6. No line, notice or `detail` goes along with a picture. `visible.ts` stays the one place for lines; the test of `hiddenText` is **one** function, beside it.

**The limit goes into docs/DECISIONS.md, word for word:** `- TIMPU3S04: The rule on hidden text in pictures knows text objects of the file only (hiddenText, Q40.715): faint writing inside a scan or a photo is not found and does not hold a picture back. What bounds it: the model has no tools, every value from a picture is marked as not checked, and nothing is written before a person confirms.`

pictures-hidden.test.ts, titles `hidden:`, at least 14, with a made-up source: each of `none` (is asked), `some`, `unknown`, missing, nonsense; held at the look, at the bands (the look said `none`), at the strips of a later run; one of three pages held (the others are read); all held (`pictures_held`, told, nothing counted); all held and run again (same `unread`, notices and `hidden`); a page of marked lines beside a held one (both told); marked lines beside a page that is asked (`done`, both told); an open piece of a held page in the state is not drawn; the requests of a mixed document with and without marked lines are byte-equal, pictures included.

## The loop

**Which pages.** `pictureChoice`. `notSent` goes into `unread` with `pictures_not_sent`, `over` with `pages_over_limit`, a page without a `drawnWidth` with `pieces_unread`; each once.

**One run**, after the refusals of today (nothing is drawn before they pass):
1. **Text opening**, as today, when text pieces are left and `state.layout` is null. If it fails twice only the text pieces are given up.
2. **A look** (one turn, alone): the whole picture, for a tall page (`isTall`) the strip of its first band; `buildPictureOpening` with the known and the found tables, `checkPictureOpening`. Needed (a) for the first picture page, and for the next one while no looked page has a layout other than `none`; (b) for a page not looked at whose pieces are all answered and gave no row, **or whose `whole` piece failed at its smallest**: its own look. A look that fails is tried once more (`openingTries` in all); then the page is `unread` and the next page has its turn.
   - After (a) the page's turn and layout hold for it and, as the assumption, for the later pages. The look was drawn at turn 0; with another turn in the answer the page is drawn anew at that turn.
   - After (b) with another turn, its pieces are asked at that turn, once. With the same turn: `none` ends the page; for a failed `whole` piece a layout other than `cards` plans its bands, and `cards` leaves the piece `unread`; a page without rows is done.
   - `none` after (a): the page is done with no rows. When the asked pages are picture pages only and it is the first one looked at, the document ends: the later pages go into `unread` (`pieces_unread`), so that nobody thinks they were read.
3. **Pieces**, up to four side by side, text and pictures in one order: by page, then by line or top row. `cards`: the page's `whole` piece (a tall page: its bands); `table` and `list`: its bands (`cut: 'bands'`; with another `bandRows` in `limits` the strips of `bandStrips`). They go into `state.open` when the page is drawn for them the first time; a later run asks the source for just the strips still open (at most `stripsPerDraw` a draw).

**Drawing.** `width` is `drawnWidth` at the page's turn; it and the drawn height are kept in the page's state for that turn, so that strips stay the same rows in every run. Each `source.draw` has one `cut`: the look, the bands and new strips are separate draws. **At most one draw for a page, turn and cut in a run.** Pages are drawn one at a time, never two at once, before the turns that need them. A picture at hand serves the whole run and is dropped once its piece is answered; nothing of it is in the state or the result.
- **`draws`** goes up by one with every call of `source.draw`, whatever its `cut` and outcome, and back to 0 when a turn with a picture of the page is sent. At `drawTries` without a turn the page (what is open of it) is `unread`.
- **On arrival**, before anything else: `checkDrawn`. `other` is asked again in the next run, like `again`; `refused` gives this page up at once. The run goes on with the other pages; a wrong or refused picture never ends it as `away`. With nothing else to do it ends `more`.
- A further page is drawn only with `minTurnMs + drawMs` left; the first one with `minTurnMs`. No turn starts with less than `minTurnMs` left: the run ends `more` and the next one draws again.
- `NoPictureError` `again`: the next run; `never`: given up at once. Any other rejection counts as `again`, and its words are neither kept nor logged. The run's signal, and the end of its time, end a drawing.

**Failing.** A band that fails is halved with `halveBand`; its halves are strips of the same page and turn. At its smallest it is asked once more and then unread, as a line piece today; `whole` too, but see 2(b). Halves made in this run are drawn in it only if the time rule allows.

**Money.** The worst cost of a picture turn is `requestTokens` (with its kind) plus `pictureTokens` of the picture plus `outputTokens`. Budget, daily allowance (one request a page, whatever its looks, bands and halves), month, turns and rows as today, over text and pictures together.

**Message.** One user message, its text and `files: [the JPEG]`, `output: openingSchema` or `pictureSchema`, `tools: {}`, `maxRetries: 0`.

**Rows** count for `state.pictures[page].rows`; `given()` leaves picture places as they are (they have no line). `state.pictures` and the strips stay within `stateBytes` for 50 pages with every band halved twice: a test.

## Tests

`picture-support.ts`: a made-up source without a process (small JPEGs made once, `drawn` recorded, `hiddenText`, delays and failures on demand) and a model that answers from what the source knows of a piece. No real drawing in these files, so they stay fast.
- pictures.test.ts: `looks:` at least 12 (each turn; `none` in a picture document and in a mixed one; a later page turned the other way; two failures; a tall page; **a card page, then a price list whose `whole` piece fails: its own look, then its bands**), `bands:` at least 10, `cards:` at least 3, `mixed:` at least 8 (text, picture, text in page order; a table going on from a text page to a picture page, and from a found table, is one table; the setting `text`), `draws:` at least 16 (titles say what is counted: `draws: look, bands and new strips are three draws`, `draws: at most one for a page, turn and cut in a run`; the 10 s; three tries, and a sent turn sets them back; `never`; not before a refusal; one at a time; signal; **one test for each way an answer is not what was asked for**: page, turn, height of an earlier run, fewer pieces, more, another strip; a refused picture with the other pages read), `money:` at least 6, `leak:` at least 4 (a marker in bytes, answers and errors of the source and the model is in no log, state or result).
- pictures-resume.test.ts: `resumes:` at least 6, among them one that stops a mixed document of 8 pages at 50 points (seeded, the seed in the title) with the state through JSON each time: the same bundle, `placesOf` and `marksOf`, no finished piece asked twice, 0 rows lost or doubled.

## Working on this machine

- **A session may be cut off.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests.
- `pg_ctlcluster 16 main start && pnpm db:setup` once before any test.
- **Slow commands finish sooner, without running less.** `pnpm typecheck`, `pnpm lint` and `pnpm check` at the same time take 77 s, in turn 142 s: one call, a log and an exit code each. Never two `vitest` runs at once, nor one beside a KPI, an evaluation or a full verify: they share one database. One `vitest` run beside **one** lane that does typecheck, lint and check in turn is fine; `pnpm verify` does the same. While you work, run only the files you touch. A script you write to check or measure something ends in about a minute, unless a reliable answer needs longer.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU3S04').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes up to 50 minutes and the gate does not run it:
  `mkdir -p .tmp; nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu3s04-verify.log 2>&1 & echo $! > .tmp/timpu3s04-verify.pid`
  and then **one** background command that waits (`run_in_background`, time limit 2 hours): `until tail -n 1 .tmp/timpu3s04-verify.log | grep -q "^exit " || ! kill -0 "$(cat .tmp/timpu3s04-verify.pid)" 2>/dev/null; do sleep 10; done; tail -n 1 .tmp/timpu3s04-verify.log`. If the last line is no `exit <code>`, the run was cut off: say so under `Verify notes:` and start it again. Change nothing meanwhile. Not again when that log ends with `exit 0` and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- **A test with a time limit that fails** is run once more alone: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The defaults are 5 s a test and 10 s a hook; no test of this track sets another.
- A line of an existing test that you change or remove is named under `Tests corrected:` with the path of its file and the reason; else the line reads `Tests corrected: none`.
- Under `autobuild/` write only `autobuild/reports/TIMPU3S04.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 5 MB: never open it whole), under `## Final build, track TIMPU3` (add the heading if it is not the last one), one line each, starting `- TIMPU3S04:`.
- No live model call, no key, no server started, nothing pushed, no commit.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- every check of this step passes, and `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- the report has `Interface:`, `Hidden:` (each of the six rules and the test that holds it), `State size:` (bytes for 50 pages), `Repaired:`, `Tests corrected:`, `Risk:`, `Plan changes needed:` (which of the later briefs no longer match, or "none"), and `For TIMPU:`: what a job must pass and what it gets; the ending `pictures_held`; and that **the estimate counts every picture page as sent**, so before agreeing the person is told how many picture pages there are and that a page which may show text they cannot see will not be sent, and afterwards which ones and why (`some` or `unknown`)

## Out of scope

- Real documents and figures (TIMPU3S05); a job, procedure, table or screen; reading a page twice to check it (D11); drawing in the server.
