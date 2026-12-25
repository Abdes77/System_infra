# TAB6S10 · Merge the needs: TAB2 and TAB3

## Precondition, checked before anything else

`node autobuild/steps/tab6-needs.mjs remote` must exit 0. It fetches, and prints which case holds:

- **Case A**: `origin/main` holds TAB2 and TAB3.
- **Case B**: every building step of TAB2 and TAB3 is `done` on its pushed branch with its review applied, for TAB3 above all **TAB3S14a** (the review of applying, undoing and watching: `registerPlatformApply`) and **TAB3S14b** (the review of the guard, its caches, the staff procedures and the merges: `armFor`); and TAB3's branch holds today's `main`, or joins it without a conflict in code.

While it exits 1 this step does not start, and neither does any step after it (TAB6-session.md, point 2). **A builder who is started all the same and finds exit 1 changes nothing and writes no report**: not BLOCKED, not a line. The gate then answers `no_work`, and no attempt is lost.

**TAB2's head**: at least 15774e4fd of origin/claude/final-build-tab2-e (order 542 of the board: it holds `main` b069e2035, and its second independent review passed; no full verify, browser suite or KPI had run on it). `remote` prints the newest commit of the branch. When that is a later one, look at `git log --first-parent 15774e4fd..<it>`: only merges of `main` and changes whose review is named there or on the board (`node autobuild/coord.mjs board`); else merge 15774e4fd or the last commit the board names. Because no full verify had run on it, a failing test may be TAB2's own: run it on the head alone (`git worktree` under `.tmp/`, removed afterwards) before you look for the fault in the join.

Why case B waits for TAB3 to have joined `main`: on 24 December 2026 the two conflicted in 22 code files (contract.ts, platform-api.ts, tenant tables, isolation inputs, delete.ts). Settling them here too would make a second version of reviewed security code. That join belongs to TAB3.

## Outcome

The branch holds TAB2's and TAB3's code as it was reviewed, TAB6's own work and today's `main`, with the run files of TAB6, and everything of the three tracks passes together.

## Read

- autobuild/steps/TAB6-common.md; the output of `tab6-needs.mjs remote`; the reports TAB6S02, S05a and S11 (`Settled details:`, `Frozen:`)
- docs/HOWTO.md, search "merge" for lists and generated files; in docs/DECISIONS.md the newest lines `CONTRACT … | merge of:` (the form)

## Owns

- the merges; conflicts; packages/server/test/experiments/text-cases/golden-mails.json (point below); packages/server/test/experiments/tab6-together.test.ts (new, small); docs/DECISIONS.md

## Case A: `main` holds both

1. `git merge --no-ff --no-commit origin/main`.
2. Settle the conflicts (below), then the run files as in case B, point 3, then commit.

## Case B: from the reviewed heads

1. First `git merge --no-ff origin/main`, settled and committed.
2. Then, if `remote` names it, the head of TAB2, and then the head of TAB3: `git merge --no-ff --no-commit <the commit it printed>`. If TAB2's head is an ancestor of TAB3's (`git merge-base --is-ancestor`), only TAB3's.
3. Each time, before the commit, put back TAB6's run files, because the other track's must not overwrite them:
   - `git checkout HEAD -- autobuild/plan.json autobuild/state.json autobuild/SPEC.md` (a file that HEAD does not have is taken out of the index and removed);
   - of `autobuild/steps`, `autobuild/reports`, `autobuild/failed`, `autobuild/reviews`, `autobuild/wip`: every path the merge adds (`git diff --cached --name-only --diff-filter=A -- autobuild`) and every path it changes goes back to HEAD's state, with this **one exception**: a report `TAB2S*` or `TAB3S*`, in autobuild/reports or in autobuild/archive/TAB2/reports and autobuild/archive/TAB3/reports, that a `CONTRACT` line of docs/DECISIONS.md names as its review stays, because `frozen.mjs --reviewed` looks for it;
   - git may take a closing commit of the other track for a rename of **our** run files into its archive: `autobuild/archive/TAB2` and `TAB3` are theirs byte for byte (`git checkout <their head> -- autobuild/archive/TAB2`, when it is there);
   - `autobuild/PLAN_REVIEW.md` and `autobuild/FABLE_OWED.md` as HEAD has them; a line of FABLE_OWED.md that the other track added is TAB2's or TAB3's to bring.
4. Write into docs/DECISIONS.md, `## Final build, track TAB6`: which heads were merged (full commits), that their building steps were done and reviewed (TAB3S14a, TAB3S14b), and that the track's pull request goes into `main` only after theirs.

## Commits and run files

The merges are the only commits a builder of this track makes, because the gate refuses an unfinished merge. Each message says what was merged and ends with these two lines:

```
Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_016RdqYmToSwgCt2bQoawSat
```

No push. The running build has written into autobuild/state.json since the last commit, so before the first merge copy `autobuild/{state,plan}.json` to `.tmp/tab6-run/`, set both back to HEAD (else git refuses the merge), and after the last merge commit copy them back byte for byte: the gate compares them.

## A second attempt

