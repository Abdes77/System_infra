# T15N is parked (25 December 2026, chain F)

5 of 13 steps are closed (T15NS01, 02, 03, 03a, 05a) on `claude/final-build-t15n-f`; no step is open. Main d6a2ca746 is merged in and the merge reviewed (`reports/T15NmergeMain.review.md`).
Full `pnpm verify` on the code of T15NS05a: exit 0 twice (builder 3,657 s, reviewer 3,337 s).

**Waits for**, all of it before T15NS04, the next step:

- T15U: T15US05 (buyer columns), T15US07 (posting), T15US09 (credit notes)
- T15I: T15IS06 (posting) and T15IS09 (credit notes). T15IS06 is built and reviewed at 757f40282 on `claude/final-build-t15i-f`; its full verify follows with T15IS10: nothing starts from it as proven.

Both bring T15D. The chain session (`session_016RdqYhGuzd8qWTWriut11c`) wakes this session when both have what is needed. An hourly check-in that finds this file and no such message changes nothing.

**To go on:** `PLAN_REVIEW.md`, "The hold before T15NS04" and "The merge, for both holds"; then its last section (25 December), what the merged code contradicts in the briefs of T15NS04 to T15NS10.
Main has moved since (bundle 2, 67c333883b): it comes in with that merge, once.

**Known**

- K1 took 216 s and 162 s of its 240 s limit in the two runs of T15NS05a; T15NS05, 06 and 08 add cases. No limit moves.
- Owed: the one Fable reading of the finished track's isolation and permission steps (`PLAN_REVIEW.md`, "At closing"); all reviews so far ran on Opus at high.
- For TUI11 (the screens; T15N builds none), from the chain session: `invoicing.documents.post` takes an optional `expectedTotal`. A screen that shows a total sends it; on `stale_version` it loads the draft again and
  shows it, and never repeats the posting by itself.
