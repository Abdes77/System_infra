# TIMPURS03 · Clocks that know a machine

## Outcome

A reader that never got ready is "not ready", never a verdict on the document, a page's 5 s begin when the file has been handed over, and a host that fails half way costs no finished page. (Q40.714, the package's half of Q40.706)

## Read

- autobuild/SPEC.md Q40.706, Q40.714 and decisions 5 and 6
- packages/intake-docs/src/process/parent.ts whole (`Link.send`, `#attempt`, `run`, `over`, `#judge`, `Stop`), src/process/clock.ts (the process counts for itself), src/types.ts (`ReaderRunner`, `ReaderProcess`), src/pictures/draw.ts
- packages/intake-docs/test/parent.test.ts lines 1 to 283 and 503 to 612

## Owns

- packages/intake-docs/src/process/parent.ts, src/types.ts (the end reasons of `ReaderProcess.onEnd`; comments of `send` and `DocResult`)
- packages/intake-docs/test/clocks.test.ts (new), test/parent.test.ts (the case at line 246 only)
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- `maxPageMs` 5,000, `maxMs` 12,000 and `MAX_ENDED` 3 stay (decision 5: changed only from the figures of the live trial).

## Interfaces

- **Not ready.** When `maxMs` runs out, no process of this call was ever `ready`, and no page is kept, `run` rejects with the error it gives today for a process that ended before it was ready (`the reading process ended before it was ready`; make the message fit both). The caller tries again later. It holds for `read` and `draw`; `readDocument`, `drawPage` and `drawCuts` pass it on as it is, not as a `DocReadError`.
- A process that **was** ready and gave nothing until `maxMs` stays `time`; with pages kept the answer is the pages with `resume`, also when a second process of the call was not ready in time.
- **A third end reason, `lost`**, in `onEnd({ reason: 'ended' | 'memory' | 'lost' })`: the machine, or the way to it, failed; it says nothing about the document. With a page kept in this call: the pages with `resume`, and the page at work is **not** counted as ended (`state.ended` stays). With none kept (every format but PDF, every drawing): the same rejection as "not ready". When every page is there already, the whole answer as `#judge` gives it; when `drawCuts` has every picture, the pictures with `unknown` (S01A).
- **The runner alone says `lost`.** A `send` that rejects does not decide it here: a crashed child of `host.ts` makes the pending write reject too, and a document that crashes the reader would then be tried again for ever. It only starts the clock of the page; `onEnd` gives the reason.
- **With pages kept nothing rejects any more**: when `runner.start` throws for the next process (the pool is full), or that process ends before `ready`, the answer is the pages with `resume`. With none kept both reject as today, a throwing `start` with its own error. The `empty` page that stands for one ended for time counts as kept.
- `signal` before `ready` stays `time`: the caller ended it itself.
- **The clock of a page** (`maxPageMs`) begins when the handing over of the job has settled: when the promise of the last `send` has settled, well or badly, not when it is called. Until then only `maxMs` runs. A failed `send` starts the clock too: the process has ended, or the clock ends it.
- A process may answer before the hand-over has settled (an honest one cannot finish a page then, a lying one can say so). A finished page starts the clock as today, and a hand-over that settles later must not set back or double a clock that already runs. A process that answers whole before that is taken as whole.
- A new process after a page ended for time gets the same rule. No clock may be left behind after the answer, and a `send` that settles after the end does nothing.
- The process's own clock (clock.ts) begins when it has the job, so it needs no change here (S04 changes only the signal it ends with); say so in the report after reading it.

**Two attacks of the package keep their one answer** (test/attacks.ts, finding TIMPU2-F1): "PDF: 2 million lines, drawn" ends at the shipped time (`time`), "PDF: 2 million lines, drawn without a clock" at the shipped memory (`picture_too_large`). However the clocks change here, neither case and neither answer changes.

## Tests

`clocks:` at least 20, fake timers and the made runner of parent.test.ts (lift the helper into a file both import, unchanged, if needed) with a `send` whose settling the test decides:
- never ready: rejects at 12,000 ms exactly, for `read` and `draw`, and the process is ended; never ready in a second process with one page kept: the page and `resume`; the first ready and then ended for time, the second never ready: as `#judge` says today;
- ready at 11,999 ms and nothing more: `time`;
- a `send` that takes 6,000 ms, then a page after 4,900 ms: read; the same with 5,001 ms: `time` for the page;
- a `send` that never settles: ended at `maxMs`, one that rejects: ended 5,000 ms later at the latest;
- a page finished before `send` settles: the clock counts from the page, and settling does not set it back;
- the job is sent in several pieces: the last one counts;
- `lost` before `ready`, before the first page, after page 3 (the pages, `resume`, no page counted as ended, and a second call goes on at page 4), after the last page, for a text document, for `drawPage` and for `drawCuts` before and after the last picture; a rejected `send` followed by `ended`: `corrupt` as today;
- a page ended for time, then `start` throws, or ends before `ready`: the pages with `resume`; the same with none kept: rejects;
- `signal` before ready, during the upload, after it; no timer is left (`vi.getTimerCount()`) in any of them;
- with real processes (`nodeRunner`): one document of each format reads as before.

**The older case** at parent.test.ts:246 (`maxMs with no page read is time, also when the process never gets ready`) names the old order in its second half: that half becomes the rejection at 12,000 ms; its first half stays. No other older case changes, but one that expects the rejection **with pages kept** (a process that ends before `ready` in the middle of a call): name it. Any other that fails shows a fault of yours.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS03').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs03-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs03-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS03.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS03:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 2 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.

## Done when

- `clocks:` passes with the count above; all tests of the package pass with only the cases named above changed
- a runner that is never ready rejects; one whose upload takes 6 s of `maxMs` still reads; `lost` and a full pool cost no page that was kept
- typecheck, lint and check pass; `Verify: exit 0` after a full verify
- the report has `Interface:` (what the rejection is and how a caller tells it), `Tests corrected:` and one line on clock.ts

## Out of scope

- When a runner says `lost` (S07A), its own 2 s after an end, other figures for the clocks.
