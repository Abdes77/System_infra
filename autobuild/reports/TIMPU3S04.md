STATUS: DONE

# TIMPU3S04 · Reading picture pages and mixed documents

Attempt 2. The work of attempt 1 was kept. Changed: the open pieces of pictures now stand in a field of the state of their own
(`openPictures`), so that the protected extract-resume.test.ts stays as it is; tests that hold both lists; two lines of
docs/DECISIONS.md. The report of attempt 1 was no longer in the tree, so this one is written anew from the code and its tests.

## Done when

### Every check of this step passes, and `pnpm verify` exits 0

The checks of `autobuild/plan.json`, run on the final files before the full verify (nothing changed since):

- vitest over `packages/server/test/intake/documents`: `661 tests passed`, exit 0. Titles found: `hidden:` 59, `looks:` 18, `bands:` 10,
  `cards:` 4, `mixed:` 8, `draws:` 22, `money:` 24, `leak:` 11, `resumes:` 24, `estimate:` 24 (all files of the folder)
- types of the test files, extract-resume.test.ts among them: exit 0
- no line changed in an existing test; the two system texts; the document reader is not loaded; the limit and the lines in
  docs/DECISIONS.md: exit 0 each
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0
- the log of the full verify ends with `exit 0` and no file is newer: exit 0 (run after the verify)
- the two that read this report could not pass before it was written; they were not run after it.

Full verify: `pnpm verify` on all CPUs, alone, one run, log `.tmp/timpu3s04-verify.log`:
`Test Files 3605 passed | 41 skipped (3646)`, `Tests 162486 passed | 89 skipped (162575)`, `verify: ok in 3456.5 s`.

Verify: exit 0

`git status --short` against the `protect` list: 10 changed files, none protected. `autobuild/state.json` is the orchestrator's.

### The report has the parts asked for

Below.

Interface:

`extract.ts`
- `ReadInput.pictures?: { source: PageSource; pages: readonly DocPage[] }` (`DocPage[]` of the whole document)
- `Ending` also `'pictures_held'`; `readPieces`, `startState`, `raiseBudget` have the signatures they had

`types.ts`
- `ExtractState.open: { piece: LinePiece; tries: number }[]`: unchanged, text only
- `ExtractState.pictures?: Record<number, PicturePage>`: by page, there once a picture page was begun
- `ExtractState.openPictures?: { piece: PicturePiece; tries: number }[]`: there once a picture page was planned (see `Deviations:`)
- `PicturePage { rows; draws; lookTries; layout?; looked?; width?; height?; planned?; held?: 'some' | 'unknown'; out? }`
- `HiddenPage.held?: 'some' | 'unknown'`

`visible.ts`
- `heldBack(stated: unknown): 'some' | 'unknown' | null`: the one test of `hiddenText`; null: may be sent
- `hiddenText(visible, pages, notices, held?)`: `held` is a map from page to reason

`picture-loop.ts` (new): the class `PicturePages`, used by extract.ts only: which pages are left, looked at, drawn, cut, held back or
given up. Types `Entry = LineEntry | PictureEntry`, `AtHand`, `PictureItem`, `Pictures`.

`picture-support.ts` (tests), for TIMPU3S05: `sourceOf`, `pictureWorld`, `readPictures`, `documentOf`, `scan`, `textPage`, `openIds(state)`
(what is open of both lists), `bothOpen()` (a state with open pieces of both kinds).

Hidden: rule and the tests that hold it (pictures-hidden.test.ts, titles `hidden:`)

1. Looked at on every draw, only `none` goes on: "a picture page stated as none is asked and read"; "... at the look: no turn, and the
   page is told" (six values); "one function judges, and lets nothing but the word none go"; "held at the bands though the look said
   none"; "held at the strips of a later run".
2. Held back: "a picture drawn earlier in the run is not sent either once the page is held"; "a piece that was given up before is no entry
   beside the whole page"; "held at the strips of a later run: its rows stay"; "one of three pages held, the others are read"; "a page
   held back or not sent loses its open pieces, and the text beside it none".
3. The rule wins over the state: "an open piece of a held page is dropped and not drawn"; "open pieces of a page the setting or the choice
   no longer allows are not drawn"; "a new reading judges a page afresh"; "in a reading of many runs a held page is drawn once and told
   from then on".
4. Told in every run, `some` and `unknown` apart: "all held and run again: the same is told, nothing drawn or listed twice"; "a run that
   sends nothing tells of them too"; "marked lines beside a page that is asked: done, and both kinds are told".
5. Endings: "all pages held: pictures_held, each told with its own reason, nothing counted"; "held pages beside a found table or a read
   page end done, not pictures_held"; "a page of marked lines beside a held one: both told, pictures_held in every run"; "marked lines
   beside a picture begun before the setting changed: told as unread".
6. No line, notice or detail goes with a picture: "with and without marked lines they are equal byte for byte, pictures included".

