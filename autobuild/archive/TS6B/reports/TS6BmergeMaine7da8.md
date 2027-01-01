# TS6B: merge of main e7da8fba17 (TUI05, TUI08)

Merge commit 47439f3550, parents 6d14018c5a and e7da8fba17; the repair and this report are the commit after it. Not pushed, `ab.mjs` did not run. No independent review yet.

## Conflicts

| File | Kept |
| --- | --- |
| `docs/DECISIONS.md` | every line of both |
| `docs/RUNBOOK.md` | both sections: North America and wrong region (ours), plans, trials and presets (main) |
| `packages/db/test/write-path/exports.test.ts` | the entries of both (`queue-figures.ts`, `registry-write.ts`, `repair-5984.ts`) |
| `packages/server-admin/src/fleet/alert-rules.ts` | the rules of both; only the head comment conflicted. It says ours (queues read as `erp_admin` through `@erp/db/queue-figures`) and names main's `plans` |

`autobuild/FINDINGS.md` had no mark. `autobuild/steps/ORCHESTRATOR_NOTES.md`, "Closing", has a new item 8: main's files of TUI08 are put back at the closing.

## Joined by text

Read: main's changes since 79c123d8e2 by the patterns of the task (tenant connections, lists of databases, sweeps, dispatch login, platform functions), and whole the changed staff and billing files these pointed to; not every line of the billing code or the screens.

- **Repaired: `tenants.reopen`** (`packages/server-admin/src/procedures/reopen.ts`). It sends the waiting events as the client role, then as admin, in one `try`. For a workspace of another region the guard refuses the client role (`WRONG_REGION`), so the staff events were never sent either. Each role is on its own now, the log line names the role, the runbook says which variables to use. The guard is unchanged. The fault is main's own too; North America is closed, so nobody met it.
- Nothing else needed a repair: no new raw tenant connection, list of databases, sweep of tenants or use of the dispatch login in product code; no test expects `dispatch_not_configured`. The word is still in `apps/admin/src/routes/operations/failures.tsx` and the catalog, as before the merge.
- `billing/events.ts` opens the tenant through `getTenantDb` and expects `WrongRegionError`; `signupProvisionState` asks the region first. `pnpm db:repair-5984` works on the platform database only, under the lock of `db:migrate`.
- No frozen file changed on main's side, so `contract:record` did not run.

## For a reviewer

1. Isolation: the repair above. After reopening a workspace of another region its client events wait until somebody runs `pnpm jobs:rebuild --tenant <id>` with that region's variables.
2. Money: for a workspace of another region, main's cancellation of a second subscription writes no audit row, only a log line (`billing/events.ts`, `WrongRegionError`). Main's decision, tested in `region-webhook.test.ts`; it matters once North America opens.
3. Permissions: 22 new functions of `platform_api` are executable by `erp_client`; they are in `client-role.extras.json` and the surface test. New staff writes: `alerts.resolve` (`alerts.manage`) and `tenants.reopen` (`tenants.write`, with `billing.override` for a trial's end).

## Checks

`pnpm install --frozen-lockfile`, `pnpm db:migrate` (10 files), `pnpm typecheck` (57 of 57), `pnpm lint`, `pnpm check`: exit 0, on the merged tree before the repair. After it: typecheck of server-admin, biome on the changed files, and `pnpm check` again.

| Tests (none failed, none skipped) | Files | Tests |
| --- | --- | --- |
| packages/db: write-path, registry, regions, security, platform, repair-5984 | 58 | 886 |
| packages/server-admin: fleet, lifecycle/alert-rules, overrides, gate, plans, trials, tenants, settings-presets, json-encoding, jobs, boundary, coverage; packages/api-contract-admin | 51 | 727 |
| packages/server: isolation, billing, signup, regions; tools/kpi revenue, tools/seed | 170 | 6551 |
| after the repair: tenants/reopen, reopen-events (new) | 2 | 32 |

Not run: the full `pnpm verify`, the slow files (`*.slow.test.ts`), split mode, the browser suites.
