# Corrections of track TIMPU (planning agent, 29 December 2026, main 4117a99956)

They win over `autobuild/SPEC.md` and `docs/design/part-40-documents.md` where they differ. "15.x" is
`docs/design/part-40.md` section 15, which wins over all of them about where a document is read.

1. **The outside reader is a port that nothing fills** (15.1, 15.2). Track TIMPUR (its spec: Q40.700, Q40.704, decisions 4 and 6) hands over a `ReaderRunner`
   from `packages/server/src/adapters/document-reader.ts`, for `readDocument(input, runner)` and `drawCuts(input, runner)`. This track makes no such file.
   Its own `packages/server/src/intake/document-reader.ts` holds `OutsideReader { read, draw }`: these two functions with the runner already given, null in every running
   server. Not a bare runner yet, for a reason found in the code: today `src/index.ts` of `@erp/intake-docs` loads the native canvas, so a value import breaks the
   hosted bundle (esbuild on 29 December: "No loader is configured for .node files") and puts a picture decoder into the server. TIMPUR's Q40.700
   takes it out. TIMPUS10 (**needs TIMPUR**) then joins the two in one file, `packages/server/src/intake/document-outside.ts`.
2. **No machine means "later", never "failed", never here** (15.2). `collectFiles` deletes the file of a source that failed. So `ReadAnswer`
   gains `{ state: 'later', code }`: the source stays `uploaded` with the code `reader_unavailable` (TIMPUR's "not available"), its file stays, the
   run goes on with the other files and `intake.collect.start` reads it again later. A port that is empty answers at once;
   a filled one that gives no machine (its call rejects, TIMPUR's "try again later", also with 10 machines at work) is asked again after 60 s, five times, first.
   Nothing calls `processRunner`. A call of the outside reader takes at most 14 s (its decision 6) of the 20 s of a job run.
3. **Q40.482 (the hosted build) falls away here** (15.9; TIMPUR Q40.709 puts parsers and canvas into the reader's image). TIMPUS01b writes the line in
   `docs/DECISIONS.md`. Here only a proof of the opposite: no production code outside
   `packages/intake-docs` takes more than types from it, so `host.ts` cannot be reached (`timpu-gate.mjs outside`, a test,
   and one rule more in `.dependency-cruiser.cjs`, which forbids, as finding TIMPU1S15 of `autobuild/FINDINGS.md` asks).
4. **Q40.476: pages are drawn and cut in the reader** (15.1 point 3), by `drawCuts` of TIMPUR (Q40.700), not by `cutBands`, `wholeImage` or `cropPlace`, which leave
   the package's index. It is not in main. So TIMPUS06 builds everything behind **one** small function, `pageWithReader`, against a stand-in, and TIMPUS10 wires
   the real one. `drawCuts` has no limit of bytes: a picture over 600,000 is asked for once more, narrower. This track changes nothing in `packages/intake-docs`.
5. **Every answer of the reader is untrusted** (15.4): the design lets notices and `HiddenPage.detail` through; here `detail` is dropped at the port.
6. **Marked text.** The planning order asked that `maybeHidden`, `hidden_unsure` and `bodies_differ` be shown to the model
   and the person. The later ruling TIMPU2S08C (25 December, in the design D8 and in `visible.ts`, `refuseMarked`) is stricter and
   built: a marked line never reaches the model. The code wins. The person is told amounts and pages; no table is made from marked text.
7. **Storage.** The design's one row a source, with at most 200,000 characters of lines, does not fit `readPieces`, which needs all
   lines as read, the same in every call (up to 5,000,000 characters). `4050` makes two tables: `tenant.intake_documents` (one row a source: `resume`,
   objects, state, estimate, confirmation) and `tenant.intake_document_parts` (one row a call of the reader, at most 25 pages: pages, lines, notices,
   heads of the found tables), written once, so no slice rewrites the ones before it.
8. **Already there**, not built again: the feature key `intake.documents`, the task `intake.extract`, `intake_rows.places`, the run kind
   `extract` in the check of `4000`, `SourceType.reader: 'documents'`, `registerReader`, `addSource`, `mayLeave(sends, 'document')`,
   `cleanFileName`, estimate, budget, pieces, state and places (TIMPU2).
9. **Stopping and going on.** `stagePage` writes only to a `staging` table. A reading that ends, for whatever reason, makes its tables
   `ready` (Q40.474), in the commit that ends the run; going on opens them with `beginObject({ empty: false })`, which keeps the rows. No padding of
   older rows is needed: a shorter row ends in empty cells (`4002`). `toBundle` and `placesOf` of TIMPU2 give no table that stays the same from one
   run to the next, so the job settles the target of each extracted table itself (TIMPUS05).
10. **Picture pages** wait for TIMPU3. Until its code reads them they are counted in the estimate, never sent, and
    reported unread with `ai_unavailable`. If TIMPU3 is in main before TIMPUS10 starts, a step that joins them is added by `replan`
    (`autobuild/steps/TIMPU-common.md`, "For the session"). Otherwise TIMPU3 joins them; the closing report says so. **For TIMPU3:** TIMPUS04 adds one export to
    `intake/documents/extract.ts`, `planRest`, and changes nothing else in that folder.
11. **`.txt`** goes to the tables reader first, as today, and to the document reader only when that refuses it or finds one
    column **and** `intake.documents` is on. With the feature off nothing changes for a `.txt`.
12. **What a restore and an erasure do.** `intake.stop` sets staged sources back to `uploaded`, and `markStagingStale` (erasure of a person) marks
    tables; both must also delete the rows of the two new tables, else old text outlives them. The design does not say so.
    What must outlive a restore stands on the source itself: `intake_sources.read_as`, that a pasted text is read as a document. `markStagingStale` has no
    caller in production code yet: the tests call it, and the finding says so.
13. **No screen in this track.** `docs/REQUIREMENTS.md` section 23 and `autobuild/CHAIN_D.md` difference 5 let a track build its screens with
    its feature. Here there is no page to put them on: the import has no screen at all yet (`docs/design/part-60.md`, "Track TIMPV1": its
    pages are TIMPS's and TIMPVW's, not built), and the estimate, the places and the marks are parts of those pages. The feature also stays off
    for every customer until the outside reader passed its trial (15.8), and a page of its own now would be a hand-coded screen. The one
    setting gets its field on the settings page from the registry. The owed screens are
    listed in the closing report under `Screens owed:`; no row goes to `autobuild/UI_DEFERRED.md` (the spec said so, Q40.481).
14. **Permissions.** The import has no grant: a project is its maker's alone. So cases 4 to 9 and 12, which the design puts into K2, stand with the K1 cases in
    `packages/server/test/isolation/intake-documents.test.ts`; `pnpm kpi:k2` is run and must not change.
15. **`pnpm accept:run --only verify,…`** gives way to the arrangement of difference 8 of `autobuild/CHAIN_C.md`: the full `pnpm verify` takes 40 to 50
    minutes here, over any limit of the gate, so each builder and the acceptance step run it themselves and the gate checks the
    copy of its report.

16. **The whole verify** is started by the builder, waited for by the session and read by the gate from files; a reviewer never runs one
    (`TIMPU-common.md`, "Your full run", "For the session").
17. **The mapping's turn is a second way out.** `intake.plan.propose` sends names, columns and examples of every `ready` table by `ai.sends` alone, and the key of a table
    holds the file's name. The design (D16) promises otherwise. Decided: with `documents.sends` `none` a document's tables stay out of the turn whole; with `text` or `all` `ai.sends`
    rules as for any table; the name of a document's file never leaves (TIMPUS04).
18. **Slices.** A job run has 20 s on a worker and at most 12 s in the drain of a server without one. `JobContext` gets one added field, `deadline`. A call of the outside reader takes up to
    14 s, so it starts only with 18 s left; a hosted server without a worker reads no document (`reader_no_time`). That goes into the closing report: before the feature is switched on, a worker must run.
    One call may be written in several commits: a Word file or a page comes whole, with up to 500,000 cells.
19. **D14 for tables found by code.** 20,000 rows of a document: beyond that the source fails (`too_many_rows`), it is an export. 50 tables and 50 columns: tables beyond are not begun, with the notice
    `tables_over_limit`, because a long PDF may well hold more small tables and the rest of it is still worth reading.

## Where each requirement went

| Spec | Plan |
| --- | --- |
| Q40.470 | TIMPUS01a |
| Q40.475 | TIMPUS01b |
| Q40.471 | TIMPUS02 (adding), TIMPUS03b (`.txt`, `already_read`, attachments) |
| Q40.472 | TIMPUS03a, without "reading from the built output" |
| Q40.473 | TIMPUS04 |
| Q40.474 | TIMPUS05 |
| Q40.476 | TIMPUS06 against a stand-in; the real drawing TIMPUS10 (**needs TIMPUR**) |
| Q40.477 | TIMPUS11 (**needs TIMPS**) |
| Q40.478, Q40.479 | TIMPUS07 for cases 1 to 9, 12, 14, 15; case 10 is TIMPU2's evaluation, 11 its unit tests; case 13: TIMPUS12 (**needs TIMPS**) |
| Q40.480 | KIMP36 in TIMPUS07; up to `ready` tables in TIMPUS09; to loaded records in TIMPUS12 (**needs TIMPS**) |
| Q40.481 | TIMPUS09b for what is built then, TIMPUS13 for the rest |
| Q40.482 | fell away (TIMPUR Q40.709); TIMPUS01b writes the decision and proves that nothing here reaches the parsers |
| Spec's S08, S09 | TIMPUS08 (independent review), TIMPUS09 (load, together) |

TIMPUS10 needs **TIMPUR** in main (Q40.700 and the runner), TIMPUS11 is the first step that needs **TIMPS** in main. The run is paused before TIMPUS10. The two do not
depend on each other: when TIMPS comes first, the chain session moves TIMPUS10 behind TIMPUS12 in `plan.json` and runs `replan`.
