STATUS: DONE

Added by the track session after this report was written: the suite `webhooks` (3b) is registered with a limit of 120 s and passes in
66.9 s. Its room and the measurements are in the line `T09E closing: the suite` of `docs/DECISIONS.md`. While looking for room,
`kpi:k1:selftest` was run twice and stopped twice at its 300 s limit (last recorded reading: 53.9 s); its limit was not changed.
Everything else below was done by the merge builder. The independent review, the full `pnpm verify`, the full browser suite and
the KPIs follow it.


Merge commit `107ae10dd` (main `7e4746361` into `cd46f2e70`); this report is in the commit "T09E: closing
repairs" after it.

## 1. Conflicts that were more than "both sides kept"

| File | How it was resolved |
| --- | --- |
| `packages/server/src/workflows/publish-check.ts` | Main (T12D) gave `roleDefOf` the schema, so a role's tag rules are expanded, and a new `roleDiffers(prev, next, roleId, schemas)`. The track had taken the check of a service role out into `serviceRoleIssues`. Result: main's two functions, the track's function, and publishing calls `serviceRoleIssues(holder, schema, roleDefOf(role, schema))` |
| `packages/server/src/adapters/scrub.ts` | URL credentials: main's shared pattern of `@erp/db`. `whsec_` secrets: the track's pattern, which takes the whole base64 value (main's stopped at `+` or `/`) |
| `packages/db/src/queue.ts` | Main's tenant-scoped `supervise`, `claimDue` and `fetch`, with the track's queue: six work queues and `dead`, seven in all |
| `packages/server/src/procedures/inbox.ts` | Main's test of a Meta channel, behind the track's shared `takeHourlySlot` |
| `packages/server/test/procedures/email.test.ts` | One list of all `pause` and `resume` procedures: `importSchedules.pause`, `importSchedules.resume`, `webhooks.resume`. The track's check of the feature of `webhooks.resume` stays |
| `packages/config/src/features.ts` and the contract test | Main's order, `webhooks.core` last |
| `docs/HUMAN_TODO.md` | Both had an item 11.5; the track's is now 11.T09E-1 |
| `docs/design/part-09.md` | Main's rows, and the T09E row names the archive |
| `autobuild/kpi.json`, `docs/acceptance/suites.json` | Main's whole. `autobuild/*.md` and `*.mjs` equal main |

Counts, each read from the code or asserted by a passing test: 14 fair-use keys; 45 tenant tables of kind
`keep` (43 without the change feed), 55 `restore`; 7 queues; billing-stage matrix, limits status and
test-plan exclusions with the entries of both sides. No assertion was deleted.

## 2. Where isolation, permissions, sign-in or secrets were involved

For the independent review:

- `publish-check.ts` (above): who may let a workflow or a webhook act as a role. `procedures/webhooks.ts` did
  not change: it takes the role from `rolesOf`, which expands tag rules by default on main, so the check and
  the store the role sends with (`principalOf`) judge the same role. No new test covers a webhook endpoint
  whose role has tag rules.
- `scrub.ts` (above): secrets in logs.
- `packages/db/src/schema/tenant.ts`, `tenant-tables.ts`, `packages/db/test/client-role.extras.json`: both sides'
  tables; the client role holds select, insert, update and delete on the two webhook tables.
- `packages/server/test/isolation/world.ts` and `isolation-inputs/types.ts`: both sides' ids and forbidden values.
- Read, nothing to change: main's audit log (`audit.list`) shows `webhook.*` rows to holders of
  `manageMembers`. They hold ids, host, topics and codes, which `webhooks.list` and `webhooks.deliveries` show the
  same people; no address, secret or payload.
- Main's `TenantMovingError` (a database that is read-only for a move) has no special handling in
  `webhooks.deliver`: it is a database error, so the job is retried, and a row whose job ends for good becomes
  `stuck` and can be redelivered. Read in the code, not tested.
- No frozen contract file changed on the track's side. No sign-in code was in conflict.

## 3. The open points

- **a. Operations page: done.** Seven rows and the row `webhooks`.
  `pnpm test:e2e e2e/admin/email.spec.ts e2e/admin/operations.spec.ts`: 5 passed (34.8 s).
  `docs/ARCHITECTURE.md` says seven queues; its queue table, worker entry and cron table name `webhooks`.
- **b. Suite `webhooks`: NOT done. KC rows: done** (`docs/KPI_LOG.md`, step `T09Eclosing`).
  Main's limits add up to 12,585 of 12,600 s (core) and 16,195 of 16,200 s (all). The three suites the task
  allows to lower are 60 s on main already, and they are extras, so they give the core cap nothing. No limit,
  total or `minPassed` was changed. The suite needs at least 116 s (1.5 times the slowest run, 77.3 s).
  A way out for whoever may decide it: `kpi:fleet` 130 to 60 s and `kpi:ai` 120 to 60 s, with `webhooks` at
  120 s, gives 12,575 and 16,185 s. Main's `docs/acceptance/suites.json` has 18.5 and 19.6 s for the two; both
  must be measured first (`autobuild/CHAIN.md`, "Room in the acceptance time budget"). They were not measured
  here, because this task runs no KPI.
- **c. Allow-list test: done**, 7 cases in `packages/server/test/webhooks/events.test.ts`: `personal.changed`,
  `personal.swept`, `config.published`, `webhook.pause` and an unknown topic are not offered, are refused by
  `create` and `update` (422, `events unknown_event`), and give no delivery row and no call, even when an
  endpoint's row names them and when the fan-out job is called with them. A defined event is the control.
- **d. Documents: done.** The `docs/HUMAN_TODO.md` line is gone; `docs/BUILD_REPORT.md` says what is closed and that
  the suite is open. Its row "kpi:k1 fail 240.1" was taken out, because `docs/acceptance/suites.json` is main's
  now (pass, 235.4 s); the time-outs stay in the track's own section.

**Beyond the three points.** `0931_webhook_deliveries_due.sql` now says `create index concurrently if not exists`, as
main's files since T09F, so `pnpm db:migrate` mends a stopped build by itself. The file was never on main. Its
checksum changed: a local database that had the old text needs
`delete from meta.schema_migrations where name = '0931_webhook_deliveries_due.sql'` once, as the superuser, then
`pnpm db:migrate`. That was done here for the local databases, except the cached
template `erp_tpl_848c4aff8250ead9`, which takes no connections.

## 4. Checks

| Command | Result |
| --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 each (lint: warnings and infos, no error) |
| `pnpm check:migrations`; `pnpm check:licences` | 171 files ok; 812 packages ok |
| `frozen.mjs --reviewed`; `e2e-gate.mjs --reviewed` | 53 files ok; 0 exceptions, ok |
| `findings.mjs --report --write` | ok, nothing to write |
| `report.mjs --extras` | **exit 1**: "suite test:split result should be pass as in suites.json". A checkout of `origin/main` gives the same line and exit 1; recorded, not repaired |
| `packages/server/test/webhooks` and `procedures/webhooks.test.ts` | 314 of 314, 67.7 s; KC2 found=0; KC3 cases=154 hidden=0; KC4 rows=1 extraCalls=20 crashes=20; extraStatements=0 |
| `packages/server/test/isolation` | 2,859 of 2,859 (before the change of `0931` and the new test) |
| `packages/db/test` | 3,512 of 3,512 (again after the change of `0931`) |
| `packages/config/test`, `api-contract/test`, `permissions/test` | 15,672 of 15,672 |
| Webhook deliveries, `procedures/email`, limits status, billing stage, scrub, publish-check, run with the webhook tests | 553 of 553 |
| Billing, email, background, connectors, inbox (3 files), formulas, connections, workflows, limits, jobs, health, audit; `server-admin` restore, jobs, upgrades | 1,745 passed, 9 skipped (one file) |
| `tools/accept/test`, `tools/checks/test`, `tools/kpi/test/k2.test.ts`, `tools/test`, `packages/db/test/migrate` | 588 of 588 |
| `tools/standby/test`, `tools/rehearse/test`, `tools/kpi/test`, tenant domain, network, audit export | 1,117 of 1,117 |
| `pnpm accept:run --only webhooks --strict` | **not run**: the suite is not registered; its command was run directly (first test row) |

Two runs failed on the way through this session's own doing. One group did not start, because `0931` was edited
while it was queued; it was run again after the local databases were put right. Five cases of the new test
expected status 400 where the product answers 422; the test was corrected.

Not run, as told: the full `pnpm verify`, the full browser suite, the accessibility suite, the KPIs.

## Deploy: (this track against origin/main)

- Migrations: tenant `0930_webhooks.sql` (two new tables), tenant `0931_webhook_deliveries_due.sql` (one index, built
  concurrently, outside a transaction). No platform migration, no online step.
- Variables needed to start: none. `LIVE_WEBHOOK_URL` is new, for a live check only. Creating an endpoint needs
  `TENANT_SECRETS_KEYS`, which exists already.
- Start-up checks: none added.
- Queue: `webhooks`, new. A worker or the first cron pass creates it by itself (`ensureQueues`). `apps/worker`
  takes it.
- Cron: no new route. Without a live worker the every-minute call makes a second pass, over `webhooks` only,
  when at least 12 of its 20 seconds are left.
- Jobs: `webhooks.fanout`, `webhooks.deliver`, `webhooks.cleanup` (daily), and `on.webhook.pause`.
- The feature `webhooks.core` is off for everybody.

## Still open

1. The suite `webhooks` (3b): closed afterwards, see the top.
2. The independent review of this merge, then the full `pnpm verify`, the browser and accessibility suites and
   the KPIs. `kpi:k1` timed out at its 240 s limit on this branch before the merge (290 s without the limit).
3. Live checks: `docs/HUMAN_TODO.md` 9.24 (a real receiver) and 11.T09E-1 (the reference package).
4. The second look owed to Fable for T09ES03, T09ES04 and T09ES07 is in `autobuild/archive/T09E/FABLE_OWED.md`
   only: `autobuild/FABLE_OWED.md` is main's version and has no T09E row.
5. The settings page waits for the mockups (`autobuild/UI_DEFERRED.md`, row T09E).
