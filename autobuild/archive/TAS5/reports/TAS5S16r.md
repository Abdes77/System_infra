STATUS: DONE

TAS5S16r "Acceptance", attempt 2. No code changed. Attempt 1 failed only because the whole `pnpm verify` passed 3,600 s (its log showed
no failed test); the check is now split into parts. The three rows of attempt 1 stay; its line in `docs/DECISIONS.md` has the new words.

**Warning for the chain session, before the gate runs.** The `pnpm verify` of attempt 1's gate is still alive on this machine: process
group 5443 (`pnpm test`, then vitest 5471 and its forks), parent 1, started 13:11:19 UTC, output still going into
`autobuild/logs/TAS5S16r.build.1.log` at 14:15 UTC. This step did not start it and did not stop it. A gate that runs beside it shares the
processor and the local PostgreSQL, so a check can time out or fail for that reason alone. It should be stopped by whoever owns the gate.
The readings below were taken while it was running.

## Done when

### The readings

`SHARE_KPI=1 pnpm test packages/server/test/share/generated.test.ts packages/server/test/share/time.test.ts` (exit 0, 40 s;
2 files and 40 tests passed):

```
TAS5 KPI viewers: pairs=5000 types=0 fields=0 texts=0 values=0
TAS5 KPI viewers marked: screens=500 further_pairs=1032
TAS5 KPI time: shared_get_p95=35.7ms copy_12=381.8ms blocks=12
```

`ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts` (exit 0, 91 s; 1 file and 2 tests passed):

```
TAS5 KAS15: shares=200 addresses=500 kills=5 twice=0 lost=0
```

Targets: KTAS5A 0 hidden in 5,000 pairs (met); KTAS5B at most 100 ms and 15,000 ms (met); KAS15 0 twice, 0 lost (met). Nothing was
written to `autobuild/kpi.json`.

### The three rows

In `docs/KPI_LOG.md` since attempt 1 (ids `KTAS5A`, `KTAS5B`, `KAS15`, step `TAS5S16r`, "target met"); no second rows were added. The
`KTAS5B` row holds the reading of attempt 1 (20.1 ms, 323.3 ms); attempt 2 read 35.7 ms and 381.8 ms.

`for k in KTAS5A KTAS5B KAS15; do node tools/checks/kpi-log.mjs $k; done`:

```
kpi-log ok: row for KTAS5A
kpi-log ok: row for KTAS5B
kpi-log ok: row for KAS15
```

### The line in `docs/DECISIONS.md`

The one line `- TAS5S16r: ...` under `## Final build, track TAS5` now has the words of point 3 of the brief.

### Processes

Both test commands of this step ran in the foreground and ended. No server was started. PostgreSQL was already running
(`pg_ctlcluster 16 main start` said "Cluster is already running") and is left so. The leftover above is not of this step.

## Deploy:

- Migration: `tenant/4640_shared_screens.sql`. `git diff --name-only origin/main...HEAD` shows no other migration of this track.
- Variables: the only addition to `.env.example` is `SHARE_KPI`, for tests only. No source file of `packages/*/src` or `apps/*/src` gained
  a read of an environment variable.
- No start-up check.
- TAS10 came with main d156b873f, which `origin/main` holds, so nothing of it is in this list.

## Deleted files:

`git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild'` printed nothing (empty).

test:e2e: not run whole locally

Reason: the whole suite ran into its 2,400 s on this machine before this track had a browser test (`docs/acceptance/suites.json`,
25 December 2026). Rule that allows it: the board, order 132. Its three parts (`node tools/e2e/shard.mjs 1/3`, `2/3`, `3/3`) and their sum
are checks of this gate, and GitHub's own `e2e` is asked for by the closing merge. Its entry in `docs/acceptance/suites.json` is as main
left it, and no limit was raised.

## Not verified:

- The hosted renderer.
- A real mail.
- A link opened on a real telephone.

Each will be an item of `docs/HUMAN_TODO.md` (TAS5S17r writes them).

## For the closing merge:

- **Review:** `autobuild/reports/TAS5S14r.review.md` says "Verdict: ships", "Reviewed on: fable". No row in `autobuild/FABLE_OWED.md` is owed.
- **Assistant rules:** the four rows are in `packages/server/src/assistant/rules/screens.ts`: `share` `always`, `sharedRevoke` `always`,
  `sharedList` `read`, `sharedGet` `never`.
- **Contract clause:** ours is **5.8** in `docs/contracts/permissions.md`. `origin/main` at 7215d8ee0 ends at 5.7, so 5.8 is still free. When
  main takes 5.8 meanwhile, ours moves to the next free number, as it moved from 5.7 in the merge of c235e15c7, then `pnpm contract:record`.
- **GitHub:** `e2e` green on the pull request, and beside it the line `three parts: <n> passed` with the seconds of each part, which the chain
  session copies from the gate of this step (it runs after this step).
