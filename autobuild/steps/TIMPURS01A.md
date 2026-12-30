# TIMPURS01A · Whether the drawing shows hidden text

## Outcome

`drawCuts` says of the drawn page whether it shows text that D8 calls hidden or doubtful: `none`, `some` or `unknown`. The reader works it out by comparing pixels, and no page fails or loses its pictures because of it. (Q40.715)

## Read

- autobuild/SPEC.md Q40.715 whole (what it does not say, and what a lie costs); docs/design/part-40-documents.md D8
- packages/intake-docs/src/pdf/visible.ts whole (`hiddenGlyphs`, `draw` with its `operationsFilter`, `TooDense`), src/pdf/runs.ts lines 236 to 312 (`lookAtPage`), src/pdf/open.ts, src/pdf/glyphs.ts (`walk`, `Glyph.show`, `lost`), how src/pdf/ sets `lookMs`
- packages/intake-docs/src/pictures/{page,pdf-pictures,draw}.ts, src/process/{protocol,parent,entry,clock}.ts, autobuild/reports/TIMPURS01R.md, autobuild/reports/TIMPURS01R.review.md ("Q40.715:")
- packages/intake-docs/test/pdf-runs.test.ts lines 1 to 420 (the pages for each form), test/{cuts,cuts-caller}.test.ts, test/pdf-write.ts

## Owns

- packages/intake-docs/src/pictures/**, src/pdf/{visible,runs}.ts (what must be shared; `readPage` gives what it gives today), src/process/{protocol,parent,entry}.ts (the one message), src/types.ts (the comment of the field)
- packages/intake-docs/test/hidden-drawn.test.ts (new), test/cuts-caller.test.ts and test/cuts.test.ts (cases more; those that expect `unknown` from S01 now expect the value), test/pdf-runs.test.ts (only to lift its made pages into a file both import)
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- The signature of S01R and its three values. The drawing itself: nothing is left out of any picture that is given. `drawPage` does not look.

## Interfaces

- **What the reader does**, after the last picture has left it:
  1. A photo or scan file (not a PDF): `none`.
  2. A PDF page: find the hidden and the doubtful glyphs with the code `readPage` uses (`lookAtPage`, `hiddenGlyphs`). `unknown` when it was too dense, when a font was lost, when a picture could not be decoded, or when anything threw.
     **Two traps the review of S01R measured.** `hiddenGlyphs` skips every glyph whose text is only white space; that is right for reading, wrong here: a font can draw letters and give a blank as their text (the word `Planted` in near-white with its letters mapped to a space changes the drawing, and `lookAtPage` finds nothing). So for the drawing such a glyph is judged like any other when it paints something, and where that cannot be told the page is `unknown`; an honest space that paints nothing stays without effect. And go by the glyphs themselves (the map `why`, the set), never by the two numbers `hidden` and `unsure`: these count letters and are 0 for a letter of no width. What `readPage` gives stays as it is.
  3. No such glyph: `none`.
  4. Otherwise draw the page a second time as it was drawn for the pictures (same document, width, turn and options), without **every** text operation in which such a glyph stands (`operationsFilter` by `Glyph.show`, as `draw` in visible.ts does), and compare it with the first drawing **pixel for pixel, at the drawn size, with no tolerance**: equal is `none`, one differing byte is `some`.
- An operation that holds hidden and visible letters goes out whole and so gives `some`: that errs to the safe side; leave it so.
- **Two documents, one count.** Reading opens a PDF the plain way (open.ts), drawing with the browser's ways (`likeABrowser`), in which pictures have no pixels to look at (`decoded` would give null, and covered text would be missed). So look with a document of open.ts and draw with that of page.ts. Prove two things: `lookAtPage` finds the same after a drawing in the same process as in a fresh one, and the nth text operation is the same in both documents (counts and texts, for every PDF of the package and for all made pages). When the counts of a page differ: `unknown`.
- **Text the walk does not reach** (inside a tiling pattern, a Type 3 glyph, a soft mask, an annotation, if so): find out for each whether `walk` sees it. Where it does not and the page has such text, the answer is `unknown`, never `none`.
- **Time and memory.** The look comes last and has what is left of the page's time (`maxPageMs` from when the job was there) less a reserve of 1,000 ms; none left: `unknown` at once. Both the finding and the second drawing stop when it runs out (`isLate`, `onContinue`). Keep one canvas of the first drawing, compare in strips of rows, and release both.
- **On the wire** one message `hidden` with the value, after the last picture and before `done`. The caller takes only the three values, once, in that place; another value, a second one, one too early, or none before `done` is `corrupt`.
- **No page fails because of the look.** When every picture of the plan has come and been checked, and the process then stops without having said the value (page clock, `maxMs`, memory, crash), the caller answers with the pictures and `unknown`. A `signal` stays `time`. Something wrong said after the pictures stays `corrupt`.
- The comment at `DrawnCuts.hiddenText` says in plain words: about text objects only and by the limits of D8 (text just over them counts as seen), not about faint writing in a scan or drawn as lines; whoever sends a picture to a model treats all but `none` as "hold back"; it never makes a document safe, because a reader that was taken over can say `none`.

## Tests

`hidden:` (hidden-drawn.test.ts, at least 25):
- **a case for each form of D8**: layer, mode 3, mode 7, opacity, small, outside, white (near-white), covered, unseen, and for doubtful text. The truth is measured apart from the code under test: the same page written **without** that text, drawn by `drawPage`'s code; where the two drawings differ the answer must not be `none`, where they are equal it is `none` (or `unknown` where the rule says so). Each form has, where it can, one page with a trace and one without;
- **letters that say they are blanks**: painted near-white and mapped to a space, to a no-break space and to a character of no width: never `none`; a page of ordinary words with ordinary spaces stays `none`;
- a trace of one pixel, and of one step of colour (254 on 255); the same page at width 1,344 and 200, turned by 90, and with its own `/Rotate`;
- a scan with an invisible text layer: `none`; hidden and visible words in one operation: `some`; text in a pattern, a form, an annotation, a Type 3 font, a soft mask;
- **every** drawable document of the package: the value printed, each scan and photo without a trace `none`, no page without hidden text other than `none`; drawing twice with nothing left out is equal for each;
- `unknown`: a page too dense, a lost font, a picture that cannot be decoded, time run out while finding and while drawing again (small `maxPageMs`), a throw put into the look;
- **the pictures stay**: for the pages of the case before, and for a page that takes the whole clock, the JPEGs are byte for byte those without the look, and the call is `ok`; memory of the process stays under the mark for the largest scan (or `unknown` with all pictures).

`caller:` at least 6 more in cuts-caller.test.ts: another value, twice, too early, missing before `done`; stopped after the last picture by the clock, `maxMs`, memory and a crash: `unknown` with the pictures; stopped before the last one: as before.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS01A').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs01a-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs01a-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS01A.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS01A:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 10 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.

## Done when

- `hidden:` and `caller:` pass with the counts above; every older test of the package passes, those of `readPage` unchanged
- 0 pages with a trace of hidden or doubtful text at the drawn size get `none`; no page fails or loses a picture because of the look
- typecheck, lint and check pass; `Verify: exit 0` after a full verify
- the report has `Interface:`, `Forms:` (one line for each form: with a trace, without), `Not reached by the walk:`, `Cost:` (ms the look adds for a text page, a scan with a text layer, the largest scan) and `For the chain session:` (the field is live: hold back all but `none`)

## Out of scope

- Finding faint writing in a scan; leaving anything out of a picture; what TIMPU3 does with the value.
