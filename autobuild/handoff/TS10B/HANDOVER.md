# TS10B: paused by board order 1343 (1 January 2027)

**This section is the newest state; where the text below differs, it holds.** Nobody works on the track now: no agent, server, run or check-in is left. It goes on from Tuesday 5 January
(chains A, C, D) or Thursday 7 January 13:00 UTC (chain F). The session of chain F was `session_016RdqYkwkw53gF2W8oRymQQ`.

- **Branch** `claude/final-build-ts10b-f`. No pull request of it is open. It takes the place of draft pull request 323. Another chain goes on with a copy (COORDINATION section 2) and changes `branch` and
  the session link of `commit_trailer` in `autobuild/plan.json`; `[skip ci]` comes out of `commit_trailer` before a pull request is opened.
- **Closed: 36 of 47 steps**, each built and independently reviewed; since the last hand-over TS10BS24, 25, 28, 28c, 28d, 28b, 26, 28e and 27 (the mover). New were 28c, 28d and 28e.
- **`main` is merged up to 07ecfa14fa** (merges 8, 9 and 10: `autobuild/reports/TS10B.merge8.md`, `.merge9.md`, `.merge10.md`; readings `TS10Bmerge9.review.md` and `TS10Bmerge10.review.md`, both approved).
  The archive repair and the restore rule (3811 to 3815), which this track gave to `main` first, came back with it.
- **The run is paused.** Next commands in a new container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, the same with `--target test` and with
  `--target moved --no-generated`; `node autobuild/ab.mjs takeover`; a check-in of the session's own and `watchdog <id>`; merge `main`; `resume`; `next`. It prints **TS10BS28a** (two alerts for staff).
- **Order of what is left:** 28a, 29, 30, 31, 32, 32a, 33, 33a, 34, 35, 36. TS10BS34 is the one reading on Fable that is still to come.

**Owed**

- **One full `pnpm verify`** for everything since 330738ae52: TS10BS24 and later with merges 8, 9 and 10 (order 1214). Every gate since ran the suites of the packages its step changed, the isolation suites,
  typecheck, lint and check. After merge 10 the three checks and `frozen.mjs --reviewed` ran on this head; its suites ran in the worktree of the merge (`TS10B.merge10.md`), before the repairs of TS10BS27's review met it.
- Not run since the merges: `test:moved`, `test:split`, the browser suites.

**For the steps to come**

- TS10BS31 and TS10BS32: on the minute route several chains of `recordTypeMoves.run` can run side by side for one workspace. They repeat and lose nothing, but the short job of another workspace may wait behind more
  than one slice. Look at it and measure it (review of TS10BS27). The two briefs say it.
- TS10BS33a or 36: `pnpm db:typemoves revert --target`: a `MIGRATOR_TENANT_DATABASE_URL_<ID>` left in the shell counts for `revertType`, while the check before it sees only the target's addresses (low).
- TS10BS34: a few further points for that reading are with the chain session of chain F and in no file, by its word. Ask for them before the brief is used.

**Traps**

- `ab.mjs` issues the next step by itself when a gate passes: `ab.mjs pause <reason>` BEFORE the last gate of a step when something has to be done between two steps.
- Two checkouts with different migrations disturb each other: the global setup of any test run migrates `erp_moved_tenant`, whatever its own target. Prepare a merge in a worktree with a private PostgreSQL server
  (`TS10B.merge10.md`, section on databases).
- `archive.test.ts` in `server-admin/test/lifecycle`: three cases are red in the last hours of a month (UTC). `pnpm db:migrate --target moved` without `--no-generated` ends with 6 failed: tests leave damaged tables there.
- A builder or reviewer that meets a refused command leaves it out and reports it.

**Numbers taken by the track** still to come to `main`: tenant 3302. Already in `main`: platform 3300 and 3310, tenant 3301 and 3811 to 3815.

**Deploy notes for the landing**

- Tenant migration 3302 before the new servers.
- While both releases run, an export under way may end `failed` and is asked for again. After going BACK to the release before, its export files with `.r<rule>.` in the name are removed by hand when a workspace is deleted
  (RUNBOOK, "Export a tenant").
- From the landing on, a record type past 800,000 records is prepared and copied by itself. It is switched only when staff confirm it: the automatic switch is off by default (3300). TS10BS36 writes the steps
  for staff; until it is done, nobody confirms a move.

# TS10B: chain F carries it on (31 December 2026)

