# TIMPU3S06: material for the report

Verdict: no critical finding. One high one and six medium or low ones, all repaired with a test. With the source of pictures as it is
today (test code, fresh bytes for every drawing) no way was found to send a held picture, a wrong picture or its bytes to a log.

Findings (paths under packages/server/src; tests in packages/server/test/intake/documents/pictures-attack.test.ts):

1. HIGH (only with a source that uses its memory again), attack 2 and 4. The bytes at hand are the source's own. A source that writes
   the next page over the last one put page 3, stated `some`, into the turns of pages 1 and 2 (seen in a script on the old code). No
   source does this today; the reader's own call (TIMPUR) could. Repair: a SHA-256 of each picture when it is judged, compared right
   before the turn leaves; if it differs, no picture at hand of that page is used and the page rests, as after a failed drawing
   (`isAsDrawn`, intake/documents/picture-loop.ts:367; extract.ts:687). The contract stands at `PageSource` (pictures.ts).
   Test: "attack 2: a source that writes the next page over the last one ...".
2. MEDIUM, attack 6 and 7. A piece in `state.openPictures` that is no band and no whole page (`kind: 'lines'`, or none) was drawn again
   and again with no strips, until the deadline of the run. Pieces out of the page, of another turn or with another id were read beside
   their bands and gave rows twice. A piece listed twice was paid twice. Needs a state changed by hand. Repair: `repair` and `isOwn`,
   picture-loop.ts:258 and 241: such a page is cut anew. Tests: "attack 6: an open piece that no drawing can give ...", "attack 7: an
   open piece that is none of its page ...", "attack 7: a piece that stands twice ...".
3. MEDIUM, attack 8. Of two different rows at one place in the overlap of two bands one was dropped and the other marked as an ordinary
   reading. Repair: values that differ (and are not a part of each other) are `unsure` in the row that stays (`withDoubt`,
   join.ts:241). The dropped row is still not shown: see For TIMPU. Test: "attack 8: of two readings of one place that differ ...".
4. LOW to MEDIUM, attack 5. A value could hold signs that turn the direction (U+202E): the person sees another value than is stored.
   No picture can show such a sign. Repair: taken out of values from pictures (picture-answer.ts:102, 230).
   Test: "attack 5: signs that turn the direction ...".
5. LOW, attack 1. `cleanMessage` let bytes through that an error repeats as numbers (`[255,216,...]`) or as base64 with escaped signs
   (`\/`, `%2F`). Not seen from a provider. Repair: adapters/model-files.ts:78. Test: "attack 1: bytes repeated as numbers ...".
6. LOW, attack 5. A sentence of our instructions in full-width letters or with unseen signs between the letters passed as a value.
   Repair: `folded`, picture-answer.ts:78. Test: "attack 5: a sentence of ours is found in wide letters ...".
7. LOW, attack 4, 6 and 7. In a state changed by hand: `held` with any word was given on to the person as the reason; a page or piece
   that is `null` ended the run with a TypeError; tries below 0 never ran out. Repair: `heldIn` and `repair`, picture-loop.ts:204, 258.
   Tests: "attack 4: a reason in the state that is none ...", "attack 6: tries below 0 ...", "attack 7: pages and pieces that are null ...".

Two small changes that are no findings:
- Each field of a piece is read once (`readOnce`, picture-loop.ts:102), as the comment there already said of the drawing.
- Three runs in which the database was away while a page was counted made the page unread (left open by the review of TIMPU3S04). Such a
  run now takes its tries back, as `tokens` and `daily` do (extract.ts:536). Test: "attack 6: a database that is away ...".

Probed (nothing found):
- 1: errors with the request in every field, logs, usage rows, the listener, a late rejection. After a run none of its 7 pictures was
  still held (WeakRef and gc in a script; not a test, since it needs `--expose_gc`).
- 2: four turns answered in reverse, two tenants at once, a drawing of an ended run that arrives during the next one.
- 3: model.ts has not changed since TIMPU3S01. The diff of the brief prints adapters/email-provider.ts and adapters/index.ts (came with
  main; index.ts only has an export of stripe-decimals.ts set over more lines, email-provider.ts was not read), so by the letter of
  the brief the run against the old code is due. It was NOT done here.
- 4: 15 values that look like `none`; a statement that changes between reads; held in the middle of filling a wave; pages listed twice;
  pages called `text` or `empty`; three runs with everything held. The texts claim no more than the rule knows.
