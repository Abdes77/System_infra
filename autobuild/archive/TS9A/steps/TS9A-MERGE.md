# TS9A-MERGE: merge main into track TS9A (outside the step loop)

The owner's order 14 (22 December 2026) lets this track merge main once now, before acceptance. Main
to merge: `4a3dfb7efe96a48ff64eeee22e377e744e3d1ea5` (fetched; do not fetch a newer one). Merge base 336fbc57. The branch's head
holds the finished steps TS9AS01 to TS9AS07.

## Outcome

One merge commit on `claude/final-build-ts9a` whose tree has everything of main and everything of
this track, with the reporting copy working under the rules main has gained since. Nothing of
main is lost, reverted or weakened; nothing of the track is dropped.

## Read

- `CLAUDE.md`; `autobuild/CHAIN.md` on main ("Rules that keep parallel tracks from colliding", rules
  1 to 10); `autobuild/SPEC.md`; `autobuild/PAUSED.md` ("Overlap with other tracks");
  `autobuild/reports/TS9AS01.md` to `TS9AS07.review.md` (what each piece must keep doing)
- For each conflicting code file, main's commits since the base and why they were made:
  `git log --no-merges -p 336fbc57..4a3dfb7efe96a48ff64eeee22e377e744e3d1ea5 -- <file>`. For `tenant-db.ts`: 4457bb10 and 5b724118
  (T06C, the cap on database work per tenant), 9e9bedeb (T11A, the write path), 81975f28 (T06A).

## How

1. `pg_ctlcluster 16 main start`; `git merge --no-ff --no-commit 4a3dfb7efe96a48ff64eeee22e377e744e3d1ea5`. Fourteen files conflict:
   `.env.example`, `autobuild/FABLE_OWED.md`, `autobuild/kpi.json`, `docs/DECISIONS.md`,
   `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`, `package.json`, `packages/db/src/index.ts`,
   `packages/db/src/tenant-db.ts`, `packages/db/test/write-path/exports.test.ts`,
   `packages/server/src/context.ts`, `packages/server/src/procedures/csv.ts`,
   `tools/accept/suites.json`, `tools/contract-frozen.json`.
2. **The way into tenant data (`tenant-db.ts`).** One prologue: exactly one `.begin(`. A reporting
   read is a choice of pool inside `inTenantTransaction`, so it passes everything main added there:
   the tenant's cap on database work, the deadline, the storage state. Decide from main's code, and
   write down in the report, for the cap: where a reporting read takes and gives back its place, that
   the rerun on the database itself (recovery conflict, lost connection) neither takes a second place
   nor leaks one, that a refusal by the cap is **not** treated as a failure of the copy (no fallback,
   no rerun), and that the probe of `reportingState` cannot use up a tenant's places. The read-only
   refusal of a reporting handle must hold on every write path main now has, the outbox-only
   transactions included. Add a test for each of these that no test covers yet.
3. **The export (`csv.ts`, `context.ts`).** Main audits `records.exportCsv` (T10B), shares the CSV
   rows (T06C), added store options (T06A, moneyCounts), changed hidden fields (T07D) and lets a
   preview export only with the published roles (08cd4e27). Keep all of it. The export's second store
   gets exactly the dependencies of the request's store as main builds them now, only `db` differs;
   every audit or other write uses the request's own handle, never the copy. In-memory or cached
   totals of main must never mix the copy with the database itself. Look through main for any other
   heavy or cached read that would now see the reporting handle.
4. **Shared documents:** keep both sides, main's lines first. `autobuild/kpi.json` and
   `docs/acceptance/suites.json`: main's entries. The security line of `docs/BUILD_REPORT.md`:
   `node tools/checks/findings.mjs --report --write`. `docs/THREAT_MODEL.md`: keep the track's row; if
   main repaired the three T21B rows itself, take main's text for them.
5. `tools/accept/suites.json`: keep every suite and every `minPassed` of both sides (the larger
   floor). Work the budget out again (core 12,600 s, core plus extras 16,200 s; never raised). If it
   does not fit, follow CHAIN.md "Room in the acceptance time budget": lower only timeouts of suites
   far under theirs, each at least 1.5 times a measured time, with the numbers in the report and a
   `docs/DECISIONS.md` line. Do not drop or shorten a suite.
6. `package.json`: both sides' scripts. `pnpm install`; commit `pnpm-lock.yaml` if it changed.
   `pnpm db:setup` and the migrations main added for the test, split and e2e databases.
7. Frozen contracts: `pnpm contract:record`, with the merge record lines the check asks for.
8. New rules of main's checks are satisfied by adding what they ask for, never weakened.
9. Commit the merge when typecheck, lint and check pass (message: "TS9A: merge main <short sha>", with
   the two attribution lines of the last commits of this branch). Later repairs are further commits.
   **Do not push.** No stash, no reset of committed work, no rebase.

## Prove it

Run one long command at a time; the machine has 4 CPUs and PostgreSQL has 100 connections.

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- `pnpm test packages/db`, `pnpm test packages/server/test/csv`, the reporting-copy contract test,
  `pnpm test:contract packages/db/test/contract`, `pnpm test:replica`, `pnpm db:reporting status`
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed`: a missing
  review report of this merge is expected until the review has run; name exactly what is missing
- one full `pnpm verify` run to its end, without a time limit of your own. Before it:
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`. Report its exit code and seconds. Main is
  known to take over 1,000 s here, so the time is a fact to report, not something to repair. A
  failing test is run again alone, and checked on main in a temporary worktree
  (`git worktree add --detach .tmp/ts9a-main 4a3dfb7efe96a48ff64eeee22e377e744e3d1ea5`, removed afterwards) before it is called main's.

## Never

Raise a limit; drop, skip or loosen a test or a check; add a browser test or a screen; edit
`autobuild/plan.json`, `autobuild/state.json`, `autobuild/RULES.md`, `CLAUDE.md`,
`docs/REQUIREMENTS.md`; move, rename or delete documents of other tracks; write a DSN into the
repository; touch a hosted database.

## Report

`autobuild/reports/TS9A-MERGE.md`, first line `STATUS: DONE` or `STATUS: BLOCKED`: each conflict and
how it was settled; the answers of items 2 and 3 with file and line; what changed beyond the
conflicts and why; the commands above with exit code, counts and time; the suite budget; the changed
frozen files by full path; the merge commit; and "Plan changes needed" for TS9AS08 and TS9AS09.