Session `session_016RdqYkwkw53gF2W8oRymQQ`, branch `claude/final-build-ts10b-f`,
check-in `trig_01CyTyPbn53QEmLYF3GHHDVP`. `node autobuild/ab.mjs status` says which step is next.

- **Two branches for main go first** (chain session, 31 December), each in a worktree of its own, each with its own draft pull request after its review; TS10B merges main when they are in it:
  `claude/chain-f-archive-keep` (/home/user/archive-keep; archived audit files are checked before a part is dropped; reader on Opus) and `claude/chain-f-restore-rule`
  (/home/user/restore-rule; tenant migrations 3811 to 3815 with their code; the one Fable review). Until pushed they exist only in this container.
- **The run is paused at 31 of 45.** Next is TS10BS28d (an export proves its lease before it writes to its unfinished file; the rule in the file's name), whose brief is not pushed yet.
- `erp_test` was rebuilt at 17:44 UTC: before the next gate `pnpm db:migrate --target test` here.
- **TS10BS24, 25, 28 and 28c are closed**. TS10BS28c is new (finding TS10B-F6, asked for by the chain session) and comes before TS10BS28b.
- Briefs, the plan and `ab.mjs` are guarded once a step is issued: `ab.mjs pause <reason>` BEFORE the last gate of a step, edit, `replan`, `resume`.
- A builder or reviewer that meets a refused command leaves it out and reports; the session decides or asks the chain session (in every open brief).
- **`main` ac70546eec is merged** after it (`autobuild/reports/TS10B.merge8.md`); it holds the repaired `ab.mjs`.
- **Full verify owed** for TS10BS24, that merge and the steps after it: one run on the last commit that holds them (board order 1214). The last green one is 330738ae52.
- No pull request of this branch is open yet, so the commits of `ab.mjs` may carry `[skip ci]`. Take that mark out of `commit_trailer` before one is opened.

# TS10B: stopped by board order 1206 (30 December 2026, 17:40 UTC), released to the chains that build on

**This section is the newest state; where the text below differs, it holds.** Nobody works on the track now; no agent, run or check-in is left.

- **Branch** `claude/final-build-ts10b-e-a`. Another chain continues on a copy of it (COORDINATION section 2) and changes `branch` in `autobuild/plan.json`, also the session link in `commit_trailer`.
- **Closed:** 27 of 44 steps (TS10BS01 to TS10BS23), built and reviewed. `main` is merged up to 44b7b2e62c.
- **Green full verify:** 330738ae52, exit 0 (172,662 passed), covers all of these.
- **Unreviewed:** TS10BS24, commit 6c1b5b201a. Built, its build gate passed (own tests, typecheck, lint, check, the suites of its package); **no independent review, no full verify.** Three
  points its builder names for the reviewer are in `autobuild/reports/TS10BS24.md` (the exclusive lock at the end of a cancel, `cleanStoppedAt`, `tooLate`).
- **Next commands:** new container: `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, the same with `--target test` and with `--target moved --no-generated`. Then
  `node autobuild/ab.mjs takeover`, a check-in of the session's own with `watchdog <id>`, `resume`, `next`: it prints the review of TS10BS24. After its gate: TS10BS25.
- **Remaining order:** 25, 28, 28b, 26, 27, 28a, 29, 30, 31, 32, 32a, 33, 33a, 34, 35, 36. TS10BS34 is the second and last review on Fable (`PLAN_REVIEW.md`, "Fable"); it also covers what
  changed in `packages/db/src/type-placements.ts` and `contract.ts` after TS10BS19 (review of TS10BS23).
- **Open findings:** TS10B-F5 (`restore/kept-again.test.ts`, main's, failed once by chance); `test:legacy` over its limit, on `main` too (TS10BS32a).

**Traps**

- **Merge `main` only between two steps** until the repaired `ab.mjs` is in `main` (board 1199, 1203). `ab.mjs` issues the next step by itself when a gate passes: run `ab.mjs pause <reason>` BEFORE the last
  gate of a step when something has to be done between two steps.
- At a merge git may move this track's `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` into another track's archive (it happened with TUI08): compare
  `git diff --stat <merged main> HEAD -- autobuild/archive`; it must be empty (it is, at this head).
- Draft pull request 323 only gives runs on GitHub; its red marks are of cancelled runs and of one test of `main` that `main` has repaired. A chain on a copy opens its own.
- A full verify takes 70 to 80 minutes here. It ran in a worktree of its own beside a builder that was told to run nothing whole until it ended.

# TS10B: hand-over

State of 30 December 2026. `node autobuild/ab.mjs status` says which step is next; `autobuild/PLAN_REVIEW.md` ("Round fourteen", "Round twelve", "Fable",
"When TS10BS35 ends BLOCKED") says what the orchestrator does at each stop; `autobuild/RUN.md` has the traps of a new container.

- **Chain A holds the track** (board; session `session_016VpDmjwb5yH8whsiYYDi6r`), on `claude/final-build-ts10b-e-a`, a copy of the branch of chain E
  (`claude/final-build-ts10b-e`: never push there). Check-in `trig_01EPMYqr8wErAmThHeipVgPJ`. Reports go to the chain session (`@parent`).
- **`main` is merged up to `44b7b2e62c`** (as `330738ae52`; before it `2f26226093`, the seventh merge, `autobuild/reports/TS10B.merge7.md`, `TS10B.merge6.md` and `TS10B.merge5.md`). TS10A, TS10S and TS7B (regions) are in.
- **27 of 44 steps are done**, the last TS10BS23 (fields added after a move). **Next: TS10BS24.** Briefs corrected after it: TS10BS24 to 27, 28b and 36 (`PLAN_REVIEW.md`, round fourteen).
- **At a merge look at our run files first.** Main carried and then archived the run files of track TUI08, so git moved our `plan.json`, `state.json`, `SPEC.md` and
  `PLAN_REVIEW.md` to `autobuild/archive/TUI08/` without a conflict. `git diff --cached --no-renames --name-status HEAD -- autobuild` shows it; ours belong in `autobuild/`.
- **Board order 1031: each step needs one green full verify.** GitHub's green run on the track's own draft pull request counts; the gates here run the suites of the changed packages.
- The steps 16b, 28b and 32a are marked as children of a rescue, already corrected once: one that fails every attempt is blocked without a rescue, so look at it before its last attempt.
- `TS10BS16a-work.patch.gz` in this folder was a source for TS10BS16b, which is done.

## Open points

- The green full verify for steps TS10BS16b to 23 is there (last section). Before it: Four full runs so far, all exit 1 (`TS10B.merge7.md`, last section): the failures still open at the time were main's. Main has since
  repaired `shared-list`, `media`, `trials/lock-order` and `restore/swap`; the next full run is GitHub's, on the merge of `44b7b2e62c`.
  `restore/kept-again.test.ts` (main's) failed once after the sixth merge and can again (TS10B-F5, open: main did not touch it).
- `test:legacy` is over its limit (669 s of 225 s on 29 December), on `main` too: TS10BS32a, and the keeper.
- Findings to enter in `FINDINGS.md` at closing, if still true: `packages/records/test/rollup/isolation.test.ts` failed four cases once under `pnpm
  test:contract:indexed` (after the merge probably over: `PLAN_REVIEW.md`, round eleven); `test:split` had ten failures in files identical to `main`'s
  (`reports/TS10B.merge2.review.md`); `packages/records/test/rollup/store-answer.test.ts`, "memory-separate" on table storage, failed once in a full run (board order 516);
  `packages/server/test/background/lifecycle-sweep.test.ts` (2,500 rows, 10 s limit) failed twice and passes alone; `totals-k3-repair.test.ts` and
  `totals-tenant-parallel.test.ts` got no parallel workers once (board order 690).
- Reviews owed on Fable: none.

## GitHub's runs (30 December 2026)

Draft pull request 323 exists only for the full verify of finished steps (board order 1031). Every push to an open pull request starts a run, so the commits of
`ab.mjs` carry `[skip ci]` (`commit_trailer` in `plan.json`). To start a run on purpose: no pull request of the lane may wait for a machine; then push a commit without that
mark. The head that is to land must not carry it.

## Full verifies

- **30 December 2026, 17:13 UTC, 330738ae52: exit 0** (172,662 passed, 92 skipped, 4,717 s, local). It covers TS10BS16b to TS10BS23 with `main` 44b7b2e62c. On GitHub the
  browser suite was green on d3d9b65874 (run 52764679804; TS10BS22 with `main` 2f26226093). The four local runs and the one on GitHub before it were red (`reports/TS10B.merge7.md`, the comment on pull request 323).
- The next one covers TS10BS24 and later.
