# request-limits-records: independent review of the code in main

The number in square brackets is the row's line in `autobuild/FABLE_OWED.md` of main 2efc83bb8. Findings that are
still open carry no steps here (order 685); chain E's chain session has them.


Second, independent look at rows 65, 67, 68, 70, 131, 132, 143, 144, 289, 382, 385 to 389, 391, 694 and 695, read as
one subject on main 2efc83bb8: the request path from the host name to the tenant's database (the host-to-tenant cache
and the front door, the cap on database work per tenant with the database key beside it, the coalesced usage writes,
the URL readers, the lazy access path and the remembered versions of the change feed), the two record layouts and the
move of a tenant between them, scoped reads through the record index, the merged clauses of
docs/contracts/tenancy.md, and whether the isolation tests themselves can be believed. One more line, [billing-doors]:
what a workspace that does not pay, is read-only, shut, closed or cancelled may still do on every door that is not
the app's own API. The reviewer did not see the work being made.

## Verdict

The request path holds. No way was found for one company to reach another's rows, limits, counters, totals or
change feed. The isolation suite can be believed: its own planted leaks turn it red, it runs as the real database
roles, and its comparison of the second tenant fails by itself when a table is left out. Nothing of severity high or
medium. Open: five low findings, four of them tests that do not hold a rule they are named for.

## Verdict per row

- [65] sound
- [67] sound, the whole body of the revert read; finding RLR-3
- [68] sound
- [70] stays owed for the part not judged; sound for the attack cases and for two of the suite's planted leaks; not judged: the leak that needs a
  scratch copy of the test database (the test database was shared), and the env isolation of the measuring tools
  (not read)
- [131] sound, code read
- [132] sound, the change read
- [143] sound; not read: vitest.config.ts and the two tools that prune and rebuild the test databases
- [144] sound, all four helpers read
- [289] sound; finding RLR-2
- [382] sound, stated for isolation
- [385] sound; finding RLR-4
- [386] stays owed for the part not judged; sound for the host cache and the front door beside the workspace address; not judged: the CSV import paths
- [387] sound
- [388] sound
- [389] sound
- [391] sound
- [694] sound; finding RLR-5
- [695] stays owed for the part not read; sound for the cuts to K1; not read: the cuts to K2 and the worker rule
- [billing-doors] sound door by door: the public API, the portal, public links, the payment page of the workspace's
  own customers, incoming hooks, jobs and schedules, outgoing webhooks and mail, the change feed, downloads, a
  session or a hand-off opened before the change, and a state kept by another process (30 seconds at most, as
  designed) follow the rule of the app's own API or the written rule for jobs; finding RLR-1. That a cancelled
  subscription leaves the workspace open is known (docs/OPEN_QUESTIONS.md C6-1, answered by the owner, being built)
  and is no finding here.

Of the merged docs/contracts/tenancy.md, the clauses on the cap and the storage state (§4.1), the billing state
(§3), the public API (§6.8) and the test helpers (§9) were compared with the code and agree. The rewritten record
lines of §2.5 were not compared: they belong to the restore.

## Open findings

| id | area | severity | how shown |
| --- | --- | --- | --- |
| RLR-1 | billing state | low | reproduced |
| RLR-2 | tests of the change feed's memory answer | low | planted faults stayed green |
| RLR-3 | tests of the revert between record layouts | low | planted faults stayed green |
| RLR-4 | test of the database URL readers | low | planted fault stayed green |
| RLR-5 | the isolation suite's reading of answers | low | planted fault stayed green |

Limits that were known before and stay as written (a cancelled subscription, a stranger who uses up a workspace's
request budget, a key that still reads in a read-only workspace, a state kept for 30 seconds per process) were met
again and are no new findings.

## What was read

- packages/server/src: app.ts (the order of the stages), domain.ts (the host cache), middleware host, cache, runtime,
  tenant-state, allowance, stage, gate, rpc, usage, busy; limits/front-door.ts and tenant-work.ts; usage.ts;
  api-keys/stage.ts; feed since, heads, filter and procedures/changes.ts; portal state and the assembly of app.ts;
  routes index, hooks, files, files-local, scim (gate), and the state checks of the inbox, schedule, mail and
  payment routes and of the workflow hooks and runs
- packages/jobs/src: account.ts, the decision of run.ts
- packages/db/src: tenant-work.ts, env.ts, storage.ts, tenant-db.ts (pools, database key, storage scope, the
  transaction under the cap, its prologue), records-split.ts (its SQL and the revert), testing.ts (connections, locks,
  tenants); migrations platform 0641 (`billing_state`) and the route function of the inbox
- packages/server-admin/src: procedures/record-storage.ts, tenant-access.ts; packages/api-contract-admin (the group)
- packages/records/src/store: index-plan.ts (the scope from a read rule, the statements), list.ts (the page and the
  attempts), totals.ts and totals-memory.ts (the key)
- packages/server/test/isolation: whole.ts, whole.test.ts, not-compared.test.ts, world.ts (fingerprint, answers),
  procedure-cases.ts, the three procedure files, faults.ts, fresh.ts, cases.ts, registry.ts, the change to
  client-functions.test.ts; the helper of held connections and the tests of the parts named above;
  tools/db/global-setup.mjs and lib.mjs; the head of tools/kpi/k1-selftest.mjs
- docs/contracts/tenancy.md §2, §3 (billing), §4 to §6, §9, §10; docs/REQUIREMENTS.md on non-payment;
  docs/design/part-01.md 2.5, part-33 on the placement of a type
- the catalog of the local test database, read only: the roles, the policies and the rights of the client role

## What was run

- Unchanged: 84 test files, 4697 tests passed, 1 skipped, all green: 21 files of packages/server/test/isolation,
  8 of feed, 7 of billing-stage, the front door (4), the portal (5), the public API (2), the limits (2), jobs,
  workflows, sharing, payments, webhooks, OAuth, the network list, sign-in and the request path (14 more); 9 of packages/db/test; 5 of
  packages/records/test; 2 of packages/jobs/test; 4 of the staff packages; tools/kpi/test/k1.test.ts.
- One test of the reviewer's own, written for this review and removed again.
- The shared test database was not changed: no function, table, role, policy or grant; only rows, by the tests.

## Planted faults

72 faults, one at a time, each restored: 70 planted in TypeScript, and the suite's own two (a membership check
skipped, a hand-off redeemed on the wrong host). 65 turned a test red, 7 stayed green (RLR-2: 3, RLR-3: 2, RLR-4: 1,
RLR-5: 1).
By place: host cache 4, front door 1, usage writes 1, cap on database work 4, URL readers 2, change feed 8, lazy
access 3, request path state checks 3, public API 3, portal 4, jobs and schedules 3, other doors of a workspace that
does not pay 6, billing allowance and stage 6, write lock 1, revert 6, staff storage procedure 4, scoped read 6, the
isolation suite itself 5, its own leaks 2.

## Not looked at

- The self-test's leak that drops a policy: it needs a scratch copy of the test database, which was shared.
- The CSV import paths, the import job acting for a user.
- The online step that copies a tenant to the split layout beyond its SQL: its stages, its catch-up and its flip
  were judged through their tests only (two files, run).
- The restore functions and the record lines of tenancy.md §2.5.
- The moves of one record type to a table of its own.
- vitest.config.ts, the tools that prune and rebuild the test databases, the cuts to K2, the env isolation of the
  measuring and rehearsal tools.
- Calendly's hook and the mail events beyond their state check; the scripts run from a command line against a
  tenant.
- No fault was planted in SQL or in a policy, because the test database is shared.