What is open, text and pictures alike (a test for each place where one list could be forgotten):

- held pages: "hidden: a page held back or not sent loses its open pieces, and the text beside it none"
- going on, and `raiseBudget`: "resumes: both kinds go on in the order of the pages, each piece asked once"
- the end `done`: "resumes: a reading is not done while one piece of either kind is open"
- limits and `unread`: "resumes: past the most turns the open pieces of both kinds are unread, none forgotten", "resumes: pieces of both
  kinds that fail at their smallest end unread"
- size: "resumes: the state of 50 pages with every band halved twice stays within its limit" (now also with both lists full)
- form without pictures: "mixed: without pictures the same requests, state and result as of the text alone" (the same keys as
  `startState`), "resumes: after the look the bands are drawn at its turn" (no `openPictures` before a page is planned)
- Tried with eleven faults planted one at a time (a list forgotten when holding, settling, taking, giving up, ending, planning, or made
  without need): the three picture test files failed on each. The source was put back and compared.

State size: 50 pages, every band halved twice: 72,634 bytes with all pieces open, 24,134 all answered, 63,634 all unread; with 536
open pieces of text beside the open pictures, more than a document can have, 121,945. The limit is 256,000.

Repaired: none; no file of TIMPU3S03A or TIMPU3S03B was changed.

Tests corrected: none

Risk:
- Faint writing inside a scan or a photo is not found (the limit of the rule, in docs/DECISIONS.md word for word).
- Until the reader can say `none` of a PDF, a customer's scan is held back as `unknown`.
- All sources and models here are made up: no real drawing and no live model was in these tests. Real drawings come with TIMPU3S05.
- What is open stands in two lists. New code that reads `state.open` alone sees the text only; types.ts says so, and the types keep a
  picture piece out of `open`.
- After a band that ended `unread`, entries can carry the heading before it. They are marked `unsure`, and `unread` names the band.

Plan changes needed:
- TIMPU3S06, points 4 and 7: "an open piece of a held page in the state" stands in `state.openPictures`, not `state.open`; a state
  changed by hand should be tried with that list too (also there without `pictures`, or for a page not planned).
- TIMPU3S07, the section for docs/ARCHITECTURE.md: name picture-loop.ts, and `openPictures` beside `open`.
- TIMPU3S05, TIMPU3S05B: none.

For TIMPU:
- A job passes `pictures: { source, pages }` with a `PageSource` and the `DocPage[]` of the whole document, `setting: 'all'`, and what it
  passed before; the same `pages`, `lines` and `limits` in every run. Without `pictures` picture pages are passed over silently.
- `source.draw` gives the pieces of one page, turn and cut, with `hiddenText` from that same drawing. It rejects with
  `NoPictureError('again' | 'never')`; it should end on `signal`. One drawing at a time, 5 s each.
- The state is stored whole, as JSON, `pictures` and `openPictures` included, and handed back as it is. Rows of all runs are kept with
  `at` and `above`, which joining needs.
- `pictures_held` is final: no turn was needed or allowed, and what was left was held back. Nothing was sent, no request counted.
  `hidden.pages[].held` says why for each page, in every run.
- **The estimate counts every picture page as sent.** So before agreeing, the person is told how many picture pages there are
  (`picturePages`) and that a page which may show text they cannot see will not be sent; and afterwards which ones were not, and why:
  `some` (its drawing shows such text) or `unknown` (nobody could say). Never say "hidden text" of an `unknown` one.
- With the setting `text`, a file of marked lines and scans ends `hidden_only`, and `unread` does not name the scans: tell of them from
  the estimate.

Deviations: each has its line in docs/DECISIONS.md.
- **The open pieces of pictures stand in `state.openPictures`**, where the brief puts both kinds into `state.open`. With that type the
  protected extract-resume.test.ts does not compile, since it reads `from` and `to` of every piece of `open`. No type is loosened: each
  list has its own kind of piece, and a state from before this step, or without pictures, keeps its form.
- "At most one draw for a page, turn and cut in a run" is taken by what is cut: halves of halves are new strips and may be drawn in the
  same run; after a failed drawing the page is not drawn again in that run.
- A run that ends `tokens` or `daily` takes back the tries of good drawings that no turn could use, against "whatever its outcome".
- A drawing is also ended after `drawMs`; while its source has not answered, nothing else is drawn.
- A page begun and no longer asked for goes into `unread` as a whole, instead of being dropped silently.
- `hidden_only` also needs that no picture page was begun.
- A first look without entries ends a document of pictures only when no earlier page still waits for its drawing.

Verify notes: one full run in this attempt, green; nothing was run again. The log of attempt 1 (also `exit 0`, on its own files) is
`.tmp/timpu3s04-verify-attempt1.log`.

Time notes: no test failed on its time limit.

Existing code (rule 14): nothing generic here; no search in a registry, nothing copied, no dependency added.

Skipped: none.