- 5: huge, negative, crossed and missing boxes, NaN and Infinity, 10,000 columns, names of Object.prototype, names that close `<tables>`.
- 6: "turn 90" for ever, wrong strips of six kinds, a source that hangs in every run, pictures of exactly 3,750,000 bytes and one more.
- 7: a state without `pictures`, a page drawn higher than before.
- 8: a band that nobody can read: each missing row stands in a part told as unread.

Tests corrected: none

Left open:
- Our instructions in letters of another alphabet that look the same, or cut in two cells, stay a value. They are no secret.
- Direction signs in the name of a column (the model's own words, `column_named_by_ai`) are not taken out.
- An entry of `openPictures` that is `null` or has no page is dropped: nobody can say which page it was of. State changed by hand only.
- A drawing that is not what was asked for and says `some` is not used, but does not hold the page (the brief: judged after `fits`). The
  page may be drawn again in the next run, and pictures of it stated `none` earlier in the run still go.
- A page whose bytes were changed before its turn was already counted for the day; the count stays, the page is not counted again.

For TIMPU:
- A page that was asked and gave no row is told nowhere: `unread` is empty, no notice, `done`. The same for a page whose look says "none",
  and for one that lies wrong and whose look also says the wrong turn. The caller can see it: `state.pictures[page]` with `rows: 0`.
  Say it to the person.
- Two rows at one place: the one that stays is `unsure`, the other one is not shown. The text beside `unsure` should say "or a second
  entry stood here".
- A value in the column beside it: only the place of the cell shows it.

For TIMPUR:
- The bytes of a drawing belong to the caller: never write into them again, nor give two pieces the same memory. Two pieces of one
  drawing with the same bytes and the same size are not noticed by `checkDrawn`.
- `toPage` must answer for every box and never throw: it is called again when the answer is there, and an error there ends the run
  without its state.

Fable: done on Opus, sufficient by the rule of 22 December 2026

## Not proven here

- vitest, `pnpm verify`, typecheck, lint, check, the KPI command and the evaluation did not run. Say no `Verify: exit 0` from this.
- The tests ran in plain tsx with a small stand-in for `vitest` (shim.mjs, with the `expect` of @playwright/test), not in vitest itself:
  pictures-attack 38 of 38; pictures 74, -hidden 28, -resume 14, -seam 25, -work 5 (a copy that loads the source a second time in place
  of resetModules), join 35, picture-answer 40, bundle 21, attack 47, harden 18, extract 52, extract-errors 39, model-unchanged 30: all
  pass. model-files: all but 2, which need `vi.mock`. extract-resume: 18 of 20, the other 2 need the database.
  key-off, wiring, page-source, request-body, model.test, model-callers, model-steps and intake-extract-pictures did not run.
- tsc on the new test (and what it imports): no error. Biome on the changed files: clean.
- 21 protections were taken away one at a time. For 20 a test of the new file failed; without the check `fits` the file ran into the time
  limit of 170 s without a result. The source was restored each time (the diff is the same as before).
- ONE SLIP: extract-resume.test.ts was started before I saw that it has a part on the real database. It sent one SELECT on
  platform.plan_features to the local PostgreSQL, which failed (no such table); nothing was written. After that the scripts that run
  test files refused every connection.
- No new evaluation cases: the tests prove the same. `GUARD_MIN` is in tools/kpi, which is protected.

## Lines for docs/DECISIONS.md

- TIMPU3S06: a turn with a picture leaves only when the bytes are still those that were judged (SHA-256 at the drawing and right before the turn); else the page rests until the next run, as after a drawing that failed. A copy would do the same, but the tests and the evaluation know a picture by its very bytes object.
- TIMPU3S06: a page with an open piece in the state that is none of its own is cut and asked anew: its rows have the same ids and stand once in the bundle. It costs its turns a second time and loses nothing.
- TIMPU3S06: where two bands read different values at one place, the values of the row that stays are `unsure`; a value that is a part of the other is one that the edge cut, and raises no doubt.
- TIMPU3S06: signs that turn the direction are taken out of values read from a picture, not out of those of a text, which are given as the document has them.
- TIMPU3S06: a run that ends `away` because the database did not answer takes back the tries of its good drawings, as `tokens` and `daily` do, against "whatever its outcome" in the brief of TIMPU3S04.

## Line for autobuild/FABLE_OWED.md

- TIMPU3 TIMPU3S06: independent review of pictures in the model adapter and the reading (hidden text, bytes in logs, a wrong caller's picture): done on Opus, sufficient by the rule of 22 December 2026 — files: packages/server/src/adapters/model-files.ts, packages/server/src/intake/documents/{extract,join,picture-answer,picture-loop,pictures}.ts, packages/server/test/intake/documents/pictures-attack.test.ts
