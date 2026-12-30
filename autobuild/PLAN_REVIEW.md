# Plan review of track TIMPUR

Three critics read the first plan (14 steps, spec of commit 311953223): **A** architecture (spec and briefs), **B** step design, **C** cost. The coordinator chose what is
applied; the planning agent held each claim against the code first and applied it. The plan had 13 steps then, and three waited outside it. **The rescue replan at the end of this file came later and wins where the two differ.**

Tried by the planning agent before writing: SIGALRM through `/bin/sh -c 'exec env -i ...'` gives exit code 142, also in an endless loop; the 60 made-up documents read by real processes, 4 at a time, take 8.3 s;
the server's type check passes with the test helpers of `packages/intake-docs` in it; the new path and content checks against 19 right and wrong changes in a throwaway repository; the merged plan with the waiting steps validates.

## Critic A, architecture

| # | Finding | Outcome |
| --- | --- | --- |
| A1 | The facts of a machine have no named source, and two objects of the answer can disagree | Applied. Spec table and Q40.704; S06 `MachineFacts` names the source of each and has `recorded`; S07 refuses a disagreement (three cases); the waiting S10 maps them. Seen in the package: the run always has `region` and `timeout`, the record always `persistent`; its own region, policy and limit are optional. |
| A2 | A host that fails is told like a crash of the document | Applied, differently in one point. Third end reason `lost` (S03, types.ts; Q40.706, Q40.714); S07A one case for each host error. **A rejected `send` does not decide `lost` in parent.ts**: with `host.ts` a crashed child makes the pending write reject too, so a document that crashes the reader would be tried again for ever. The runner alone says `lost`, also for a refused upload. |
| A3 | A call under way goes out again after the end, because the package tries each request three times | Applied. `AbortSignal` on every call but `make` and `remove` (S06), one controller for each machine (S07), `kill` in the middle of an upload in both ways (S07A); the row "Retries" and Q40.704 corrected. |
| A4 | The entry's own clock ends it with SIGKILL, which the runner reads as `memory` | Applied. `startClock` takes the signal; machine ways 14 (exit code 142), `host.ts` stays at 9 (S04, which now owns clock.ts); the late hand-over is a case of S07A. Side effect: told as `ended`, a text, Word or e-mail file caught by it is `corrupt` and not `time`; a PDF only loses the page. |
| A5 | A full pool throws away pages that were read | Applied. With pages kept nothing rejects (S03); case in S07A. |
| A6 | "2 s after the deleting began" does not bound a machine still being made | Applied. Decision 6, S07A, "making never settles", KIMP65 on fake timers at most 14,000 ms. Added: the 2 s after an exit also hold the fetching of the rest; a rest that does not come is `lost`. |
| A7 | The runner has nothing to compare `entry` with | Applied. `ENTRY` stands once, in a small file that parent.ts and `./machine` share (S05), so it cannot drift. |
| A8 | The runner's own size limit would read as a crash | Applied. `memory`, as parent.test.ts:692 has it for `host.ts` (S07, Q40.706). |
| A9 | The comment "Types only" in .dependency-cruiser.cjs becomes untrue | Applied. S07 may correct that comment; a check compares the rest line by line. |

## Critic B, step design

| # | Finding | Outcome |
| --- | --- | --- |
| B1 | Tests that start processes fail on a slow machine | Applied in part. Own limit 70 s and the `PATIENT` clocks of host.test.ts in every brief that starts processes. `ALONE_FILES` is the repository's own way (vitest.config.ts, project `node-alone`; the file stays in every full run), but docs/HOWTO.md does not name it; it only wants a reason on record for a change of that file, so the briefs ask for one. The list serves server-side files only: packages/intake-docs runs in the browser project, so S12's file there cannot stand in it. Entries only after measuring, held by a check. |
| B2 | The search over the image would hit table.ts and comments | Applied (S05), with two cases that prove the search still finds a plain import and a key. |
| B3 | How S11 reaches the vendor's package | Applied: `createRequire`, as tools/bundle/report.mjs:136 does. |
| B4 | S06 to S08 cannot repair what they find in S04 and S05 | Applied, S07A included. Files named, path checks and `protect` to match; a repair also runs the whole package's tests, and existing cases there stay protected. |
| B5 | S10 and S11 block the run while the ruling is missing | Applied. Out of plan.json; briefs in autobuild/specs/TIMPUR/waiting/. Added there: `plan-steps.json` with their checks and `protect`, so that `replan` does not need them written again. S12 and S13 have the three cases. |
| B6 | S13 edits designs that RULES.md closes | Applied, as a named exception for the two files. |
| B7 | S07 and S11 are too large | Applied. S07 and S07A; TIMPURS11 (frame, clean-up, points 1, 2, 3, 5, 6, 9) and TIMPURS11A. A point not built yet is "not tried", so the command cannot exit 0 early. |
| B8 | The 50 ms limit of S02 measures the machine | Applied. A name is cut to its last 4,096 characters first, proven by a spy; text.ts and html.ts under Owns. |
| B9 | The type check does not cover the stand-in | Applied, wider: `test/adapters/machines` alone would leave out the runner's tests, which stand beside it, so `test/adapters/document-*.test.ts` is added too. |
| B10 | Renamed tests are lost at closing | Applied. `Moved titles:` in the JSON form of `count.mjs --moves` (S09). |
| B11 | Importing a .mjs, and long commands | Applied. The `@ts-expect-error` line of settings-module/docs.test.ts (S05, S06); detached runs with one background wait (S12, S13). |

