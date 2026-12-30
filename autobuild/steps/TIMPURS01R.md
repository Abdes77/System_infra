# TIMPURS01R · Pictures cut in the reader: the finished work, with a comparison that can be met

## Outcome

`drawCuts` as TIMPURS01 built it, checked with a critical eye, with the one check corrected that was wrong as written, and a full verify at exit 0. The caller's process decodes no picture, and the signature is final from here on. (Q40.700)

## Start from the saved work

TIMPURS01 came back BLOCKED. Its code is said to be right; its comparison with today's functions could not be met. **Do not build it again.**
1. `git status --short`, then `git apply --check autobuild/failed/TIMPURS01.patch` and `git apply autobuild/failed/TIMPURS01.patch`. It brings only files under packages/intake-docs. When they are already there, an earlier session did this: go on from it.
2. Read autobuild/reports/TIMPURS01.md, then the whole change (`git diff`, and the new files) as if a stranger had written it, against Q40.700. What you find wrong you repair, and name it under `Repairs:` (else `Repairs: none`).

## Read

- autobuild/SPEC.md, "Decided here", Q40.700 and Q40.715; docs/design/part-40.md 15.1 point 3 and 15.4
- packages/intake-docs/src/pictures/{sizes,plan,bands,draw,page,canvas,errors}.ts, src/index.ts, src/types.ts, src/process/{protocol,parent,entry}.ts; test/{cuts,cuts-caller}.test.ts, test/pixels.ts

## Owns

- packages/intake-docs/src/pictures/**, src/index.ts, src/types.ts, src/process/{protocol,parent,entry}.ts
- packages/intake-docs/test/cuts.test.ts, test/cuts-caller.test.ts; test/shapes.test.ts (the list of exports), test/imports.test.ts (only if a new file needs naming)
- docs/DECISIONS.md: your lines, and **one line replaced** (below)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- The signature of `drawCuts` (autobuild/reports/TIMPURS01.md, `Interface:`), `hiddenText` always `'unknown'` in this step, one encoding at `QUALITY` 85, `drawPage` and its result. `cutBands`, `wholeImage` and `cropPlace` stay in bands.ts for the comparison and are not exported.

## The corrected comparison (decided by the coordinator; do not choose other limits)

**Why the old one was wrong.** Today's functions encode twice (92, then 85), the reader once at 85, as Q40.700 demands. On a page of plain noise that difference alone goes over 4 of 255, so "one round" and "at most 4 everywhere" exclude each other. The cut itself is right.

In cuts.test.ts, for every drawable document, its pages, turns 0 and 90 (180 and 270 for text-01), **bands, wholes and places**:
1. `difference` (mean over the pixels) stays at most **4**. Only for pictures of `scan-04`, `scan-06`, `scan-11` and `scan-14` turned by 90, named in one constant with the reason, it is at most **6**. The same four upright, and everything else, keep 4.
2. New, for **every** picture without exception: the mean difference over the means of 2 by 2 pixels (each colour by itself; at an odd edge the pixels that are there) is at most **2.5**. This is what makes the check stronger as a whole: noise evens out, a shifted cut does not.
3. The proof that it can fail stays for text-01 as it is, and is also made on the **first band of each of the four scans turned by 90**: moved by 8 pixels to each of the four sides it is over **both** limits (6 and 2.5); moved by **one** pixel up and down it is over both too. One place of scan-04 the same with 8 pixels.

Measured on this machine by the planner with the saved code (607 pictures, 264 of them places), so you know what to expect:

| | per pixel | 2 by 2 |
| --- | --- | --- |
| over 4: first band at 90 of scan-04, scan-14, scan-11, scan-06; third place of scan-04 at 90 | 5.76, 4.53, 4.49, 4.13; 4.03 | 1.83, 1.65, 1.64, 1.55; 1.40 |
| the most of all other pictures | 3.91 | bands 1.50, places 1.53 (hand-01) |
| those four first bands moved by 8 pixels, the least | 9.65 | 6.45 |
| moved by 1 pixel up or down, the least (scan-06) | 6.23 | 3.63 |

Sideways one pixel gives 5.90 on scan-06, under 6: there only the second measure catches it (3.51), so do not ask it of the first. When a figure of yours is over a limit, look for the cause and report figure and cause: **no limit is raised by you.**

## docs/DECISIONS.md

The saved patch does not hold this file; the five lines `- TIMPURS01:` are there already. Replace the one that begins `- TIMPURS01: OPEN` (it asked for this decision) by `- TIMPURS01R:` with: what was wrong and why (above), the two limits, the four documents, your figures for the most and the least, and that Q40.700 of the spec says the same. The other four stay.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS01R').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs01r-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs01r-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS01R.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS01R:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 36 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.
- **Two files outside this package** (here this takes the place of "when it fails alone" above) were red in TIMPURS01's full run and green alone: packages/server-admin/test/revenue/deletion.test.ts (a foreign key from `funnel_events` to `signups`) and test/restore/imports.test.ts (one more hook, `voice.keep_recordings.off`). Never edit, skip or weaken them. Run the full verify; green: done. Red **only** in files outside packages/intake-docs that pass alone: run it once more, and name them under `Verify notes:`. Red again: find out whether they fail without this change: `git worktree add --detach <a new folder outside this repository> HEAD`, `pnpm install --offline --frozen-lockfile` there, then `pnpm exec vitest run packages/server-admin/test` in both trees one after the other (they share the database), without `--project`; when that shows nothing, one whole `pnpm test` in the copy. Remove the copy at the end.
- Then, and only then, the first line of the report is `STATUS: NOT GREEN: <the files, and whether they fail without the change>`, **not** `STATUS: BLOCKED`: this step has no second rescue, and that word would close it and all that follows. The gate then counts a failed attempt and the orchestrator decides. The same for anything else you cannot solve: report it that way, with what you know.

## Done when

- `cuts:` (at least 62, with the 58 of the saved work) and `caller:` (at least 15) pass with exactly the limits above; every older test of the package passes; of the older files only the list of exports in shapes.test.ts is changed
- `src/index.ts` loads, and `drawCuts` answers, while loading the canvas in the caller fails
- typecheck, lint and check pass; `Verify: exit 0` after a full verify
- docs/DECISIONS.md: the `OPEN` line is gone, `- TIMPURS01R:` holds the decision with its figures
- the report has `Interface:` (word for word, final), `Limits:` (both, with the most measured, places apart, and the least of the moved cuts), `Decodes in the caller: 0`, `Repairs:`, `Existing code:` and `For the chain session:` (as in the report of TIMPURS01)
- **Reviewer, judge exactly this:** is the comparison now a correction of a check that was wrong, or a lower bar? Try to make a wrong cut pass (moved by a pixel, scaled, another strip, a neighbour's rows) on a named scan and on another document, and say under `Limits judged:` whether anything passes that the old check would have caught. Also read Q40.715 in the spec: is it whole, can it be built with `lookAtPage` and `hiddenGlyphs`, does it promise more than it can hold? Answer under `Q40.715:`; do not change the spec

## Out of scope

- Working out `hiddenText` (S01A), `detail` and attachments (S02), the clocks (S03), callers in other tracks.
