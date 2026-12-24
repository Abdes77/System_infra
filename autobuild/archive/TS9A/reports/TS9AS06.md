STATUS: DONE

Done when:
- `pnpm verify`: exit 0, "verify: ok in 895.5 s" (after `prune-test-tenants.mjs --all`).
- `pnpm perf:csv`: exit 0, printed `KR2_RESULT {"rows":50000,"main":{"p50":8570,"p95":10952},"reporting":{"p50":8704.5,"p95":9790.8},"percent":2}`; copy +2 % (met).
- `node tools/checks/kpi-log.mjs KR2`: "kpi-log ok: row for KR2"; row: `| 2026-12-18 | TS9AS06 | KR2 | main p50 8570 ms; reporting p50 8704.5 ms; +2 % | recorded; target at most 20 % slower: met |`
- `pnpm test tools/perf/test/csv.test.ts`: 8 tests passed.
- The command purges its tenant in `finally` (also after failure) and ends the reporting pools.

How: `tools/perf/csv.ts` imports `useTestDatabases` (now exported from writes.ts), `readingOf`, `stepTag`, `logRow`, `isMain`. One deal is made through the API, the other 49,999 are copied set-based as the migrator (INSERT ... SELECT, tenant set, table from `recordTablesOf`). One warm-up per variant, five alternating timed exports; each "with the copy" export is proven by a pg_stat_activity backend with the run's application name whose state_change is after the export began; a "without" export must show none. Rows 50000, not truncated, equal csv for both variants, else exit 1 with no row.

Deviations:
- The script is `tsx --tsconfig tsconfig.base.json tools/perf/csv.ts`: the repo has no root tsconfig.json, so plain tsx used the classic JSX runtime and the sign-in email failed ("React is not defined").
- pg_stat_activity hides other roles' state from the migrator, so the proof reads it as LOCAL_SUPERUSER (test-only helper credentials) over one short connection.
- Search for existing code (rule 14): none needed, the harness's own readingOf/percentiles are used; no package added.

Skipped: none. Hosted-database target is TS9AS09 (out of scope).
UI_DEFERRED: none (no screen).
