# Plan review, track TIMPU1

- `node autobuild/ab.mjs validate`: 0 errors, 0 warnings. 18 steps; every step has `skip_verify`, its own checks through
  `autobuild/steps/timpu1-checks.mjs`, and `node tools/verify.mjs --only typecheck|lint|check` (`autobuild/CHAIN_C.md`, difference 8).
- No step or review on Fable: TIMPU1S12 and the plan review run on Opus at high, each with its line in `autobuild/FABLE_OWED.md`.
- Pull request 103 is in this branch, so only `Verify: exit 0 in <s> s` counts; the second form of the line is gone everywhere.
- Split or added against the spec's outline: S01B (the reading process, which the spec's corrections want before the first reader); S02 and
  S02B; S04 and S04B; S07 (what is visible) and S07B (lines, `resume`); S11 and S11B. Order: S01, S02, S02B, S03, S01B, S04 and on.
- The spec's `pnpm accept:run --only verify,check:selftest --strict` cannot pass its fixed 1,000 s here (difference 5): the gate of S13 runs
  `check:selftest`, `frozen:reviewed` and `e2e-gate:reviewed` through `accept:run`, and the builder's full run to its end stands for `verify`.

## A. Decision of the chain session (the two checks that refuse new processes stay as they are)

1. Applied: `src/process/entry.ts` is the one file that runs inside the reading process; all limits of 10.1 stay (S01B, S04 to S09).
2. Applied: `readDocument(input, runner)`, `drawPage(input, runner)`; `ReaderRunner` and `ReaderProcess` in S01; clocks, ended pages, caps and joining
   in `src/process/parent.ts`, tested with a made-up runner and fake timers. The check `guard` refuses the word `child_process` in `src`.
3. Applied: `test/node-runner.ts` and `test/read-many.ts`. One process may read several test documents one after another (a job after a job);
   the public functions always open one for one document and close it.
4. Applied as "outside the plan": `block` works only after an agent was issued and reported BLOCKED, which costs an agent and is what `autobuild/PLANNING.md`
   section 12 forbids as an expected outcome. The brief is `autobuild/steps/TIMPU1S14.md`, not in `plan.json`; it names the one more file in each of the two checks.
5. Applied: S13 items 5 and 6, checked by `final` (a section in `docs/HUMAN_TODO.md`, the report line `Waiting for the owner:`). The way without a check change: the reader as a service of its own, as the PDF renderer is; described only.
6. Applied: "Before you start" and the BLOCKED condition are gone.

Consequence, for the chain session: TIMPU cannot go live before the owner's answer or that service; TIMPU2 and TIMPU3 need a runner in their own test code to measure from files.

## B. Critic A, architecture

- A1. Applied, with the closure: tried here, 27 packages; the real paths of the packages alone do not load, their `.pnpm/<name>/node_modules` folders do, all eight packages and the canvas's binary; `.env.test` is refused. The whole store is not needed.
- A2. Applied: the count of ended pages is a field of the state and of `resume` (S01B, S07B), with a case at the default limits over several calls.
- A3. Applied: length-prefixed frames, refused from the prefix, answers in parts, the parent's event loop runs between them, `MAX_CELLS` as a design gap, the 5,000,000 character table in S04 and S11. JSON instead of `node:v8`: the parent should decode nothing richer from a process that read hostile bytes.
- A4. Applied: S09 draws a 600 dpi colour A4 and a picture just under `maxPixels` within `maxMemory`, or sets a lower limit as a design gap; never the code `time`.
- A5. Applied in another form: the runner is a parameter, so tests bring their own with flags and entry, and `readWith` is not needed; `drawWith(input, runner, limits)` is internal.
- A6. Applied: `MAX_DRAWN_PIXELS`, and a tall page whose bands are timed.
- A7. Applied in the entry itself, before any parser loads; `node:net` stays a written limit (S01B, S13, S14).
- A8. Applied: text under a picture drawn later is hidden (S07), with cases both ways.
- A9. Applied: joining is `parent.ts`, tested in S01B; S08 owns it too.
- A10. Applied: `packages/intake-docs/node_modules/officeparser/...`.
- A11. Moot (decision A); S14 says that entry and file come in one commit.
- A12. Applied: CCITT, JBIG2 and JPEG 2000 fixtures in S09, drawn through the runner.

## C. Critic C, model, effort and cost

- C1. Applied: the reviewer runs the step's commands; the full run only when the review changed a file the rest of the repository uses, for every step, S01 included (`report` looks).
- C2. Applied to S02, S02B, S03, S10 (kind `test`) and S11B: no full run unless a file outside the package and `docs/` changed. S12 the same.
- C3. Applied: S04, S04B, S05, S06 reviewed at Opus high; S04 and S04B built at Opus high.
- C4. First half moot; second half done (103 is merged).
- C5. Applied: `autobuild/steps/timpu1-checks.mjs`, protected in every step; since `protect` guards builders only, `guard` also refuses a change of it in the review. The briefs name the commands and say not to open `plan.json` (now 70 kB, was 110).
- C6. Applied: the waiting block of TIMPR; the old JSON is deleted first; `report` also compares the run's start with the changed files in the build phase.
- C7. Applied: S01 on Sonnet high, reviewed by Opus medium.
- C8. Applied: `review` null on S13; `final` compares the report and `docs/KPI_LOG.md` with the printed lines (all of KIMP31; of KIMP32 the counts, since times differ from run to run, and the row with the report).
- C9, C10. Applied. C11. Applied with headings, `grep` and `awk`, no line numbers.
- C12. Applied: shared text of a brief is about 45 lines, was 57; the second `Verify:` form is gone.

