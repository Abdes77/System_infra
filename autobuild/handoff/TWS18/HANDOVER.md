# TWS18: hand-over, 25 December 2026, 06:05 UTC (chain E's copy)

Branch `claude/final-build-tws18-e`, taken over from chain A's `claude/final-build-tws18` at 18d94bb5c. This note replaces autobuild/HANDOVER.md. Delete both at closing.

**To go on:** full history (`git fetch --unshallow origin`), `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `node autobuild/ab.mjs takeover`, `resume` when paused, `next`.

**Done and reviewed:** every building step. Last one: S14b, head 49014a774. S14 (independent review of the rebuilt door) and the review of S14b both ran on Fable; none is owed. S15 (documents) is reviewed.

**KWS9 (e)** was met in the one counted run of S13c: code asked for 1.019 (1.004 to 1.037), code entered 1.034 (1.017 to 1.054), target 1.05. The second interval ends just over the target.

**Left:**
1. TWS18S16c, the acceptance (TWS18S16 with a new id and 5,400 s for KWS9 in its gate; see docs/DECISIONS.md). First the full verify by the builder, then the gate: K1, K2, K4, KWS9 (77 minutes, nothing else may run on the machine), browser suite. No reading of it exists yet.
2. Closing, CHAIN.md step 6: archive, delete autobuild/specs/TWS18, merge `main`, full verify, `pnpm test:e2e`, the KPIs again, 'ready' to the chain session (it opens the pull request).

**The merge of main** (dry run against 3709b473e). TWS7 is in `main`. Conflicts in content: .env.example, autobuild/kpi.json (keep main's, measure ours again), autobuild/archive/TWS7/state.json (main's), docs/{ARCHITECTURE,BUILD_REPORT,DECISIONS,HOWTO,KPI_LOG,THREAT_MODEL}.md and docs/contracts/tenancy.md (keep both sides), packages/db/src/{contract,platform-api}.ts, packages/db/src/schema/platform.ts, packages/db/test/client-role.extras.json, packages/server/{package.json,src/cron.ts}, packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/client-functions.test.ts, pnpm-lock.yaml, pnpm-workspace.yaml, tools/checks/pins.mjs, tools/contract-frozen.json, vitest.config.ts. Git takes our autobuild/steps for TWS7's: archive the run first, and take main's autobuild/archive/TWS7 whole. The merge changes a frozen contract and permission lists, so it gets an independent review.

**To carry at the merge:** the lines for docs/RUNBOOK.md of TWS18-F11 (alarm of the door's table) and F13 (restart), now only in docs/DECISIONS.md. The stricter K1 (order 441): `platform.door_marks` against the fingerprint of whole.ts. order 432 (JSON types), 679 (no URL.canParse), 684 (`door-clean` must run in every billing stage).

**Open, for others:** F13's repair belongs in the shared database pool (packages/db) and has no owner. `@erp/server` does not export `createMemoryRateLimiter`, `addressKey`, `clientIp`, which TWS1 needs for `GET /_s/ticket`. The rest for the closing message: the last paragraph of autobuild/HANDOVER.md and the report of TWS18S16c.
