# TVSP2: independent review of the two merges of main

By an agent that did not see the work, on Opus at high, 24 December 2026. Read-only: it ran no test and no verify. Verdict for both merges: **pass with notes**.

Covered: merge 779b96ed3 (main d156b873f) up to 7a562875d, and merge 79480a169 (main cc4631227) up to 5ec83052b. **Not reviewed:** a5aeb8c6e (the repairs of the checks below), 2f3f13695 and the count baseline 81ff8029e.

## Result
- Every line one side added to a file changed on both sides is still there, or deliberately replaced.
- Product code that differs from main: `middleware/rpc.ts` (METAS: 291 procedures compared with main's way, no difference), two link checks (`URL.parse` for `URL.canParse`), `keepParsed` in `packages/config` (platform templates only), the test option `scheduleEveryMs` in `packages/jobs`. No behaviour of tenant isolation, sign-in or permissions changes.
- The isolation and permission suites, `packages/permissions`, `.github` and `tools/checks` are main's. No limit of a main test raised, no skip added. `sql-isolation.test.ts` is main's.

## Notes and what became of them
| Note | State |
| --- | --- |
| `layout-frozen` and `guards` took any merge titled "main" as main's | repaired in a5aeb8c6e: the second parent must be in origin/main |
| `guards` also accepted TVSP2S05d's older `sql-isolation.test.ts` | repaired in a5aeb8c6e |
| `baseline-refresh --main` accepted an incomplete report and did not name newly skipped tests | repaired in a5aeb8c6e |
| a needless mock in `scope-index-review/implies.test.ts` | removed in 2f3f13695 |
| the count baseline was still that of d156b873f | refreshed in 81ff8029e |
| `packages/server/src/auth/after-answer.ts` (main's) adds one process-wide listener at every module reset; 12 loads give a MaxListeners warning. Tests only | open |
| `URL.canParse` is still used in `procedures/webhooks.ts:105`, `sso/connections.ts:260`, `sso/fetch.ts:31` and `:101`: in a long-running process it refuses hosts with letters like "ü". Fails closed | open, main's code |
| main's `rebuild-grown.test.ts` has no case that a second run waits, and none for the bounds of `REBUILD_ABOVE_MB` | open, main's gap |
| `isolation-probe.test.ts` can hold 20 to 40 connections at once, as on main | open |
