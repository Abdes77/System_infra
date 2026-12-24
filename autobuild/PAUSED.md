# TS6B is paused (24 December 2026, about 08:30 UTC, until 29 December)

The first account pauses until its reset; the chain session (session_016VpDmofqeEMTHahKnhzyj4) ordered the
stop and this hand-over. The run is paused in `autobuild/state.json`, no agent runs, everything is pushed.

## Where the track is

16 of 19 steps are done and reviewed (TS6BS01 to TS6BS13). Left: J1 and J2 (the join with TS7B, not in
`plan.json` yet), the security review, TS6BS14 (its repairs), TS6BS15 (acceptance), TS6BS16 (documents),
the closing. No pull request is open. Merged so far: TS6A, `main` b97228fce, T11F's final head aefcedae7
(2468564bf), each with an independent review in `autobuild/reports/TS6Bmerge*.review.md`.

## What to do next, in this order

1. `git fetch origin`; check the review of the last merge below; a new container: `pnpm install`,
   `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `git fetch --unshallow origin` when shallow.
2. Merge TS7B: `main` when it holds `autobuild/archive/TS7B/`, else its head in the lane (pull request 192,
   1eebd4622 on 24 December, holds main 70fff32f; a repair may have moved it: ask the chain session or read
   claude/final-build-ts7b). An Opus agent (high) does it as it did T11F's (rules: the first bullets of the
   merge prompts are in CHAIN.md, "Rules that keep parallel tracks from colliding"); then an independent
   review. Keep TS7B's region guard on client reads from a reporting copy.
3. Read `autobuild/specs/TS7B-JOIN.md` at that head. A planning agent (Opus, high) turns its J1 and J2 into
   two steps between TS6BS13 and TS6BS14 (each Opus, high, each reviewed by Opus, high) and adds to
   `autobuild/steps/TS6B-security-review.prompt.md` what section 2 of the file names. J1 or J2 answers finding
   TS7B-F3 (closed by TS6BS09b: yes with the test's name, or no). `node autobuild/ab.mjs replan`, `resume`.
4. After J2: stop B of `autobuild/steps/ORCHESTRATOR_NOTES.md` (the one Fable review; on Opus with a line in
   `autobuild/FABLE_OWED.md` when the week's Fable usage is at 70 % or more), then TS6BS14, 15, 16.
5. The closing (same file). TS6B lands after T11F and TS7B. Delete `autobuild/specs/TS7B-JOIN.md` and this
   file in the closing commit. Tell the chain session when the track is archived: TS7C waits for it.

The check-in is trig_01DHzjKz47Lsx5ZoVEHij217 (hourly); it is switched off for the pause and must be
switched on again.

## The review of the last merge

2468564bf (T11F's final head) is approved: `autobuild/reports/TS6BmergeT11Ffinal.review.md`, no defect. The full
`pnpm verify` ended on that commit with exit 0 in 1,794 s (76,465 tests passed); after it only files under
`autobuild/` changed. Not run on the merged code yet: the browser suites, the acceptance suites, the KPI
measurements other than K1 and K2 (step TS6BS15), and anything against real Neon or RDS.