## Critic C, cost

| # | Finding | Outcome |
| --- | --- | --- |
| C1 | S02 and S05 on too dear a model | Applied. Sonnet, medium; review opus, high. |
| C2 | No limit on what the track adds to the full verify | Applied. 120 s, a share for each step (note in plan.json, `Seconds added:` in each report, the sum in S13); the target wins. S07A's 200 jobs with made programs, S08's with the real entry. The seed is `READER_TEST_SEED`; the check env-example reads test files too, so S07A adds that line to .env.example. The largest shares are tight: S04 and S07 each read all 60 documents three times, about 25 s. |
| C3 | Ten readers at once on 4 CPUs | Applied. At most 4 real ones in a file; the pool with made programs. |
| C4 | S13 reads everything, S10 says things twice, rule 14 is long | Applied. One grep for the labelled lines, S12's report whole, named sections of the spec; the facts of the vendor once; `Existing code:` in one line. |

## Not taken

The coordinator's decision: these stay as they are. The coordinator gave no reasons; those here are the planning agent's.

| Proposal | Why it can stay |
| --- | --- |
| Shorter waits between looks at the verify log | Looking more or less often changes nothing about the length of the run. |
| Drop checks that a gate runs twice (new tests, selftest, licences, findings) | The gate then stands by itself, whatever the builder ran. |
| Fewer runs of the KPI files in S13 | The figures in the documents come from one last run. |
| No full verify in S09's "no" branch | Every step has its full run (`autobuild/CHAIN_C.md`, difference 8). |

Independent checks: every brief says which may run at the same time on 4 CPUs (lint with check, then typecheck, then the test files; files that start readers one after another).

**What stays unproven:** everything about the real host, until the live trial. The shares of the budget are calculated from one measurement, not from the tests, which do not exist yet.

## Rescue replan, 29 December 2026

TIMPURS01 came back BLOCKED: its code is said to be right, one limit of Q40.700 could not be met. The coordinator decided what changes; the planning agent measured first, with the saved code and without changing it.

**The comparison (TIMPURS01R, Q40.700).** A wrong check corrected, not a lower bar; the reviewer of TIMPURS01R is asked to judge exactly that.

| | Before | Now |
| --- | --- | --- |
| Mean difference of a picture, of 255 | at most 4 everywhere | at most 4; at most 6 for scan-04, scan-06, scan-11 and scan-14 turned by 90 |
| The same over the means of 2 by 2 pixels | not looked at | at most 2.5 for every picture, places too |
| Proof that a shifted cut fails | 8 pixels, one page of text | the same, and on the four scans turned by 90: 8 pixels to each side, and 1 pixel up and down, over both limits |

Measured over 607 pictures (44 documents, their pages, turns 0 and 90; 264 are places). Over 4: five pictures, all of the four scans at 90 (5.76, 4.53, 4.49, 4.13, and one place 4.03). Next highest 3.91. Means of 2 by 2: at most 1.83, places at most 1.53. First bands of the four scans moved by 8 pixels: at least 9.65 and 6.45; by one pixel up or down at least 6.23 and 3.63. One pixel sideways gives 5.90 on scan-06, under 6, so only the new measure (3.51) catches it there; the brief says so.

**Other changes**

| What | Why |
| --- | --- |
| TIMPURS10 and TIMPURS11 are back, before TIMPURS12 | Order 1022 of the board is the ruling they waited for. Its conditions are acceptance points and checks of the two. |
| TIMPURS11 and TIMPURS11A are one step | Same folder, nothing that ships, one form for 13 small files; the hard half of TIMPURS11A, a machine with an open network, is gone. At least 34 tests in place of 28. One full verify less. |
| No other steps merged | TIMPURS02 to TIMPURS04, TIMPURS07 to TIMPURS10 hold the border or the checks; TIMPURS05 and TIMPURS06 are in different packages. |
| TIMPURS12 and TIMPURS13 do not depend on TIMPURS10 and TIMPURS11 | The order makes the attacks cover them. A condition that cannot be met then stops two steps and not the track. |
| The runner's file is document-runner.ts; new `readingWith` in TIMPURS07 | TAS12 makes document-reader.ts, and will register an object of that shape. |
| The host of the binding has no option at all, not even for tests | "Fixed in code" can then be seen in the text of the file; a test hands in a `fetch`. |
| The trial: at most 20 machines, 19 planned, lowest, middle and highest | Trial size. 3 pairs in point 11 show a leak that is always there, not a rare one; the report has to say so. |
| The shares of time add up to 146 s | The comparison of Q40.700 takes about 36 s in place of 10. The target wins. |
