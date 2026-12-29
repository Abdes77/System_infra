STATUS: DONE

# TS7A: merge of main

Main merged: `4a3dfb7efe96a48ff64eeee22e377e744e3d1ea5` (`origin/main`, 22 December 2026; 55 merges and 52 migration files since `79663d67`). `autobuild/state.json` did not block the merge.

Verify: exit 0 in 1249 s, 1,545 files and 59,612 tests passed. That is over the 1,000 s limit of the step gates; see "For the chain session".

## The finding that matters most

Main's owner run of the dated parts (`maintainDatedParts`, track T11A) lost rows on a standby. It moves rows from the default part of `audit_log_v2` or `outbox_v2` into a new part while that part is not yet attached. Logical replication sends only what happens to attached parts, so the standby got the deletes and never the rows. After a switch those audit and outbox rows would have been missing. Fixed in `packages/db/src/dated-parts.ts` (`sendMoved`); without the fix two cases of `sync.slow.test.ts` fail. Nothing changes for a database without a publication.

## Conflicts

20 files had text conflicts. In the documents, lists, `errors.ts`, `testing.ts` and `exports.test.ts` both sides stay, main's first.

| File | How it was settled |
| --- | --- |
| `packages/server/src/middleware/rpc.ts`, `errors.ts` | One helper for the `Retry-After` header: main's `retryAfterOfBusy`, now `retryAfterOf`. This track's `withRetryAfter` is gone. It went by the status 503, which main now also uses for `AI_UNAVAILABLE`; the helper reads the code of the body. |
| `packages/server/src/app.ts` | Main's extracted stages (`originStage`, `bodyLimitStage`); in `onError` first `TenantBusyError` (429, not reported), then this track's 503. |
| `packages/server/src/auth/instance.ts` | Main's comment and session rules, this track's noting connection. |
| `apps/client/src/api.ts`, `views/root.tsx` | Both events and both toasts; main's condition for the first paint. |
| `autobuild/kpi.json` | Main's readings and this track's KSB1 to KSB3. KSB4 and KSB5 had no entry on either side; they are test results that TS7AS12 records. |
| `autobuild/FABLE_OWED.md` | Main's list and the four TS7A lines, extended as asked. |
| `docs/HUMAN_TODO.md` | `9.TS7A-2` moved from the end of the file to its neighbour `9.TS7A-1`. |
| `packages/api-contract/openapi/v1.json` | No text conflict. `pnpm api:openapi` wrote the new error into it; `check` asks for that. |

The lockfile and `package.json` merged by themselves; `pnpm install --frozen-lockfile` passes. `docs/acceptance/suites.json` is main's. `pnpm contract:record`: nothing to record.

## Adaptations where main moved

Each has its line at the end of `docs/DECISIONS.md` ("TS7A merge of main").

- **Portal API** (`packages/server/src/portal/app.ts`, `rpc.ts`): a second client API with its own error handling. It answered 500; now 503 with `Retry-After`.
- **Sign-in methods** (`auth/instance.ts`, `auth/signin-hooks.ts`, `auth/unavailable.ts`): see "Isolation, sign-in and permissions".
- **Return from a connection's vendor** (`routes/oauth-callback.ts`): it catches its own errors; now 503 when the database refuses. The second hop keeps its redirect to the settings page.
- **Change feed** (`tools/standby/tables.mjs`): `feed.ticks` and `tenant.change_log` are not copied. Their transaction numbers belong to the primary's server. They are emptied by truncating single parts, which is not replicated (tried), so the copy would only grow. The epoch is copied and raised after a switch.
- **Tables with a default part** (`tools/standby/sync.mjs`):
  - a part made on the primary takes its rows out of the standby's default part first; before, PostgreSQL refused and every hourly sync would have failed;
  - a part only the standby has is kept while the primary still holds its rows in the default part; before, a sync between the two migrations dropped it with its rows.
- **After-commands of a switch** (`tools/standby/after-switch.mjs`, `switch.mjs`): `feed:reset` now exists and writes as `erp_migrator`. With the operator's variables it would have gone to the old primary; the commands now get the new primary's. The rehearsal runs the default list and checks the epochs on both sides.

