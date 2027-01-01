# TIMPU3S05B · The command, the sizes, KIMP34

## Outcome

`pnpm ai:eval --task intake.extract` runs the picture cases beside the text cases, one command measures the two sizes of a band, and the KPI command knows KIMP34 and counts the picture cases in KIMP35. Without a key quality and sizes say "not live". (Q40.455, Q40.456)

## Read

- packages/server/test/ai-eval/: cli.ts (`extractRunnables`, `buildReading`, `runEval`), cli.test.ts lines 480 to 610, intake-extract-sizes.ts and its test (the pattern), intake-extract-picture-run.ts, -case.ts and -checks.ts (their exported signatures)
- tools/kpi/intake-extract.mjs and tools/kpi/test/intake-extract.test.ts, whole; autobuild/reports/TIMPU3S05.md

## Owns

- packages/server/test/ai-eval/: cli.ts, cli.test.ts (added tests only), intake-extract-picture-sizes.ts, intake-extract-picture-sizes.test.ts (new)
- tools/kpi/intake-extract.mjs, tools/kpi/test/intake-extract.test.ts; docs/DECISIONS.md

## Do not change

- packages/server/src, the cases and all other files of TIMPU3S05, intake-extract*.ts of the text cases, page-source.ts, `LIMITS`. If one cannot be used as it is: `STATUS: BLOCKED` with the reason.

## What to build

- **cli.ts**: `extractRunnables` gives the picture cases after the text cases; `--live` too. `buildReading` gains the optional member `pictures: { group, half, target, places }` from `pictureFigures`, where `target` is scan and photo of the half `read` together; there only when a picture case ran. Picture runs are kept apart from the text runs: every field of today has the same value as before. In a stand-in report the note of today stays.
- **Sizes** (Q40.456): `intake-extract-picture-sizes.ts [--live] [--efforts …]`, in the form and with the shared functions of intake-extract-sizes.ts: the half `tune` with `limits` of `bandRows` 896 and of 448. Per size: turns, tokens, median and p95 seconds, share within 12 s, rows right. `--live` without a key ends with exit 2 and one clear line, having run nothing. Without `--live` it runs once on the stand-in to prove that it works and says that its seconds mean nothing. Without a key the design's sizes stay: a line in docs/DECISIONS.md (as Q40.439 was settled).
- **tools/kpi/intake-extract.mjs**:
  - `EXTRACT_SUITES`: both test files (`EXTRACT_SUITE` stays the first); `measureExtract` runs them in one call.
  - `KIMP34`, made as KIMP33 is: only from a live report (`--report`), from `reading.pictures.target`: rows right at least 93 %, error at most 7 %, invented at most 0.5 % of the values, of at least 11 documents; else null and "not live". The detail says that a misread value counts as invented. A live report without `pictures` gives KIMP34 as null ("not in this report") and KIMP33 as before.
  - KIMP35 counts the picture cases: `GUARD_MIN` goes from 22 up to the number of guard cases of both files that are not live-only, never lower than 36 (24 text cases pass today, 12 picture cases come). Its detail no longer says that the picture cases are TIMPU3's, and says that every value from a picture is marked as not checked.
  - KIMP33 and KIMP33I read as before.
- **What of tools/kpi/test/intake-extract.test.ts may change, and nothing else** (each named under `Tests corrected:`, with this reason):
  1. `toContain("TIMPU3's")`: that sentence was true only until this track; the new sentence is looked for instead.
  2. The helper `guards()` makes as many cases as the new `GUARD_MIN`; with it `22 of 22 cases pass`, `95.45` and `95.65` become the same shares of the larger number. Still: one failed case misses the target, and one case too few misses it.
  3. `expect(seen).toEqual([[EXTRACT_SUITE]])` becomes the exact list of both files.
  4. The rows that `--step` writes: 3 become 4, with a line for KIMP34 beside the three that stand there.
- **Added tests**: titles `KIMP34:` (a prefix of their own), at least 6: no report, a stand-in report refused, at the marks, each mark missed by a little, too few documents, a live report without pictures. `sizes:` at least 4 in the new file. In cli.test.ts one with two picture cases and one text case: the fields of today, and `pictures`.

## Working on this machine

- **A session may be cut off.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests.
- `pg_ctlcluster 16 main start && pnpm db:setup` once before any test.
- **Slow commands finish sooner, without running less.** `pnpm typecheck`, `pnpm lint` and `pnpm check` at the same time take 77 s, in turn 142 s: one call, a log and an exit code each. Never two `vitest` runs at once, nor one beside a KPI, an evaluation or a full verify: they share one database. One `vitest` run beside **one** lane that does typecheck, lint and check in turn is fine; `pnpm verify` does the same. While you work, run only the files you touch. A script you write to check or measure something ends in about a minute, unless a reliable answer needs longer.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU3S05B').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes up to 50 minutes and the gate does not run it:
  `mkdir -p .tmp; nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu3s05b-verify.log 2>&1 & echo $! > .tmp/timpu3s05b-verify.pid`
  and then **one** background command that waits (`run_in_background`, time limit 2 hours): `until tail -n 1 .tmp/timpu3s05b-verify.log | grep -q "^exit " || ! kill -0 "$(cat .tmp/timpu3s05b-verify.pid)" 2>/dev/null; do sleep 10; done; tail -n 1 .tmp/timpu3s05b-verify.log`. If the last line is no `exit <code>`, the run was cut off: say so under `Verify notes:` and start it again. Change nothing meanwhile. Not again when that log ends with `exit 0` and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- **A test with a time limit that fails** is run once more alone: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The defaults are 5 s a test and 10 s a hook; no test of this track sets another.
- A line of an existing test that you change or remove is named under `Tests corrected:` with the path of its file and the reason; else the line reads `Tests corrected: none`.
- Under `autobuild/` write only `autobuild/reports/TIMPU3S05B.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 5 MB: never open it whole), under `## Final build, track TIMPU3` (add the heading if it is not the last one), one line each, starting `- TIMPU3S05B:`.
- No live model call, no key, no server started, nothing pushed, no commit.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- every check of this step passes, and `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- the report has `KIMP34: not live`, `KIMP35:`, `Sizes: not live`, `Tests corrected:` (the four above, each with its reason) and `Risk:`

## Out of scope

- A live run (docs/HUMAN_TODO.md, TIMPU3S07); a row in docs/KPI_LOG.md or autobuild/kpi.json (`--print` only); a changed size.
