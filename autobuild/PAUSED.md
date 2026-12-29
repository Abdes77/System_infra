# T15N is parked (chain A, 29 December 2026)

5 of 13 steps are closed (T15NS01, 02, 03, 03a, 05a); no step is open. The run is taken over for chain A on
`claude/final-build-t15n-f-a` (a copy of `claude/final-build-t15n-f`, to which nothing is pushed any more).
All eight steps left wait: T15NS04 needs the code of T15U and T15I, and every later step needs T15NS04
(`node autobuild/steps/t15n-checks.mjs needs invoices` refuses on 29 December).
Merged in: main d6a2ca746, reviewed (`reports/T15NmergeMain.review.md`). Main 5067f0a71 (T15D is in it) is **not** merged
yet: it comes in with T15U and T15I, so that the merge, its full verify and its review are done once.
Full `pnpm verify` on the code of T15NS05a: exit 0 twice (builder 3,657 s, reviewer 3,337 s, 25 December).

**Waits for**, all of it before T15NS04, the next step:

- T15U: T15US05 (buyer columns), T15US07 (posting), T15US09 (credit notes)
- T15I: T15IS06 (posting) and T15IS09 (credit notes). T15IS06 is built and reviewed at 757f40282 on `claude/final-build-t15i-f`; its full verify follows with T15IS10: nothing starts from it as proven.

State on 29 December: T15IS06 is done; T15IS09 is built (ebd71c83b), its review unfinished; T15US05, 07 and 09 are open.
They go on in `claude/final-build-t15i-f-a` and `claude/final-build-t15u-f-a`.
Chain A's session wakes this session, or starts a new one (`node autobuild/ab.mjs takeover`), when both have what is needed.
There is no hourly check-in: create one when the track goes on.

**To go on:** `PLAN_REVIEW.md`, "The hold before T15NS04" and "The merge, for both holds"; then its last section (25 December), what the merged code contradicts in the briefs of T15NS04 to T15NS10.

**Known**

- K1 took 216 s and 162 s of its 240 s limit in the two runs of T15NS05a; T15NS05, 06 and 08 add cases. No limit moves.
- Owed: the one Fable reading of the finished track's isolation and permission steps (`PLAN_REVIEW.md`, "At closing"); all reviews so far ran on Opus at high.
- For TUI11 (the screens; T15N builds none), from the chain session: `invoicing.documents.post` takes an optional `expectedTotal`. A screen that shows a total sends it; on `stale_version` it loads the draft again and
  shows it, and never repeats the posting by itself.
