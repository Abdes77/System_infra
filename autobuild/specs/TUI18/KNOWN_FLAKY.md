# TUI18: tests known to be flaky, not this track's

Named by the chain session when the track started. When one of them is red: name it in the
report and run that file once more, alone. Do not repair, skip or loosen it. Red a second time:
`STATUS: BLOCKED` with its name. A test that is not on this list gets the same single rerun,
and the report says that it is not on the list.

- `inbox/send/window.test.ts` KINB5 "through the job"
- `inbox/ai/kpi.test.ts` KINB9
- `packages/runtime` `feed.test.ts` "backs off 30, 60, 120"
- permissions matrix `scopes.test.ts` and `delegation.test.ts` (5 s limit under load)
- `isolation/schedule.test.ts` "TSCH attack 10"
- `isolation/print.test.ts` case 8
- `isolation/offline.test.ts` "T21B grants"
- `packages/db` `sql-isolation.test.ts` "with tenant A set"
- `packages/db/test/snapshot.test.ts`
- `tools/db/prune-test-tenants.test.ts`
- server-admin `fleet/alert-rules.test.ts`
- ads-wire-tiktok `answers.test.ts` createAdGroup, and `files.test.ts` "less than a second"
- `page-data-settings.test.tsx` on a cold cache
- e2e `builder-many-roles`

KPIs: K1 over 240 s with 0 leaks is measured once more on a compacted database
(`vacuumdb --full --analyze -d erp_test`); report both readings. K4 can miss by one or two
requests. Report both kinds; raise no limit.
