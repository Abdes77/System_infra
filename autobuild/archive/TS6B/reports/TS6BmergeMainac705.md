# TS6B: merge of main ac70546eec (bundles 17 and 18, TIP10, TUI16, TUI19, TSHO18 repairs, order 1187)

Prepared on branch `ts6b-merge-prep` in a worktree of its own, parents e5562e45cd and ac70546eec (merge base 0a1f28e748). Staged, not committed, not pushed. **No test, typecheck, `pnpm check` or database command ran here**, because another measurement needed the machine. The merge is joined by `git merge`, never by squash, rebase or cherry-pick.

What main brought: the staff pages for looking after customers and the staff workspace app `apps/workspace` (TUI19), the AI chat on screen (TUI16), the code reader (TIP10), the reading of hidden text in PDFs (S01B, S01C), a role check that no longer stops at the first database that is away (order 1187), a new `autobuild/ab.mjs` (order 1216), and repairs of tests. No migration, no change of a frozen contract, `.github`, `vitest.config.ts`, `packages/jobs`, `packages/server-admin/src`, `tools/deploy`, `tools/regions` or `tools/standby`.

## Conflicts

- **packages/db/src/role-safety.ts.** Main and this track rebuilt the same check. Kept of main: all databases side by side (`lookAll`), an unsafe role told although another database is away or hangs, two seconds left for the rest, a dropped connection closed. Kept of this track: one check for client and staff (`checkAll`), the databases only the registry knows in every process, the line `db.role_unsafe` with the id, idle dedicated databases not woken. Two things are new, neither from a side:
  - `lookAll` takes a second list that comes later. The platform (and for staff the environment's databases) is opened at once, the registry's list is read beside it. This track had asked the platform first so that nobody waits for the list on top of it; main had read the list first. Now a platform that hangs costs its wait once, and with a list still in memory an unsafe sealed credential is found although the platform is away.
  - `assertSafeDbRoleAt` uses the same way of looking, so there too an unsafe role is told although another URL cannot be reached. Its refusals and texts are unchanged.
- **tools/dev/lib.mjs.** Both sides' ports (Neon stand-in 12113; workspace app 5175 and API 3005) and both sides' words in the comment. No port is used twice.
- **docs/HOWTO.md.** Main's new line `pnpm dev:workspace`, and this track's version of the line `pnpm regions:set`; main had only the old text there.
- **docs/DECISIONS.md, autobuild/FINDINGS.md.** Both sides, main's lines first. **docs/KPI_LOG.md**: both sides, main's rows last. Counted line by line against both parents: nothing lost, nothing twice.
- **autobuild/kpi.json.** Main's.
- **docs/acceptance/suites.json.** Main's entries, and the four this track alone has (`blocks:chat`, `api-keys:safety`, `sso:library-facts`, `webhooks`). This is the first merge after the readings of TS6BS15, so readings of this track gave way: `test:e2e` (stopped by its limit), `test:a11y`, `kpi:k1` to `k7` and nine small suites. The rows of the KPIs stay in docs/KPI_LOG.md, the rest in commit d38361562e. They are older than the merged code, so the check `suites` would refuse them anyway. Main's own entry of `test:pwa` is a failure (stopped at 60 s).

## Repaired

1. `packages/server-admin/src/restore/engine.ts`, joined without a conflict: main's new test `apps/admin/test/tenant-restore-start.test.tsx` ("it refuses a preview and a start with these codes and no others") reads the text between `requestRun` and the phase table and looks for the refusal `OTHER_REGION` there. This track had moved it into `requestedTenant`, which stood before `requestRun`; the test would have been red. The function now stands behind `requestRun`, unchanged. The test is main's, untouched.

## Looked for, nothing to repair

- **Lists of databases and the queue** (item 2 of the closing notes, from 5656e4d24a and from 0a1f28e748). Outside tests: `tools/e2e/rollout-tick.ts` compares the environment's URLs with `erp_e2e` before it opens anything, and runs `runRolloutTick`; `tools/seed/index.mjs` opens the platform database only; `tools/kpi/personal/sweep-child.ts` was judged at 2f26226093. No new list that could pass over a registry database, no tenant database outside `getTenantDb` and `openTenantPool`.
- **The staff workspace app** is one more process with the client's role. It asks `assertSafeDbRole('client')` and `/api/health` as the client does, so F3 holds there too, and serves the client's own routes.
- **Nothing main calls is gone.** The names this track removed (`closeJobsQueues`, `setJobsIdleTimer`, `JOBS_QUEUE_IDLE_MS`, `ReadinessQueue` and three more) are used nowhere in the merged tree.
- **Files both sides changed**, compared line by line: `.env.example`, `package.json`, the two catalogs, docs/ARCHITECTURE.md, HUMAN_TODO.md, RUNBOOK.md, THREAT_MODEL.md, autobuild/FABLE_OWED.md: every line of both. `packages/db/test/regions/role-safety.test.ts` holds both sides' cases; the helper `outcome`, written alike by both, stands once.
- **Migrations**: none from main. The number 0646 stands twice in main itself. **`OPENING_WAITS_FOR`** is this track's; `TS6C` did not come back.
- **Frozen contracts**: `node tools/checks/frozen.mjs` and `--reviewed` exit 0 on the merged tree (54 files). No record line is needed and `pnpm contract:record` need not run.
- **autobuild/**: archive is exactly main's, `ab.mjs` is main's; plan.json, state.json, SPEC.md, PLAN_REVIEW.md, PAUSED.md, steps and this track's reports are this branch's.
- **Acceptance budget**, `totalSeconds` on the merged list: core 12,554 of 12,600 s, all 15,809 of 16,200 s. This track's six limits and main's new floors (`test:e2e` 269, `test:a11y` 67) stand together. Main's readings in docs/acceptance/suites.json passed 266 and 64, below those floors.

## Open, not repaired here

- docs/HUMAN_TODO.md, TUI19-1, says the project `workspace` gets the client project's variables "and the rest it has set". Copied literally that includes `DISPATCH_TENANT_DATABASE_URL`, which on this branch no API project holds once the workers run. The line of `DATABASE_SECRET_KEYS` in `.env.example` does not name that project either; without the key the role check writes `regions.list_failed` and looks at no registry database there. Both are lines for the documents step (TS6BS16a).
- `KEEPER-ROLE-1` stays open. Its point (b), no cap on databases opened at once, weighs more on this branch: every process looks at the registry's databases.
- `tools/test/count-baseline.json` is main's and does not know this branch's tests, as before; only a comparison by hand reads it.

## For the reviewer

An independent review is owed before this ships: it touches the guard of tenant isolation.

1. `packages/db/src/role-safety.ts`, whole. Can the check end as safe while a database was not looked at? By reading only a sealed database that fails (a log line), one of another region, or an idle dedicated one; every early end comes after an unsafe role or an error, and rejects.
2. The same file: for the client, a named database is looked at only after the list is read. When the platform refuses and the list takes over two seconds, the answer is the platform's error and an unsafe role behind it is not told in that call. The process is refused either way.
3. `lookUp` rejects only when the environment lacks a URL; that is told as an error, never as safe.
4. `assertSafeDbRoleAt`: the gate before a database is opened. Same refusals, other order of looking.
5. `packages/server-admin/src/restore/engine.ts`: `requestedTenant` moved, nothing else.
6. Sign-in: main changed the page, not the server: one more sentence in `apps/client/src/views/login.tsx` for the workspace app. `apps/workspace/server` mounts the client's routes at one more hostname; the alias itself (`middleware/workspace.ts`) was in main before.
7. Permissions: `packages/server/src/ai/proposals.ts` (main's, reviewed there) shows less than before. This track did not touch it.

## Tests to run on the joined tree, in this order

First `pnpm install --frozen-lockfile` (the lock file is main's, with new packages), then `pnpm typecheck`, `pnpm lint`, `pnpm check`.

| What | Why |
| --- | --- |
| packages/db/test/regions/role-safety.test.ts, packages/db/test/role-safety, packages/db/test/reporting.test.ts, packages/db/test/write-path/exports.test.ts | the joined role check, both sides' cases |
| with `ERP_SLOW_TESTS=1`: packages/db/test/hosts, packages/db/test/regions, tools/db/create.slow.test.ts, tools/standby/test | `assertSafeDbRoleAt` in the gate and in `pnpm db:create`; the switch uses the same query |
| packages/server/test/health, packages/server/test/request-path, packages/server/test/isolation/regions.test.ts, packages/server-admin/test/boundary | health, readiness and the start of the APIs over that check |
| apps/admin/test, packages/server-admin/test/restore | repair 1, and main's new pages against this track's server |
| apps/workspace/test, tools/dev, tools/test/rollout-tick.test.ts, tools/seed | the new app, the ports, the upgrade in waves over this track's gate |
| packages/server/test/isolation, packages/jobs, packages/server-admin/test/fleet and rollouts | isolation and the queue on the joined tree |
| `pnpm check:markers`, `pnpm test:a11y`, `pnpm test:e2e` | main's new suites and floors |
| the suites `migrate-all`, `hosts`, `registry`, `regions-guard`, `regions-signup`, `kpi:k1` to `kpi:k7` | every reading is older than the merged code |

## Checked here, and not

Checked: `node --check` on the changed `.mjs` files, the formatter and linter on the four changed code files (exit 0), the frozen check, the sums, and `role-safety.ts` run alone with stand-ins for all it imports: 21 cases of databases that are away, hang or are unsafe, for client and staff, all as expected, the slowest refusal after 2.5 s. That script is not part of the repository and is no proof against real connections.

**Not verified:** that the merged tree typechecks, builds or passes any test; the role check against a real database; the generated catalog `ar-XB.json` by its generator; the browser suites. Not read line by line: the pages of TUI19 and TUI16, the code reader, `packages/intake-docs`, `packages/market`, `tools/checks/fixtures`, the lock file.