- **T12I:** its erasure of a person must cover `shared_screens` (owner, addresses, note) and `shared_screen_opens` (`user_id`).
- **TAS7:** one line puts the share form beside a screen (`For TAS7:` of TAS5S19):
  `<Suspense fallback={null}><ShareScreen screen={screen} /></Suspense>` beside `AnswerScreen`, not inside it; a second screen at the same place
  gets a `key`; left out in a read-only workspace and in a support session. Until then a first share can only be made through the API, so
  `assistant.share` stays off.
- **Part 60** (`docs/design/part-60.md` 4.10), the lines of TAS5S18, S19 and S28:
  - `NOT FROM BLOCKS: /shared/<id>: the screen comes out of sharedGet, cut for each viewer, and is no page of the configuration; what stands in it is blocks`
  - `NOT FROM BLOCKS: share form: it runs a module operation with asked values, which needs runOperation (TBLK3 of part 60)`
  - `NOT FROM BLOCKS: /settings/shared: a list over a module's data with row actions, which needs TBLK2, TBLK3 and TBLK5 of part 60`

  `tools/checks/blocks-first-allow.json` (TBLK1) is not in `origin/main` at 7215d8ee0, so nothing is added now. When it is, our addresses get
  their lines there: `/settings/shared` with the track `TBLK12` and `"added": "TAS5"` (without which the check is red), and `/shared/<id>`
  with `stays` and its reason.
- **Conflicts expected**, "keep both sides, keys in the order of `features.ts`": `packages/config/src/features.ts`, both contract and procedure
  index files, `packages/api-contract/test/contract.test.ts`, `packages/server/src/testing.ts`, `packages/server/src/jobs/index.ts`,
  `packages/server/src/print/load.ts` and `build.ts` with `print/locales/en.json`, `packages/print/src/report/chart.ts`, `screen.ts` and
  `index.ts`, `packages/records/test/owner/callers.test.ts` (the register of `owner_id`: both sides' entries),
  `packages/server/src/notifications/kinds.ts` with its test and `notifications/locales/en.json`, `packages/db/src/schema/tenant.ts`,
  `packages/db/test/client-role.extras.json`, `packages/server/test/billing/support.ts`, `packages/server/test/billing-stage/matrix.test.ts`,
  `packages/server/test/isolation/world.ts`, `packages/db/src/tenant-tables.ts` and its test (counted again from the merged code),
  `apps/client/src/router.tsx`, `apps/client/src/next-path.ts` and `views/root.tsx`, `packages/server/src/assistant/rules/screens.ts`,
  `packages/server/test/shell/entries.test.ts`, `packages/server-admin/src/lifecycle/export-columns.ts`, `tools/e2e/reset.mjs`,
  `e2e/README.md`, `packages/runtime/src/index.ts`, `packages/runtime/src/data/RuntimeDataProvider.tsx`, `packages/i18n/src/init.ts` and both
  language files, `tools/accept/suites.json` (the larger `minPassed`, then the suite and `--floor --raise`), `docs/ARCHITECTURE.md`,
  `docs/HOWTO.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/OPEN_QUESTIONS.md` (the count of open questions at its top is counted
  again), `tools/contract-frozen.json` (`pnpm contract:record`), `packages/i18n/test/i18n.test.ts`, `autobuild/FINDINGS.md`,
  `autobuild/kpi.json`.
- **Main has moved:** `origin/main` (7215d8ee0, bundle 9) is 153 commits ahead of `HEAD`. Files changed on both sides so far:
  `.env.example`, `autobuild/FINDINGS.md`, `autobuild/kpi.json`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`,
  `docs/KPI_LOG.md`, `docs/acceptance/suites.json`, `docs/contracts/permissions.md`, `packages/api-contract/test/contract.test.ts`,
  `packages/config/src/feature-keys.ts`, `packages/config/src/features.ts`, `packages/print/src/report/chart.ts` and `index.ts`,
  `packages/server/src/print/build.ts`, `load.ts` and `locales/en.json`, `packages/server/src/testing.ts`,
  `packages/server/test/billing/support.ts`, `tools/contract-frozen.json`.

## Carried from the earlier reports

- TAS5S14r: `TAS5-merge3-L1` (low): `packages/jobs/src/run.ts` skips a `closed` account, so `screens.share.expire` does not empty its
  addresses after 30 days. Not a file of this track; found by reading, not by a test.
- TAS5S20: `minPassed` of `test:e2e` is owed for its new test until a whole run ends in time.
- TAS5S19: the client shell was 1.04 kB under its limit, and nothing in `pnpm verify` looks at `pnpm bundle:report`.
- TAS5S18: two tests can fail for reasons of their own: `billing/ended-debt.test.ts` when it runs beside `advance-notices.test.ts`, and
  "TSCH2 attack 24" of `isolation/schedule.test.ts` on a Saturday from about 07:30 to 10:30 UTC.

Deviations: none in what was built. The `KPI_LOG.md` rows carry attempt 1's numbers, as the brief says they stay. "Verify command" of the
builder's rules was not run here, because point 2 of the brief forbids `pnpm verify` and the gate runs it in parts.

Skipped: the three checks under "Not verified:"; their `docs/HUMAN_TODO.md` items are written by TAS5S17r.
