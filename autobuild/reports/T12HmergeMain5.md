STATUS: DONE

T12H: merge of main e7da8fba17 (track TUI08; merge base 287ac68c80), commit `e944db08f0`, and the cherry-pick of `e4e799ebc7`, commit `c858beddca`. No test was run here (see "Not verified").

Verify: open, the full verify on this commit decides

## The conflicts (9 files)

| File | Resolution |
|---|---|
| `autobuild/{plan.json,state.json,SPEC.md,PLAN_REVIEW.md}` | Ours whole, byte for byte. Main's are the leftovers of the run of TUI08. |
| other files of that run (`autobuild/steps/TUI08*`, `reports/TUI08*`, `handoff/TUI08`, `specs/TUI08`) | As main has them. Every name carries `TUI08`, none meets one of ours. |
| `docs/DECISIONS.md` | Both sides whole, each under its own heading; compared line by line with both parents: nothing lost, nothing twice. New section at the end for this merge. |
| `packages/db/test/write-path/exports.test.ts` | Both sides' entries (`staffDatabaseIds`, `storedMap`; `reach.ts`, `repair-5984.ts`). |
| `packages/server-admin/src/fleet/alert-rules.ts` | Both sides' imports. |
| `packages/server-admin/test/fleet/alert-rules.test.ts` | 15 rules, one of them (`signin_rule_unmet`) with a claim per tenant database: `14 + databases` (ours said 13 + databases, main's 15). |
| `packages/server-admin/test/lifecycle/alert-rules.test.ts` | 28 rules, five of them with a claim per database and none in a tick limited to tenants: 23 (ours 22, main's 25). |

`autobuild/kpi.json` is main's. No frozen file changed on main's side, so there is no contract line.
The cherry-pick: main still had the recursive pattern in `packages/ads-wire-google/test/fields.ts`. Bundle 12 holds the same repair, so the two join without a conflict.

## What only the two sides together broke

1. **Repaired: events of staff jobs were not sent again when staff open a closed workspace.** `procedures/reopen.ts:98` (new on main) calls `rebuildPointers({ role: 'admin' })`. On main that role means "the staff jobs' events". Since T12HS03 the role no longer says so and `topics` does, with the default `tenant`: the call wrote the tenant's own events a second time and a waiting `job.staff.*` never. No conflict and no type error showed it. It passes `topics: 'staff'` now. Main's own case holds it: `tenants/reopen.test.ts`, "sends the events again that waited when it was closed: admin".

2. **Open, needs a decision: a deletion that lost its database right before its line blocks the opening, though nothing was removed.** By reading, not run.
   - `enter('objects')` saves the phase before `beginRemoval` looks at the database (`stillReached`, `askPosted`). When it is `off`, T12HS04a gives the attempt back and releases the lease: the row stays `running`, phase `objects`, no mark, no lease.
   - `BEGUN` of `reopen.ts` takes every `running` one in phase `objects` for begun. So `tenants.reopen` answers `deletion_started` and `tenants.get` shows `deletionStarted: true`. `lifecycle.cancel` refuses it too (only an export can be cancelled while it runs).
   - On main alone this ended after five attempts with `failed`, and then the workspace could be opened. Here attempts are given back, so it lasts as long as the database is `off`, and then the deletion goes on and removes the data.
   - Not changed here: it decides about the loss of data, needs a run against a database, and main's case "refuses when a deletion began to remove while the opening waited" sets exactly this row (`running`, `objects`, no lease) and expects the refusal. Proposal: on `TenantReachOffError` before the mark, put the operation back to `queued` as `wait` does. `reopen` then ends it and staff can cancel it. After the mark it stays as it is.

## Looked at and right as it is

- **Alert rules.** Main's one new rule, `signup_plan_unavailable`, reads `platform.plans` only: one claim is right, no `databases`, no `speaksFor`. `alerts.resolve` closes billing alerts only, by a closed list; our three alerts of the reach are not on it and end by themselves.
- **Ticks.** Main adds no part, no job and no walk over tenant databases on the staff side.
- **Opening against the claim of a deletion.** `reopen` ends an operation as `cancelled`; our give-back of an attempt is fenced by lease and `running`, so it never revives one.
- **Migrations.** Main adds `5980` to `5989`, all platform, no number of ours. They grant to `erp_client` and `erp_admin`; the six platform functions of `erp_ops` stay six, and nothing that runs as `erp_ops` calls a new one. No tenant migration is new, so the staff-role rule has nothing to ask.
- **`ops-role`** passes over the joined tree (3085 files); its list needs no new entry.
- **`db:repair-5984`** works on the platform as the migrator only.

## Openings of a tenant database by staff or background code, new in main

| Place | Runs in | Opens | Covered by |
|---|---|---|---|
| `packages/server-admin/src/procedures/reopen.ts:97` (`role: 'client'`) and `:98` (`role: 'admin'`), through `rebuildPointers` | **request** | by name | **none** |

In state B the second call gets no right and the first needs a `CLIENT_*` address at the staff host; a failure is only logged (`tenants.reopen_events_failed`). The opening itself is on the platform and is not affected. `procedures/tenants.ts:267` is not new (T12HS06). `provision.ts` moved lines only (T12HS09a). Everything else is the client's.

## Bundle 12 (pull request 304)

Not merged: at the last fetch main was still e7da8fba17 and the pull request open. A trial join of its head `6ae5b8b7c4` with this commit (`git merge-tree`, nothing written to the tree) gives the three conflicts foreseen: `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `tools/checks/index.json` (keep `automations-registered`, `neutral-words` and `ops-role`). Read beforehand:

- `4402_automation_units.sql` names neither staff role in its present form: the pass gives `erp_ops` what `erp_admin` has. It passes our rule by reading.
- The new fleet part `automations` opens no tenant database: platform reads, and `jobsQueueOf` as `erp_dispatch`. Its hourly page has one claim for all databases. It asks no reach, so that fits; a database whose queue does not answer is passed over until the daily run.
- `automation_switches` and `automation_totals` have their entries in `restore/outside.ts`, their deletion in `deleteTenant` and their columns in the export.
- `tools/db/lib.mjs`, `fleet/tick.ts` and `lifecycle/delete.ts` join without a conflict: read those three after the merge.

## What the open briefs need (not changed)

- **T12HS08b or T12HS09a:** one more kind for the second half of `tenants.reopen`: `rebuildPointers` with `tenantRole: 'reach'`, once per topic, as `restore/engine.ts:696` does. The opening must stay done when the task does not end, as today.
- **T12HS12:** its test needs a row for `tenants.reopen`: a closed tenant with a waiting event. The error is swallowed there, so only the recorder sees the opening. The guard's list needs no new name.
- **T12HS09b:** point 2 above. Deletions that wait in the queue are ended by `tenants.reopen`, which locks the table of operations: the hand-over to the tick must take the tenant's row first, as `closingToDelete` does.
- **T12HS06:** a workspace can be opened again now. Its stale row of the configuration state is refreshed as that of an active one; a case for it would be good.
- **T12HS15:** main's new uses of `withConn('admin', 'tenant', ...)` (`packages/server/test/billing/checkout-once.test.ts:200`, `:212`, `once-support.ts:200`) and `reopen.test.ts` (`getTenantDb(id, 'admin')`).
- **T12HS19:** `docs/RUNBOOK.md`, "tenants.reopen_events_failed", names `pnpm jobs:rebuild --tenant <id>` only; the staff jobs need the same with `--staff`.
- The others: nothing from this merge.

## Commands (final code; this report was written after them)

| Command | Exit | Result |
|---|---|---|
| `pnpm typecheck` | 0 | |
| `pnpm lint` | 0 | warnings only. Its first run, beside the other two, was killed for lack of memory (137); after that it ran alone |
| `pnpm check` | 0 | 264 fixtures of 47 checks |
| `node tools/checks/frozen.mjs` | 0 | 54 files |
| `node tools/checks/frozen.mjs --reviewed` | 0 | asks for nothing |

## A run with databases should try first

`packages/server-admin/test/tenants/reopen.test.ts`, `packages/server-admin/test/fleet/{alert-rules,alerts-resolve}.test.ts`, `packages/server-admin/test/lifecycle/{alert-rules,line,refunds}.test.ts`, `packages/server-admin/test/ops/{left-out,two-hosts}.test.ts`, `packages/server-admin/test/tenant-access/logged.test.ts`, `packages/jobs/test`, `packages/db/test/{write-path,registry,ops-role,migrate}`, `packages/server/test/isolation/{client-functions,platform-api}.test.ts`, `packages/ads-wire-google/test`.

## Not verified

- **No vitest file ran.** Every node project has the global setup `tools/db/global-setup.mjs`, which migrates and cleans the test databases that the other builder uses. I had put `vitest run packages/ads-wire-google/test` into a call before I had read that; the permission system refused the call and it did not run. So the counts 14 + databases and 23, the repair in `reopen.ts` and the cherry-picked test are by reading.
- Point 2 above is by reading.
- `pnpm verify`, the browser suites, the KPIs, state B, and `tools/test/count-baseline.json`.
- The independent review of this merge is open.

Deviations: `reopen.ts` was not in conflict and is changed for point 1. Existing code searched (rule 14): nothing, the work is specific to this platform.
