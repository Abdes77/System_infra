# TUI18: tests known to be flaky, not this track's

Named by the chain session when the track started. When one of them is red: name it in the
report and run that file once more, alone. Do not repair, skip or loosen it. Red a second time:
`STATUS: BLOCKED` with its name. A test that is not on this list gets the same single rerun,
and the report says that it is not on the list.

- `inbox/send/window.test.ts` KINB5 "through the job"
- `inbox/ai/kpi.test.ts` KINB9: at line 166 (missing outcomes) or 215 (time); write down which (board order 398)
- `packages/runtime` `feed.test.ts` "backs off 30, 60, 120"
- permissions matrix `scopes.test.ts` and `delegation.test.ts` (5 s limit under load)
- `isolation/schedule.test.ts` "TSCH attack 10"
- `isolation/print.test.ts` case 8
- `isolation/offline.test.ts` "T21B grants"
- `packages/db` `sql-isolation.test.ts` "with tenant A set"
- `tools/db/prune-test-tenants.test.ts`
- ads-wire-tiktok `answers.test.ts` createAdGroup, and `files.test.ts` "less than a second"
- `page-data-settings.test.tsx` on a cold cache
- e2e `builder-many-roles`
- `isolation/reports.test.ts` cases 3 and 4; `isolation/knowledge-playbooks.test.ts` attacks 9 and 10
- `tools/backup/test/run.test.ts` (one snapshot); `packages/db/test/storage-default.test.ts` afterAll
- `packages/server/test/intake/decide/speed.test.ts`

**No longer flaky** since the merge of main 1a4435b2d, which repaired them: `sso/entry.test.ts`, `tools/test/e2e-shards.test.ts`,
`inbox/ai/reply.test.ts`, server-admin `fleet/alert-rules.test.ts`, `packages/db/test/snapshot.test.ts`. One of them red is a finding: name it.

Seen red once in this track and on nobody's list, cause unknown, for the ready report:
`packages/db/test/registry/sealed-path.test.ts` "5b" (S03, a run across midnight UTC) and
`packages/db/test/isolation-probe.test.ts` "cannot be dropped because some objects depend on it"
(S09). Both passed alone and in the next full run.
`packages/server/test/inbox/widget/routes.test.ts` "answers 429 with retry-after past 10 new sessions an hour" (gate of S13): line 314, a fresh
address got 429 instead of 200; green in the gate's second run and in the gate after the review. Red again: write down the line.
`packages/server-admin/test/restore/import-schedules.test.ts` "A10 an active schedule whose job is gone is armed once" (S17's first full
verify: two rows instead of none); green alone and in the next full run.

KPIs: `pnpm kpi:k1` needs `--gate`: without it the exit code is 0 even when it is red. K1 over 240 s with 0 leaks is measured once more on a compacted database
(`vacuumdb --full --analyze -d erp_test`); report both readings. K4 can miss by one or two
requests. Report both kinds; raise no limit.

**K6** (board orders 412 and 419, which correct order 407): recorded with `--gate`, as always. `e2e/perf/warm-start.spec.ts`, `e2e/device/warm-start.spec.ts`
and `e2e/device/wipe.spec.ts` lines 267 and 285 are red only where the browser reports offline (`navigator.onLine` false), such as a network
namespace with nothing but loopback; the keeper repairs that in the product. So run every browser suite in the container's normal network, where
`navigator.onLine` was true on 24 December. Red there: check `navigator.onLine` first; true means that it is this track's finding.
