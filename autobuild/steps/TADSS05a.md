# TADSS05a · Clock check and due tenants

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1117, Q41.1106. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1117 Q41.1106`

## Outcome

A schedule can ask which tenants are due, no wake-up is ever lost, and no caller can pretend another time than the real one outside
a test database. The client role reaches the table only through functions.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/HOWTO.md: "How to add a definer function", "Add a table that names a tenant outside schema tenant"
- packages/db/migrations/platform/3722_schedule_hook_routes.sql (the pattern) and `schedule_route_*` in
  packages/db/src/platform-api.ts, src/contract.ts, packages/server/test/isolation-inputs/platform-api.ts and
  packages/server/test/isolation/client-functions.test.ts
- packages/server-admin/src/procedures/delete.ts lines 90 to 155; packages/server-admin/test/export-delete/export-delete.test.ts
  lines 840 to 875

## Owns

- packages/db/migrations/platform/4115_ads_core.sql
- packages/db/test/ads-due.test.ts; packages/db/src/ads-lists.ts and its line in src/index.ts
- added lines: packages/server/test/isolation/platform-api.test.ts (the pinned list and a case of its own);
  packages/db/src/{contract,platform-api}.ts, src/schema/platform.ts, test/client-role.extras.json;
  packages/server/test/isolation-inputs/platform-api.ts, isolation/client-functions.test.ts;
  packages/server-admin/src/{procedures/delete.ts,restore/outside.ts} and the delete test; docs/THREAT_MODEL.md: one new row `CF-8
  (TADSS05a)`

## Do not change

- packages/db/test/contract/**.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `platform.ads_due (tenant_id, kind)` with `due_at`, `woken boolean`; kinds `watch`, `figures`, `structure`, `end_days`, and
  `accounts`, `deposits`, `decide`, `plan`, `leads` for TADM, TADP, TADA and TADI (nine kinds, asked by the chain session; a
  DECISIONS line; nothing here uses them). The list is the constant `ADS_DUE_KINDS` in `packages/db/src/ads-lists.ts`, exported from
  the package, and a test compares it with the check in the database; index `(kind, due_at)`.
- **Rights, different from the words of Q41.1117**: `erp_client` has no right on any platform table of the track; `erp_admin` keeps
  its default rights from `0001`, which `tenants.delete` and `pnpm ads:switch` need. Test both.
- **Put wakes, begin takes, done moves later.** That is the whole rule, and it stands in the comment of the typed methods for the
  tracks that add kinds.
  - `ads_due_put(tenant_id, kind, due_at)`: the wake-up: the earlier of old and new, and `woken = true`.
  - `ads_due_tenants(kind, limit, database_id, p_now)`: the claim: active tenants of that database (`platform.tenants`) due at
    `p_now`, limit 1 to 1,000 (a schedule asks for 200 unless it says more), `for update skip locked`, **handed out in the order of
    `due_at`, then `tenant_id`**: a stop for all wakes the largest exposure first (TADSS19b). It moves each 10 minutes ahead and
    **leaves `woken` alone**: the queue drops the send when a job of that key still runs, and a claim that cleared the mark would
    lose the wake-up.
  - `ads_due_begin(tenant_id, kind)`: the first act of a run, **before it reads anything**: `woken = false`. Without a row: nothing,
    no error.
  - `ads_due_done(tenant_id, kind, next_due_at)`: the end of a run: writes the time, also a later one, only while `woken` is false;
    a wake-up since the begin stays. So a watch every 180 minutes is really that, and a run that dies is asked for again after 10
    minutes.
- **The time** (Q41.1106, for the proofs): `p_now` comes from `adsNow()`; null means the database's time. A value more than 5
  minutes from `clock_timestamp()` is refused (`ADS_CLOCK`) unless `platform.ads_test_clock` has its one row. That table is made
  here, empty, with every right revoked from `erp_client` **and** `erp_admin`: only its owner `erp_migrator` can insert, no code or
  migration does, and the test helper does it only in a scratch database of its own. A setting (`set …`) would not do: any role can
  set one. The check is one helper function in schema `platform` that no app role may call; TADSS05b uses it too.
- `ads_due_tenants` answers ids across tenants: it goes into `ACROSS_TENANTS` with a hand-written, rolled-back case in
  `isolation/platform-api.test.ts` (writes only `ads_due`, answers only ids). Passing a tenant id as `kind` would prove nothing.
- `tenants.delete` removes the rows of `ads_due`; `RESTORE_OUTSIDE` `keep` with its reason; `ads_test_clock` names no tenant.
- `ads-due.test.ts` runs in a scratch database (contract section 4): others would take its rows. The file
  `packages/db/test/dated/scratch.ts` shows how.
- **`ads_due_tenants` has a time limit** (review of TADSS06: a `due` that hangs holds up the schedules of the whole process). The
  typed method runs it in one transaction that first sets `statement_timeout` to 3 s with `set_config(…, true)`, so that the wait
  for a lock ends too, and gives up after 5 s in all, a connection that never comes included. **It then throws; that means: nobody
  is named this minute, and the next minute asks again.** `runSchedules` logs it and goes on with the other schedules. A timed-out
  claim is rolled back, so no `due_at` has moved; when only the answer came too late, those tenants come again after their 10
  minutes.
- From TADSS03a to 04: name every constraint and compare the **name** in the test, with one case that reads the checks from the
  catalog and fails for one without a case; new counters are `integer`.

## Done when

- `ads_due_tenants`: limits 1 and 1,000 pass, 0 and 1,001 are refused; 30 tenants with mixed times, some equal, come in the order of
  `due_at`, then of id, over three calls; behind a table lock that another connection holds the call throws within 5 s, no row has
  moved, the connection is usable, and the call after the lock is gone names the tenants
- both `db:migrate` commands run twice without a change
- `ads-due.test.ts`: fifty callers take each tenant once; two databases; a next time of 180 minutes stays; a wake-up before the
  claim, between claim and begin, during a run and after it
- **the lost send**: begin, put, claim with its send dropped, done with 180 minutes: the tenant is due again within 10 minutes, and
  the next begin and done move it 180 minutes
- the clock: a time 40 days ahead passes with the row of `ads_test_clock` and is refused without it, 4 minutes pass and 6 do not;
  neither app role can insert that row; the client role is refused on the table, the admin role is not
- `pnpm test packages/db packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/export-delete
  packages/server-admin/test/restore/outside.test.ts` passes
- `pnpm test packages/server/test/isolation/platform-api.test.ts` passes
- `node autobuild/steps/tads-checks.mjs tests packages/db/test/ads-due.test.ts packages/server/test/isolation/platform-api.test.ts
  packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/restore/outside.test.ts` passes, and so do the
  other commands of the plan for this step: `pnpm db:migrate`, `pnpm test packages/db packages/server-admin/test/export-delete`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS05a` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS05a` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Routes (TADSS05c); platform switches, exposure, breaker (TADSS05b); the alarm codes (TADSS05d).

## Review

By an agent that did not see the work, on Opus at high effort. Lose a wake-up: every order of put, claim, begin and done on two
connections. Pass a false time. Definer rules of `docs/HOWTO.md`; what a caller learns about another tenant. A reviewer does not run
the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS05a | second look at `ads_due`, the clock check (`ads_test_clock`) and their definer functions (ids over all tenants) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS05a'` |
```
