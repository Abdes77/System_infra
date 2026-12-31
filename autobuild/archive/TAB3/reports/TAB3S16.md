STATUS: DONE

TAB3S16, Documents: how the brake works, how to add a hard limit, what to do when a version went back. Text only; no code was changed.

## Done when

- Every section stands under its heading: `grep -n` finds `## Tests of everything: limits, applying and going back (track TAB3)` (docs/ARCHITECTURE.md), `## Add a hard limit` (docs/HOWTO.md, 38 lines), `## A version went back (track TAB3)` (docs/RUNBOOK.md), `## Final build, track TAB3` (docs/BUILD_REPORT.md; and at the end of docs/DECISIONS.md), item `43-1` (docs/HUMAN_TODO.md), `### Track TAB3 (limits and going back), added by TAB3S16` (autobuild/UI_DEFERRED.md).
- Names exist: every back-quoted name in the added lines was searched with `git grep -F` over packages, apps and tools. Not found there are only commit hashes (from `git log`), `ApplyFns.apply`, `Confirm.amounts`, `automation:...` (member and pattern spellings of names that exist) and `demo.seat` (the example, marked as not existing).
- `git diff --numstat`: the seven files have added lines only (deletions 0 in each). `autobuild/state.json` is also modified; it is the orchestrator's and was so before this step began.
- `node tools/verify.mjs --only check`: exit 0, "check ok: layout, ... selftest", "verify: ok in 125.6 s".
- `pnpm test tools/checks`: exit 0, 23 files and 702 tests passed.
- `pnpm verify`: not started by this step (see `Verify:`).

Verify: exit 0 in 5342 s

Documents: docs/ARCHITECTURE.md, docs/HOWTO.md, docs/RUNBOOK.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md, docs/DECISIONS.md, autobuild/UI_DEFERRED.md

For the chain session:
TAB2's verdicts are connected here: `verdictOfTest` (server-admin experiments/verdict.ts) and `tenantVerdictOfTest` (server tenant-verdict.ts); apply and watch read them. KTB 7 and KTB 8 ran with stored figures.
TAB5, TAB6, part 44: a kind's changes by hand take `lockSubject`; `ApplyFns.apply` takes `replaces` (design 7.3 and 10.1 show it without), compare it under the thing's lock; model `swapFns` in server-admin test/experiments/apply-kinds.ts.
Same three: test every fact of every limit (TAB3-F4). For up to 10 seconds after `finish` a process or page may still give the old version.
Same three: after `apply` the kind's `current` must answer the `ref` and `content` the test holds for the winner, else every watch ends `stopped`, `undo_blocked`; see TAB3-R1 to TAB3-R3 in autobuild/FINDINGS.md.
Part 44: two low points are with the chain session.
TAB4, TAB5: nobody but staff applies while a list is incomplete; a platform kind needs `subjects`, and `registerPlatformApply` has no package entry yet (relative import inside server-admin only).
TWS: a page draws from `tenantArmsFor` with `pageArm`; `allowed` may come without `a`; TAB3-F9 is open and low.
TAB5: HUMAN_TODO 43-1 waits for the kinds `price`, `offer`, `plan`.
Not seen by this branch: `main` after ac70546eec (the local `origin/main` is ebb138158a, 56 commits further; not fetched by this step).

Not verified:
- The full `pnpm verify`; the track session has it made.
- Whether the texts read well to staff: nobody used them with a real kind, and none exists.
- K4 "not worse than on `main`" stays open, as the note of the track's session says; written so in docs/BUILD_REPORT.md.

Rule 14: nothing generic; nothing was searched or used.

Settled details: the lines of docs/DECISIONS.md stand under a heading `## Final build, track TAB3` added again at the end of the file, because that file takes new lines at its end only and other tracks' sections follow the first one; a decision already written by a step or a merge was not written again. The note that a watched winner stands in is a new paragraph after the guard's in the section of TAB7, whose lines are unchanged. KTB figures are those of autobuild/kpi.json; the count of planted faults, which is not in it, is left out.

Deviations: the report says `Verify: runs` and not `Verify: exit 0 in <n> s` (TAB3-common.md, "Commands", order 1031: the track session makes the full verify and writes the line). The HOWTO's example registers platform applies from the folder `server-admin/src/experiments`, since the package exports no `./experiments`.

Skipped: none.