Checked, no change needed:
- **`packages/db/src/migrate.ts`:** main's new targets and the run of the parts work with `standby:migrate`. The refusal while `STANDBY_URLS` is set stays first.
- **`packages/db/src/tenant-db.ts`:** the cap on a tenant's work refuses before a connection is asked for, so it is never marked and stays 429 (`tenant-busy.test.ts`, member and portal API).
- **Unchanged in main:** `.github/workflows/ci.yml`, `tools/checks/ci-workflow.mjs`, `tools/backup`, `tools/uptime`, `tools/deploy`.
- **`pnpm seed`:** main's changes are in the seeded data only.
- **Tables:** none without a primary key, none unlogged. New partitioned tables: `tenant.audit_log_v2`, `tenant.outbox_v2`, `tenant.change_log`, `feed.ticks`.
- **Application roles:** no new one, so the fence and the role check know them all.
- **Migrations of main that insert rows:** platform `0061`, `0640`, `0644` (notices of the past), `1900`, `2002`; tenant `1120`. The purge of TS7AS04b covers them, and the slow test that applies every migration of the repository to a streaming pair ends equal.
- **Migrations of main that add a volatile default to a table with rows:** one, platform `0641` (`state_since … default now()`). Its last statement updates every row, so the primary's values arrive. No identity column and no `gen_random_uuid()` default.

## Isolation, sign-in and permissions

An independent reviewer must look at these:

