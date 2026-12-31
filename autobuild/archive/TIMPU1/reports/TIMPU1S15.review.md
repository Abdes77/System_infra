# TIMPU1S15 · review

The check that failed (`tests`: 105.8 s and 110.1 s of 100) passes: **80.8 s** on the final tree. The limit was not touched and no document, picture, attack or expectation was taken out. One thing is no longer shown (problem 6), and three kinds of reading are shown by fewer fresh processes or by another file (table below).

The aim of 80 s is reached only when the machine is quick: full gate runs during the work gave 78.6, 84.9, 89.3, 93.1 and, on the final tree, 80.8 s. The machine itself varies by about half (one fixed loop: 0.94 to 1.4 s). Two more steps of 7 s fit on a quick machine, barely on a slow one.

No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`). Nothing was copied from elsewhere, no new dependency.

## Problems found

1. **Serious, repaired (earlier review; confirmed here).** A PDF whose pages each kept `maxPageMs` was ended as `corrupt` when together they took longer than one page may: the time of a running script cannot be lengthened. `clock.begin` and `clock.page` now go on in a script of their own. Test: "reads every page of a document whose pages together pass maxPageMs". It fails with the committed clock, passes now.
2. **Serious, repaired.** The clock inside the process did not reach a loop after `await WebAssembly.instantiate(...)`, which pdf.js uses: Node calls no hook there. The step's report names two cases that stay; this was a third. `clock.ts` now settles those promises inside the clock. Test: `loop after a compiler`. With the final clock 21 kinds of loop all ended with a caller that does not look. The two named cases (native code, first part of a callback of Node) still stay, and a test still says so.
   A first version, which settled them one turn of the event loop later, made `fetch` hang in the test that leaves it open: a race in Node's own HTTP client, shown in plain Node without our code. The final version stays in the same turn.
3. **Medium, repaired.** The timers the clock puts in place lost the first argument of `setImmediate(work, a)`, and `util.promisify` did not know them. Test: "by clocks that give the timers what is meant for them"; fails with the committed clock.
4. **Medium, repaired in the product.** Closing `fetch`, `WebSocket` and `EventSource` made Node load its whole HTTP client at each start. `entry.ts` takes them away first. Text 190 to 143 ms, html 232 to 184, Word 416 to 362; PDF no gain. All ten closed doors are still closed.
5. **Medium, repaired in the test.** When a loop did not end, `host.test.ts` waited without an end, timed out without naming the case, and left three processes spinning. I had three such for six minutes from a run with the committed clock; they made other tests fail. The wait now has an end (20 s). With the committed clock the test fails with the name `loop after a compiler` and leaves nothing.
6. **Medium, repaired in the tests: two cases sat at their 5 s limit** when other files run beside them (default workers). Twelve alternating runs: the tree as I got it failed 2 of 6, with my changes to the time 3 of 6, only in these two: `pictures.test.ts` "made smaller and are no JPEG" and `pdf-runs.test.ts` "picture pages when they are scans". My changes made the second slower there (about 4.7 s against 3.4). Now each scan is a case of its own and each of the three long pictures a page of its own; same pixels, same expectations, same limits. Three faults put into the product on purpose were each found.
   **No longer shown:** that one page with all three long pictures is drawn within 5 s (alone about 1.5 s with the start).
   After it 11 of 11 runs with default workers passed, and both later ones of the gate.
7. **Small, repaired.** The test in which the caller is killed gave the call 1 s, which also counts the start; on a busy machine the process was gone before it was looked at. The call now has 60 s, the page still 1 s. 20 of 20 under load (`tools/test/under-load.mjs`, on a temporary copy without the guard of `afterAll` that needs the other cases).

## Does the clock slow honest reading?

No, within what can be measured (median of 11, with against without; before change 4):

| | first read | second read, same process |
|---|---|---|
| PDF | 513 / 505 ms | 112 / 103 ms |
| PDF, 26 pages | 520 / 497 | 120 / 101 |
| drawing | 500 / 515 | 138 / 139 |
| Word | 416 / 406 | 32 / 27 |
| html | 232 / 235 | 9 / 7 |
| text | 192 / 188 | 3 / 3 |

The second script after a timer was empty and is left out now: 104 / 101, 125 / 121, 145 / 142, 29 / 26, 8 / 6, 2 / 2.

## What each change to the time saved

Seconds of single runs on a machine that varies, so about.

| File | before, after | What changed | Why it proves no less |
|---|---|---|---|
| `damaged.test.ts` | 25.6, 16 to 20 | parts share a process; 3 or 4 at one time while cores are free, else 2 as before | same 1,000 files, the hash of all answers is the same (`b89487f10156b560`); 40 are still read alone |
| `exact.test.ts` | 12.9, 4.3 to 5.3 | a process that answered whole takes the next document (`test/kept-runner.ts`) | all 60 documents through `readDocument`, same 1,912 places. **But** only the first of each format has a fresh process; fresh ones are shown by the 40 above and by `hostile.test.ts` |
| `process.test.ts` | 9.2, 3.5 | cases side by side; the measured start alone at the end | same cases, two more |
| `pdf-tables.test.ts` | 4.3, 2.5 to 3.2 | scans are not decoded again; their pages are given as `pdf-runs.test.ts` finds them | same tables and cells, 0 wrong. That a scan reads as such a page is shown by `pdf-runs.test.ts` only |
| `html.test.ts`, `text.test.ts`, `hostile.test.ts` | small | large pages in a second process, two cases side by side, long attacks earlier | same cases |

## For the chain session

- Reading a scan decodes its JPEG in JavaScript, about 150 ms a page, in the product too. Not changed: outside this step.
- With default workers a drawn page or an attack takes two to three times as long as alone. In three runs on the slow machine other cases failed once each (Word limits, "just under maxPixels", "four slow pages"). I did not find a cause of their own; they did not come back in the 13 runs after problem 6.
- No true memory bound: confirmed as the step says. A caller held for 50 ms at a time gave peaks of 489 to 588 MB against 512; not held 471 to 474.

## What I ran, on the final tree

- `timpu1-checks.mjs guard`, `tests` (80.8 s; with default workers exit 0, 67.7 s), `report`: exit 0. KIMP31 0 wrong, 11 of 11, 1912 of 1912. KIMP32 41 of 41 and 1000 of 1000, 0 exceptions. Memory highest 481 of 512 MB.
- `node tools/checks/selftest.mjs`: 193 fixtures of 37 checks. `script-sandbox` and `egress-only` tests: exit 0 (79 passed in the run before).
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: ok. The full `pnpm verify` was not run: the gate asks for it only when a review changes files outside the package, `docs/` and `THIRD_PARTY.md`.
- Read: the brief, the step's diff with the reason in `egress-allow.json` (the only change under `tools/checks`), design 10.1, the decisions and the step's report. The earlier reviewer's tries to reach files (by bytes, URL, traversal, the inspector, `Image.src`) were read, not repeated: all refused or gave nothing.

Decisions are in `docs/DECISIONS.md`, lines `TIMPU1S15 (review)`. `docs/OPEN_QUESTIONS.md` and `docs/HUMAN_TODO.md` are untouched, as told. `autobuild/state.json` is changed by the orchestrator, not by me.
