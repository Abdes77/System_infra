# Plan review of track TS9A

## Planner's answers to `node autobuild/ab.mjs validate`

- "the last step should be kind accept": the owner's rule for this track (15-17 December 2026) puts
  the acceptance run (TS9AS08) before the documents refresh (TS9AS09), as in TS9M; the documents
  take their readings from TS9AS08's report, and TS9AS09's checks prove added lines only.

## Planner's notes

- Reviews (after round 1): every review runs on opus at high, none on Fable (CHAIN.md, "Fable
  reviews wait for the owner"); TS9AS08 has no review (it repairs nothing). Independent section-12
  reviews by an agent that did not see the work: TS9AS01, TS9AS02, TS9AS03, TS9AS05 and the
  whole-track review of TS9AS07; each has a row in `autobuild/FABLE_OWED.md` (Fable second look
  owed), as has this plan review. TS9AS09 fills their commits.
- Every attempt or review try that `ab.mjs` prints as fable (a retry ladder included) runs on opus at
  high, with a FABLE_OWED row.
- Changed from the spec, without changing what is required: the CSV test lives in
  `packages/server/test/csv/` (where the CSV tests are); the standby folder is `.tmp/replica`
  (git-ignored; `tmp/` is not); the K1 cases, `@erp/db` ones included, are in
  `packages/server/test/isolation/reporting-copy.test.ts` because `pnpm kpi:k1` runs only that
  folder; `.env.example` lines are written in TS9AS01 because the `env-example` check fails as soon
  as the code reads the variables; the outline's TS9AS06 (no review) gets an opus-high review to
  enforce reuse of `tools/perf/writes.ts`; TS9AS07 is of kind `integrate`; the acceptance adds
  `e2e-gate:reviewed`, `--floor` and K3 to K7 measured against the track's start commit 336fbc57
  in a worktree (the TS9M lesson: `autobuild/kpi.json` can be days old).
- The stand-in URL is never a committed literal: tests take it from `reportingStandInEnv` of
  `@erp/db/testing`, built from the running process's client URL (the `db-access` check forbids
  `*_DATABASE_URL` names outside `packages/db`); checks build it from `.env.test` at run time.

## Round 1 (critics A, B, C): each finding and how it was applied

- A1: TS9AS01 `reportingState` first checks the copy's identity, cached per URL: `unsafeReason` of
  role-safety.ts exported internally (no copy), `current_user` = the client URL's user,
  `current_database()` and `system_identifier` (where readable) = the primary's; else `error`. Tests in
  reporting.test.ts (admin URL, other database); K1 case 7 in TS9AS05; DECISIONS line "reuse existing
  role-safety check instead of port" with a check; THREAT_MODEL row names the control.
- A2/B2: TS9AS04 runs `pnpm perf:seed` before three timed runs, reports `du -sh` and `df -h`,
  timeout at least 1.5x, budget rechecked; Done-when line plus a check grepping the report. TS9AS08
  runs `pnpm perf:seed` before the acceptance run (brief and check).
- A3: TS9AS02 reruns a copy read once on the database itself after a connection-class failure (socket
  errors, 08xxx, 57P01-57P03, 53300), drops the cache entry, logs `error`; one rerun in total with the
  recovery-conflict rerun; test with the probe forced usable and a closed port.
- A4: `endReportingPools()` added to `@erp/db/testing` (TS9AS01); one application name per test file in
  S01, S02, S03, S05, S06; S05 and S07 sample `pg_stat_activity` during `pnpm test:split` and write
  "peak connections ... of max_connections" lines (checked); never raise max_connections.
- A5/C1: TS9AS07 is opus/medium, review opus/high as the independent whole-track section-12 review with
  an isolation remit; tenant-db.ts, reporting.ts, env.ts and csv.ts change there only for a defect
  shown by a failing test; FABLE_OWED row.
- A6: S01 and S05 prove "no tenant left" on the same backend (`pg_backend_pid()`), after a normal read,
  a `TransactionTimeoutError`, a throwing `fn` and (S05) the conflict rerun.
- A7: exit 3 only for a denial of runuser/pg_basebackup/pg_ctl after the folder was created and
  chowned; stderr quoted; the S04 reviewer reruns it. In the refused case TS9AS08 still records
  `accept:run --only test:replica` without --strict; KR1 "not run" in KPI_LOG and BUILD_REPORT.
- A8: the export's `asOf` is the earliest `tx.asOf` of its transactions; DECISIONS line (checked); test
  with a probe changing between pages.
- A9: TS9AS05 writes the DECISIONS line interpreting the copy rule (checked), the THREAT_MODEL threat
  names the 300 s snapshot against database-loaded policy, and its reviewer confirms no read skips the store.
- A10: tenancy.md §9 gets rows for `reportingStandInEnv`, `setReportingProbeForTests`,
  `endReportingPools` and `poolProbe`'s `opts` under the same record line; check greps §9.
- A11/C3: plan-review row added to FABLE_OWED.md.
- B1: TS9AS07 sets the variable in `tools/dev/stack.mjs` after `...dbEnv` and `...envFile`; `dbEnv` and
  `tools/db/local-env.test.ts` are protected and checked unchanged.
- B3: reviews of S04, S06, S07 are opus/high.
- B4: `reportingStandInEnv(databaseId, applicationName, fromDatabaseId = databaseId, fromRole = 'client')`;
  used for `zz` (S01, S05) and the admin URL (A1); S05 told to import `tenantDbFor` from
  `../../../db/src/tenant-db.ts`.
- B5: `poolProbe(databaseId, text, role?, opts?: TenantDbOptions)` named; with A10 the §9 rows replace
  the earlier "no §9 rows" DECISIONS line, and the check greps §9 for them.
- B6: the one-prologue guard check is also in S02, S05 and S07.
- B7: `setReportingProbeForTests` (any call) resets the log limiter; no fake timers.
- B8: `db:reporting` env = `{ ...commandEnv(target), ...REPORTING_* of process.env }`.
- B9/B10: S03 and S06 use `crmWorkspace`/`answer`/`DEAL` and `grantFeatures`; S06 inserts 50,000 deal rows
  by set-based SQL into `testRecordTable()`/`tableOf`, exports as `ws.members.viewer`, purges at the end.
- B11: S05 records a leak as a finding (step TS9AS05, closedBy the test) and runs `findings.mjs --report
  --write`; S08 runs `--closed` for TS9AS01-08 and fails on an open high/critical TS9A finding.
- C2: FABLE_OWED rows for S02, S03, S05; their whys updated.
- C4: TS9AS09 fills the commits of the TS9A rows (`git log --grep '^TS9AS0n'`); a check fails while a
  TS9A row says "filled at review". The brief names FABLE_OWED.md as its one extra file under autobuild/.
- C5: S04 review opus/high with the named remit; check that `vitest list --filesOnly` with and without
  `ERP_REPLICA_TESTS=1` differ by exactly the replica test file.
- C6: each "with copy" export in S06 must show a backend with the stand-in's name whose `state_change`
  is after it began; the review checks equal warm-up and alternation.
- C7: a fair measurement over 20 % is `STATUS: BLOCKED` with the numbers, never retried or tuned.
- C8: S08 check fails when K3/K5/K6 start readings equal those of `git show 336fbc57:autobuild/kpi.json`.
- C9: S09 sonnet/medium with review opus/high.
- C10: line added under planner's notes.
- C11: S02 effort high.
- Not applied: none. `node autobuild/ab.mjs validate`: 0 errors; the one warning (docs after accept)
  is answered above.