1. **`packages/db/src/dated-parts.ts`, `sendMoved`** (main's isolation code, track T11A): inside the savepoint of a new part, forced row security is switched off on that part, its moved rows are deleted and inserted again, and it is switched on again. Only while the table is in a publication.
2. **`tools/standby/sync.mjs`, `besideDefault` and `primaryMayHold`:** on the standby, forced row security of the default part is off inside one transaction; on the primary, `erp_replicator` is asked whether rows of a range exist.
3. **`packages/server/src/auth/unavailable.ts`:**
   - `auth_two_factor_increment` counts as a write. Without this a spent backup code would have been answered "try again in a minute".
   - A Google or Microsoft callback that answers with a redirect while a noted failure stands and nothing was written becomes 503.
4. **`packages/server/src/auth/instance.ts`, `signin-hooks.ts`:** the tenant and the policy of the host, read by the hooks, are noted (`noting`). No rule of a hook changed.
5. **`packages/server/src/portal/app.ts`, `rpc.ts`, `routes/oauth-callback.ts`:** the 503 mapping on routes that open or read sessions.
6. **`tools/standby/tables.mjs`:** two tables of tenant data are no longer copied.
7. **`tools/standby/switch.mjs`:** the after-commands get the migrator's address of the new primary.

No frozen contract file changed in the merge beyond main's own.

New tests: `service-unavailable-signin.test.ts` has a case for each route of `AUTH_ALLOWED` and fails when one is added without it; `portal/service-unavailable.test.ts`; a staff passkey case; three cases in `sync.slow.test.ts`; two in `service-unavailable.test.ts`. With the sign-in changes taken out, four cases fail.

Assertions of earlier TS7A tests that changed: the exact skip list in `tables.test.ts` (two names more) and the list of writes in `service-unavailable.test.ts` (`increment` more).

## To check after the merge of main: TS7AS12

- **Caps:** unchanged, 12,600 s core and 16,200 s in all. `tools/accept/suites.json` now sums to 12,155 s core and 4,045 s extras, so 445 s are free under the core cap and **0 s under the total**.
- **What the two new suites need:** measured here 60 s (`standby`) and 67 s (`rehearse:standby`), so about 90 s and 110 s.
- **Where the room is:** main already lowered `kpi:k4` (340 s, measured 197), `kpi:k6` (220 / 141), and `kpi:k7`, so the brief's list is out of date.

| Core suite | Timeout | Last measured | Free at 1.5 times |
| --- | --- | --- | --- |
| `kpi:k1:selftest` | 300 s | 54 s | about 210 s |
| `rehearse:split` | 600 s | 278 s | about 180 s |
| `kpi:jobs` | 600 s | 304 s | about 140 s |
| `records:slow` | 150 s | 14 s | about 120 s |
| `kpi:rollout` | 180 s | 37 s | about 120 s |
| `kpi:billing` | 420 s | 199 s | about 120 s |

  `kpi:k1:selftest` alone is just enough. `kpi:k3` has no room any more (600 s, measured 587).
- **Suite names:** all names in the brief's `--only` lists exist, besides the two new ones. `minPassed`: `test:e2e` 190, `test:a11y` 29.
- **Base commit** for K3 and the start readings of K5 to K7: `4a3dfb7efe96a48ff64eeee22e377e744e3d1ea5` instead of `79663d67…`, in the brief, the checks and `plan.kpis`.
- **Section names:** "A track is finished when" and "Room in the acceptance time budget" (now with "(merge session, 17 December 2026)") are in `autobuild/CHAIN.md`. `autobuild/COORDINATION.md`: section 3 is the lane into main (join with a `--deploy` line, merge main only at the head), section 7 the gates (own checks plus typecheck, lint and check; full verify at acceptance), section 10 the bar for what is built.
- **Readings before the merge** were taken again here: see "Commands".
- **`docs/KPI_LOG.md`:** same line format, `| date | step | KPI | reading | verdict; note |`. `stepTag` still takes the step from `autobuild/state.json`, else `K3_STEP`. The TS7A rows are the last ones in the file.

## To check after the merge of main: TS7AS13

- **`docs/RUNBOOK.md`:** "Run migrations and online steps", "Come back at another host from the nightly copy" and "Uptime from outside" keep their names. New and related: "Live updates: after a restore or failover" (says to run `pnpm feed:reset -- --all`; the switch does it) and "The portal project (track T20A)".
- **`docs/ARCHITECTURE.md`:** 10 "API contracts", 15 "Migrations and rehearsals", 16 "Commands", 18 "Environment variables": same numbers.
- **`docs/HOWTO.md`:** "Commands" is at line 473 now, not 387.
- **`docs/BUILD_REPORT.md`:** the sections are still named "Final build, track <id>"; the last one is TADF.
- **Checks:** `tools/checks/runbook.mjs` and the env-example check did not change.
- **Home region:** the client, admin and now also the portal `vercel.json` say `fra1`. Job `deploy` of `ci.yml` deploys client and admin from `main`; nothing deploys the portal.
- **Free ids:** `9.TS7A-1` and `9.TS7A-2` are taken, `9.TS7A-3` is free. No `TS7A-F<n>` is used.
- **Base commit and suite timeouts:** as above.
- **Lines to add to the brief:**
  - Runbook, switch to the standby: a portal project made by hand is no target of `tools/standby/targets.json`, so it stays at the old database until the operator changes it.
  - Runbook, "Migrations": `pnpm db:parts` on the primary is safe while a standby copies; the next sync makes the parts there.
  - Architecture 10: the portal API answers `SERVICE_UNAVAILABLE` too.

## Commands

| Command | Exit | Result, time |
| --- | --- | --- |
| `pnpm db:setup`; `pnpm db:migrate --target dev`, `test`, `split` | 0 | 52, 52 and 80 files applied |
| `node tools/verify.mjs --only typecheck` | 0 | 42 s |
| `node tools/verify.mjs --only lint` | 0 | 4 s |
| `node tools/verify.mjs --only check` | 0 | 69 s; the first run failed on the outdated `openapi/v1.json`, see "Conflicts" |
| `ERP_SLOW_TESTS=1 pnpm test tools/standby/test` | 0 | 23 files, 360 tests, 60 s |
| `pnpm rehearse:standby --gate` | 0 | 67 s; KSB1 0 s, KSB2 1.2 s, KSB3 0.2 s; 0 acknowledged writes lost |
| `node tools/checks/frozen.mjs --reviewed` | 0 | needs the full history, see below |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | |
| `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` | 0 | 1,375 deleted |
| `ERP_SLOW_TESTS=1 pnpm test` of `packages/db/test/dated*`, `logs`, `logs-switch.slow` | 0 | 12 files, 76 tests, 16 s |
| `pnpm verify` | 0 | 1,249 s: check 86 s, tests 1,249 s beside it |

The clone was shallow, so `frozen.mjs --reviewed` first failed on a merge record of 9 December, on `origin/main` alone as well. After `git fetch --unshallow origin main` it passes. A new container needs the same.

## Not done

- **The portal project as a switch-over target.** The owner has not made it, and a target without its variables would refuse every switch. DECISIONS says who adds it and when.
- **One limit, by reasoning, not tried:** an expired outbox day dropped on the standby first comes back empty there when the primary's drop is refused for a lock, until the primary's next run. Those rows are more than 14 days old and settled.
- **Browser suites and the KPIs K1 to K7** were not run: they belong to TS7AS12.

## For the chain session

- **Time of `pnpm verify`:** 1,249 s here, with every test green. `autobuild/COORDINATION.md` section 4 gives 1,150 to 1,370 s for main itself and makes it the keeper's work. This track's fast test files take about 10 s of test time in all, 2 s of it from the merge. Nothing was loosened. The gate of TS7AS12 runs `verify` in `accept:run` with a timeout of 1,000 s and will probably miss it.
- **Main's sign-in routes and the tenant's cap** (from reading, not tried): the policy is read under the cap on a tenant's work, inside the library. A refusal there becomes the library's 500, not a 429. It never becomes a 503.
- No test outside the track failed.