## D. Critic D, step design

- D1. Applied: `final` refuses a shallow clone. D2. Entry moot; S02, S02B and S03 stand before S01B. D3. As A5.
- D4. Applied, one part changed: `SPAWN_TIMEOUT` only for tests and hooks that start a reading process; clocks of `parent.ts` run on fake timers; one attack runs at the shipped 5,000 ms; one test a document in S10; `under-load.mjs` in S01B, S10, S11B. Not taken: `ALONE_FILES`. It would need `nodePackages` and its frozen
  test as well, and design 13.3 gives this track no more than one added line in shared lists. Instead no wall-clock time is asserted in vitest: the tests print the figures and the gate, which runs the package alone, judges them.
- D5. Applied: the times of the default reporter, which count hooks. One number everywhere: 100 s of summed file time (about 40 s of wall time on three workers).
- D6. Applied. D7. Applied: S04 and S04B. D8. Applied: two borders, 3,000,000 bytes, earlier groups frozen (`docs`).
- D9. Applied: S02 and S02B. D10. Applied: S11 and S11B; so KIMP32 is printed as two lines, attacks and damaged files.
- D11. Declined for the reviewer (C1); for the builder covered by C6 and the comparison of times.
- D12. Applied: `kind.ts` is tested itself, no test asserts the interim answer. D13. Applied: `test/fixtures/`, memory measured in the reading process.
- D14. Applied: at least 10 found tables, 11 clean tables and 500 places; the two lines of S12, checked by its reviewer.

## Dry run of `timpu1-checks.mjs`

On a stand-in clone outside the tree, with a throw-away package and a stand-in `pnpm`: `guard`, `tests`, `docs`, `report` and `final` each passed on a correct state and failed on a wrong one (a process start in `src`, tests over the time, a missed target, a changed earlier document, a missing, red or stale full run, documents changed
without their line, a review outside the package, missing sections). The time reading was also tried on real vitest output (`packages/stock`). Not tried: S01's look into `node_modules` with `officeparser` installed, and the real test output of the package.

## E. TIMPU1S14 becomes a step (22 December 2026)

The chain session reports the owner's answer to D12, "Allow the one file". So A.4 to A.6 above are history: TIMPU1S14 stands in `plan.json` after TIMPU1S11B and before TIMPU1S12, which now tries the shipped runner; TIMPU1S13 states
the decision instead of asking for it and quotes the diffs of `tools/checks`. Only TIMPU1S14 may change `script-sandbox.mjs`, `egress-allow.json` and the cases of these two checks (protect list, and `guard` in the review too, with the exact
content allowed). "No network" was tried and is not true in general on Node 22: the brief of TIMPU1S14 has the table, and `guard` and `final` refuse the claim. TIMPU1S07 also repairs a PDF that starts with a byte order mark; the
steps from TIMPU1S07 on name the notes that earlier reviews left for them.

## F. How the test time is measured (23 December 2026)

D5 above stays (100 s added up, about 40 s of wall time), but the sum is now taken with one worker (`--maxWorkers=1`): under parallel workers it measured the load of the machine. The same 1,014 green tests gave 101.4 s with the default workers, 67.1 s with two and 44.1 s with one. The limit did not move and no test was dropped.
`timpu1-checks.mjs tests` also prints the wall time with default workers, which fails nothing (27.8 s at the change; over 60 s at closing is a finding). Budgets, measured the same way: S11 18 s, S11B 28 s, S14 7 s, S12 3 s; a step that does not fit repairs the cause. Decided by the chain session of chain D, 23 December 2026.
The reviewer of TIMPU1S11 confirms the diff of the script and the count of tests.

## G. TIMPU1S15 and TIMPU1S16 (24 December 2026)

Both were decided by the chain session on 24 December 2026, after the independent looks of TIMPU1S14 and TIMPU1S12. TIMPU1S15: the reading process ends when its caller is killed, its memory gets a true bound, what a taken-over one can reach is tried and written
down for the owner (`intake.documents` stays off until 12.TIMP-10 and a renewed yes). TIMPU1S16: hiding rules with combined selectors are resolved or marked, and an e-mail whose two bodies differ says so. From here on every review runs the tests, tries attacks of its
own and lists what it ran and read, and nobody ends a process by name. `timpu1-checks.mjs` gets the entries of the two steps, the line `Memory:`, and lets TIMPU1S15 change the reason in `tools/checks/egress-allow.json`; no limit and no other rule changed.

TIMPU1S17 (same day): the doors TIMPU1S15 closed in JavaScript are attacked by an agent that did not build them, the clock and the picture decoding of the caller are tightened and named. It may change only the reason in `egress-allow.json`. The owner's question D12 is asked anew by the chain session, so no step of this track writes it.

TIMPU1S18 (same day): two claims that the review of TIMPU1S15 had let go to save test time get their cases back (one page with three long pictures within 5 s; a fresh process for every document, with a control on a shared one). No limit changes.

TIMPU1S19 (24 December 2026, ordered by the chain session at 15:32 and 19:36 UTC): the sentences of D12 and its repetitions are held against the reports, with a reviewer who did not see the work. The rules of `decided()` in the gate script about D12 and 12.TIMP-9 follow main now: they asked for D12 answered and 12.TIMP-9 done, and main asks D12 anew (pull request 194), whose text wins. The OWNER line stays required. The time of the test files is judged in two sums (same rulings; docs/DECISIONS.md).