A retry keeps the tree and the merge commits. If `git log --merges` shows a merge of this step already: keep the heads it has (they stand in the commit, the report or DECISIONS), merge no newer ones, and go on with what is left. If `.tmp/tab6-run/` holds the two files and autobuild/state.json is not as there, put them back first.

## Settling conflicts

- Both tracks added lines: keep both, `main`'s first. Counts and sorted lists are worked out again, never chosen.
- Code of the engine is TAB2's and TAB3's: take theirs as reviewed. TAB6 adds to it: exports in packages/server/src/experiments/index.ts, `experiments.texts` in the admin contract, two lines in audit.ts, one in tools/checks/experiments-imports.mjs, names in the tests that list procedures.
- TAB3's guard has no way round a gate, also in a software test; a test of TAB6 that relied on one is changed, never the gate.
- `pnpm-lock.yaml`: take theirs, then `pnpm install`. `tools/contract-frozen.json`: `pnpm contract:record` after the documents are settled, with a `merge of:` line for every frozen file whose hash is new.
- **golden-mails.json**: an entry of `billingMail` or of a billing mail may be written anew **only where `origin/main`, TAB2 or TAB3 changed that text on purpose** (name the commit in the report); else the difference is a fault of the merge. The other files of text-cases never change.
- packages/server-admin/test/tenant-access/logged.test.ts holds the exact list of files that import `experiments/`: main's test, with TAB2's and TAB3's files added.
- Migrations keep their numbers: 4310 to 4328 of the needs, 4350 of TAB6. `pnpm db:migrate` for the three targets on databases that already have 4350: if the runner refuses the order, rebuild the local databases (docs/HOWTO.md), and say in the report what a hosted database will meet.
- Any conflict in packages/db/src, packages/server/test/isolation, packages/server-admin/src/{procedures/delete,lifecycle,restore,tenant-access}* is written down in the report with both sides and the choice: the reviewer reads them first.

## The small test

`tab6-together.test.ts`, on the real modules: `armFor` for a group of texts without a registered kind does not throw and gives no content to lay over; `textApply` of TAB6S05a satisfies `ApplyFns<SqlRunner>` (a typed constant); `TEXT_LIMITS` names `use` and `send`; `texts_in_use` answers in the merged database.

## The briefs that wait

They were written against TAB3 at eb3fc7780, before its steps S10a to S14b. Compare every interface, name, file and line that TAB6-common.md and the briefs S05b, S01b, S04b, S06, S09b and S07 quote with the merged tree: `armFor`, `Arm`, `ApplyFns`, `registerPlatformApply`, `TestKind`, `Proposer` (two forms and the optional `past`: TAB6S06, S05b; TAB4's is right when it is there, and no reason for a line), `Reader`, `openTests`, `forgetOpenTests`, `isInUse`, `experiment_policy`, `revenueGoal`, `paidGoal`, `measureRevenue` (at 15774e4fd as quoted; only comments changed since 314955bcb), `figuresOfSample`, `platform.deleted_signups`, `figuresWithoutPayers`, `experiments.{create,start,stop,list,report}` with their refusals and `confirm`, `wantedVersion`, the entry `KTB10`, lifecycle/delete.ts. Each difference is one line under `Plan changes needed:` (brief, what it says, what is true now); none: `Plan changes needed: none`. The session changes the briefs, not you.

## Done when

- `node autobuild/steps/tab6-needs.mjs tree` exits 0
- `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing
- `pnpm db:migrate` for the three targets, `pnpm check:migrations`, `node tools/checks/frozen.mjs --reviewed` exit 0
- `pnpm test packages/db packages/experiments packages/experiment-rules` passes; `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/api-contract-admin` passes
- `pnpm test packages/server-admin/test/{restore,lifecycle,fleet,gate,overrides,tenant-access} packages/server-admin/test/coverage.test.ts packages/server/test/billing packages/server/test/email` passes
- `pnpm kpi:k1 --gate` exits 0 (it runs the whole of packages/server/test/isolation and the contract tests)
- `node autobuild/steps/tab6-checks.mjs phases` exits 0; one full `pnpm verify` ends with exit 0 (TAB6-common.md)
- the report has `Verify:`, `Merged:` (each head, the merge commits, the case), `Conflicts:` (each file and the choice), `K1:`, `Deploy:`, `Plan changes needed:`

## For the reviewer

**Do not open the diff your prompt names**: it holds TAB2 and TAB3 whole, some 88,000 lines that were reviewed on their own branches. Read `git show --remerge-diff <merge commit>` for each commit under `Merged:` (what the join decided, nothing else), the files under `Conflicts:` against each parent, and the small test. In this order: tenant isolation, definer functions and their rights, gates of the guard, lists of procedures and permissions, the rest.

Is a line of any of them missing or changed by the join? Does a run file of another track stand in the tree? Is the review of TAB3S14a and S14b that the join relies on really there (its report, on TAB3's branch or in its archive)? Is an entry of golden-mails.json changed without a commit that meant it? Take three interfaces from the list above and check that `Plan changes needed:` is complete for them.

## Out of scope

- Any change of TAB2's or TAB3's behaviour. A fault you find in it goes to autobuild/FINDINGS.md and into the report.
