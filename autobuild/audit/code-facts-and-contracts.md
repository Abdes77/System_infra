# Roadmap claims and interruption facts: read-only investigation of /home/user/System_infra

Nothing was changed, built, tested or committed. Line numbers are from the working tree on 2026-12-07. Where I inferred rather than read, the text says "inferred".

## The points that matter most

- **All 15 roadmap claims about today's code hold.** Four need a qualifier: A4, A8, A11 and A12.
- **The roadmap is older than the owner's latest answers.** `/home/user/System_infra/docs/plan/ROADMAP.md` was last changed in commit 157997d (10:51 UTC); commit 0375040 (15:45 UTC) changed REQUIREMENTS, OPEN_QUESTIONS, HUMAN_TODO and DECISIONS but not the roadmap. So:
  - It calls D2, D3, D4, D6, B1 to B6, C1, C7 and D9 open; `/home/user/System_infra/docs/OPEN_QUESTIONS.md` says no owner question is open (only vendor checks E1 to E5).
  - It lists items 1.1 to 1.10; `/home/user/System_infra/docs/HUMAN_TODO.md:81-88` has item **1.11**, which moves tenant subdomains to a second domain.
  - S7 says "back within a day"; REQUIREMENTS section 8 now says 4 hours, region loss included.
  - S8 says no contractual uptime figure at launch; REQUIREMENTS now promises 99.9 % in contracts from launch.
- **An ordinary release with an additive migration interrupts nobody.** The K4 rehearsal shows it: 0 failed of 5,109 requests, and the old browser session kept working.
- **Three groups need table surgery the migration checker forbids:** S1 and S5 (copy-and-swap into partitioned tables) and, less certainly, S10. Those are the only places a short write pause is unavoidable.
- **Nothing in the roadmap forces a sign-in again by itself.** The risks sit outside the groups: item 1.11 if done after launch, a cookie prefix change, a rotated `AUTH_SECRET`, and session storage moving in S7.
- **Many groups need frozen contract changes the roadmap does not name.** The largest are F11, F12, F9, F10, S1, S5, S10, F2 and F4; details in B3.

---

## Section A. Roadmap claims against the code

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Limit constants | True | `/home/user/System_infra/packages/config/src/contract.ts:32` `CONFIG_OBJECTS_MAX = 2000`, `:34` `ROLE_LIST_MAX = 20`, `:37` `PAGE_NODES_MAX = 500`, `:39` `NAV_DEPTH_MAX = 4`. `/home/user/System_infra/packages/permissions/src/contract.ts:57` `USER_ROLES_MAX = 20`, enforced at `/home/user/System_infra/packages/permissions/src/server/index.ts:43`. The same file also fixes limits the roadmap does not list: PINS_MAX 1, DRAFT_OPS_MAX 200, PAGE_DEPTH_MAX 12, PAGE_PARAMS_MAX 20, PAGE_VARS_MAX 50. |
| 2 | Staff roles are in a table, but the gate reads code | True | Table: `/home/user/System_infra/packages/db/migrations/platform/0006_staff_tables.sql:9-12`. Written only by the seed: `/home/user/System_infra/tools/seed/platform.mjs:36-41`. Gate: `/home/user/System_infra/packages/server-admin/src/gate.ts:63-64` reads `STAFF_ROLES` (`/home/user/System_infra/packages/api-contract-admin/src/roles.ts:22-32`), wired at `/home/user/System_infra/packages/server-admin/src/app.ts:185`. The table is only as fresh as the last `pnpm seed:platform`. |
| 3 | Same Welcome heading for everyone; display condition knows the user id, not roles | True | `/home/user/System_infra/apps/client/src/views/shell.tsx:162-165`; index route `/home/user/System_infra/apps/client/src/router.tsx:71-75`. Allowed variables: `/home/user/System_infra/packages/records/src/expr/schema.ts:14` (`user.id`, `now`, `today`, `page.*`, `vars.*`). |
| 4 | Adapters `sendEmail`, `enqueueJob`, `storeFile`; a cron works through the outbox each minute | True, with qualifiers | `/home/user/System_infra/packages/server/src/adapters/email.ts:24`, `jobs.ts:6-17`, `files.ts:12,68-98` (same folder). `enqueueJob` inserts an outbox row with topic `job.<name>`; no product code calls it. The outbox has no handlers: `/home/user/System_infra/packages/server/src/cron.ts:23` is `{}`, so rows are only marked processed (`/home/user/System_infra/packages/db/src/outbox.ts:72-76`). Cron runs three jobs (`cron.ts:35`): outbox, daily usage sweep, custom-domain re-check; 20 s budget (`/home/user/System_infra/packages/server/src/routes/cron.ts:12`); every minute (`/home/user/System_infra/apps/client/vercel.json`). Email is sent inside the request (`/home/user/System_infra/packages/server/src/auth/instance.ts:178`, `:329`), not from a queue as the RUNBOOK says. |
| 5 | `getTenantDb`, `tenants.database_id`, tests across three databases | True | `/home/user/System_infra/packages/db/src/tenant-db.ts:140` (`getTenantDb`), `:57-66` (database id through `tenant_runtime`, cached 60 s). `/home/user/System_infra/.env.test.split` names three databases; `test:split` in `/home/user/System_infra/package.json`; pass recorded at `/home/user/System_infra/docs/BUILD_REPORT.md:77`. |
| 6 | `records` table shape; not partitioned; `indexed` has no effect; `storage: table` exists | True | `/home/user/System_infra/packages/db/migrations/tenant/0004_records.sql:3-21`: PK `(tenant_id, id)`, two partial indexes (`records_type_idx`, `records_owner_idx`), `data jsonb`, `version int`. No `partition` anywhere in the migrations. `indexed` is declared only (`/home/user/System_infra/packages/records/src/contract.ts:155`; `/home/user/System_infra/docs/ARCHITECTURE.md:410-412`). Typed storage is read at `/home/user/System_infra/packages/records/src/store/get.ts:48,75` and `write.ts:98,119`; the only typed table is `rt_sample` (`0004_records.sql:23-51`). |
| 7 | 30-second polling | True | `/home/user/System_infra/packages/runtime/src/data/cache.ts:8` `POLL_MS = 30_000`, `:15`, `:17` (not in a hidden tab). `/home/user/System_infra/apps/client/src/views/shell.tsx:22` `ME_POLL_MS = 30_000`. Server-side tenant state is cached 30 s (`/home/user/System_infra/packages/server/src/middleware/tenant-state.ts:7`). |
| 8 | Sessions in the platform database, per hostname, 30 days; staff 12 hours | True; "per hostname" is by cookie only | Schema `auth`: `/home/user/System_infra/packages/server/src/auth/instance.ts:201`; 30 days, extended daily: `:27`, `:226-234`; host-only cookie, prefix `erp`: `:236-239`. The session row carries a tenant, not a hostname (`/home/user/System_infra/packages/db/migrations/platform/0004_auth_tables.sql:19-32`); a mismatch gives 401 (`/home/user/System_infra/packages/server/src/middleware/session.ts:65`). Staff: 12 h, never extended (`/home/user/System_infra/packages/server-admin/src/auth/instance.ts:32`, `:171`). A session ends by sign-out, expiry, or tenant deletion (`/home/user/System_infra/packages/server-admin/src/auth/tenant-data.ts:75`); support sessions last 1 h (`instance.ts:30`). There is no "end all sessions" route; revoke routes are blocked. |
| 9 | `erp_admin` reaches tenant tables; export, deletion and upgrades use that reach | True | Grants: `/home/user/System_infra/packages/db/migrations/tenant/0001_schemas_and_protect.sql:9-15`, `0002_base_tables.sql:19`, `0003_purge_tenant.sql:39`. Use: `/home/user/System_infra/packages/server-admin/src/procedures/export.ts:145`, `delete.ts:32`, `upgrades.ts:97,163,198`, `/home/user/System_infra/packages/server-admin/src/config/upgrade.ts:72`. Role set at `/home/user/System_infra/apps/admin/server/index.ts:16`. |
| 10 | Each config version is a full copy; merging is per whole object | True | `/home/user/System_infra/packages/db/migrations/tenant/0005_config.sql:3-20` (`doc jsonb` per version, insert-only for app roles); `/home/user/System_infra/packages/config/src/server/tenant-store.ts:264`. Whole-object overlay: `/home/user/System_infra/docs/contracts/configuration.md` §3.2 and §6.2. |
| 11 | Emailed six-digit code is the only tenant sign-in | True | `emailAndPassword` off (`/home/user/System_infra/packages/server/src/auth/instance.ts:212`); plugins `emailOTP` (`:294-307`), `organization` (`:308-443`), Stripe (`:444`). Six routes allowed (`/home/user/System_infra/packages/server/src/auth/allow-list.ts:15-27`). Staff instance adds `twoFactor` and `admin`. The patch `/home/user/System_infra/patches/better-auth@1.7.29.patch` only removes a `vitest` peer dependency; it changes no behaviour. |
| 12 | Logos in the database; PDF made in the browser | True | Bytes in `tenant.files` (`/home/user/System_infra/packages/server/src/adapters/files.ts:68-98`, at most 512 kB), served by `/home/user/System_infra/packages/server/src/routes/files.ts:14-31`. PDF: `/home/user/System_infra/packages/runtime/src/print/pdf.tsx:72-83`. Only the seed calls `storeFile` (`/home/user/System_infra/tools/seed/index.mjs:257`); there is no upload path in the product. |
| 13 | Full lock 14 days after non-payment | True | Rule: `/home/user/System_infra/packages/db/migrations/platform/0003_platform_api.sql:83-87`; default 14 at `0002_platform_tables.sql:70`. Enforced at `/home/user/System_infra/packages/server/src/middleware/rpc.ts:89`; exempt procedures at `/home/user/System_infra/packages/api-contract/src/contract/me.ts:34` and `contract/billing.ts:6`; client redirect at `/home/user/System_infra/apps/client/src/router.tsx:60-62`. Non-RPC routes (files, hand-off, sign-in) are not locked. |
| 14 | Every address under one `APP_DOMAIN` | True | `/home/user/System_infra/packages/server/src/domain.ts:6-9`; `/home/user/System_infra/packages/db/src/resolve-tenant.ts:18-36`; `/home/user/System_infra/packages/server/src/provision.ts:130`. The host is also stored in `auth.organization` metadata. |
| 15 | Version check refuses the second save; ids are UUID v7 made in the browser | True | `/home/user/System_infra/packages/records/src/store/write.ts:316`, `:321`; `/home/user/System_infra/packages/db/src/id.ts:9-34`; `/home/user/System_infra/packages/runtime/src/data/RuntimeDataProvider.tsx:280`. |

One roadmap statement is only partly true: "Changes made before history exists are never recorded" (line 524). Every record write already stores old and new values per field in `audit_log.detail.changes` (records.md §6.12), so F1 history could be backfilled from the audit log.

---

## Section B. Interruption facts

### B1. How migrations run and what the checker allows

1. **`pnpm db:migrate`** (`/home/user/System_infra/packages/db/src/migrate.ts`):
   - Runs the platform database first, then every tenant database URL.
   - Holds a session advisory lock `erp:migrate:<schema>` (`:99-110`), so two runners cannot overlap. It does not block application traffic.
   - Each file is one transaction. A file marked `-- erp:no-transaction` holds one statement outside a transaction (for `CREATE INDEX CONCURRENTLY`).
   - `lock_timeout` is 5 s with 5 retries and a growing pause, so a migration fails rather than queueing behind a long transaction and stalling everyone.
   - A changed, already-applied file is refused by checksum. Pooler URLs are refused.
   - CI runs it on push to main (`/home/user/System_infra/.github/workflows/ci.yml`, job `migrate`). Nothing orders it against the Vercel deploy (inferred); `/home/user/System_infra/docs/RUNBOOK.md:74-86` says to migrate before releasing the build that needs it.
2. **`pnpm db:online`** (`/home/user/System_infra/packages/db/src/online.ts`):
   - Advisory lock `erp:online:<schema>`; state in `meta.online_steps`; resumable per-tenant cursor.
   - Walks active tenants only, so closed tenants are skipped.
   - Manual; CI does not run it.
3. **The checker** (`/home/user/System_infra/tools/checks/migrations.mjs:15-24`) gates exactly seven squawk rules: column type change, new NOT NULL column without default, non-concurrent index on an existing table, drop column, drop table, rename column, rename table. "Every other squawk rule is advice, not a gate." It scans only `packages/db/migrations/{platform,tenant}/*.sql` (`:28-34`); online steps are not scanned.
4. **Can the rules express these?**
   - **(a) `records` to a partitioned table by copy-and-swap: no.** The swap needs a table rename or drop, both gated. It can only run as an online step (unchecked), with a checker exception, or with the owner's consent under roadmap rule 3. Two more obstacles:
     - RLS is forced and binds the owner, and no role has BYPASSRLS, so the copy must loop tenant by tenant.
     - `/home/user/System_infra/packages/db/test/contract/sql-isolation.test.ts:11-19,58-70` inserts rows for random tenants into every relation in schema `tenant`. Hash partitions placed in that schema would fail it (inferred, medium confidence).
   - **(b) Backfilling a new table: yes, as an online step.** Precedent: `/home/user/System_infra/packages/db/online/0002_search_index.ts` with `/home/user/System_infra/tools/search/backfill.ts:85-110`: pages of 200, each page one `commitChange`, existing rows kept, safe to repeat, runs while tenants work. Plain DML in a migration file passes the checker but would see no rows under forced RLS without a tenant set (inferred).
   - **(c) Dropping or renaming a column: no.** Both are gated.
5. **What "additive only" rules out:** removing or renaming tables and columns, type changes, and editing an applied file. Not gated: DML, dropping indexes, constraints, functions or grants, `SET NOT NULL`, partition attach or detach.
6. **Groups that need what the checker forbids:**
   - S1: the swap of `records` and the index table.
   - S5: the swap of `audit_log`, `outbox` and usage tables, and dropping old partitions.
   - F2: only if `files.bytes` is dropped rather than left empty.
   - S10: creates tables outside migrations, which the checker does not see but records.md §1.5 forbids.
   - Every other group can be additive.

### B2. How a deploy treats people in the app

1. **Build check:** the client sends `x-build-id`; a build below `MIN_CLIENT_BUILD` gets 409 `REFRESH_REQUIRED` (`/home/user/System_infra/packages/server/src/middleware/build-check.ts:11-22`). The default accepts every build (`/home/user/System_infra/.env.example:35`). The client then shows a banner with a reload button (`/home/user/System_infra/apps/client/src/api.ts:37`, `/home/user/System_infra/apps/client/src/pwa/refresh-prompt.tsx:33`). Unsaved form input is lost on that reload (inferred).
2. **Service worker** (`/home/user/System_infra/apps/client/src/pwa/sw.ts`, `register.ts`):
   - Caches every file of its build, lazy chunks included, under a name with the build id.
   - Never touches `/api/*`; navigations go to the network first.
   - A new worker waits and takes over only on the next page load while online; the page then reloads once (`register.ts:7-13`).
   - Old caches are removed on activation (`sw.ts:57-62`). Nobody has to clear a cache by hand.
3. **Old clients keep working for 30 days:** `/home/user/System_infra/tools/checks/contract.mjs` checks the API against the stored exports.
4. **What `pnpm rehearse:upgrade` (K4) proves** (`/home/user/System_infra/tools/rehearse/upgrade.mjs`):
   - Builds A and B behind a switch, 60 requests a second with 30 % writes.
   - An `ADD COLUMN` on `tenant.records` under load (`/home/user/System_infra/tools/rehearse/migrations/9999_rehearsal.sql`).
   - Result in `/home/user/System_infra/docs/KPI_LOG.md`: 0 failed of 5,109, and the old browser session edited a record and opened a block it had not yet loaded.
   - During the switch p50 was 1,828 ms and p95 3,299 ms (`/home/user/System_infra/docs/BUILD_REPORT.md:47`): slower, not broken.
5. **What it does not prove:** it runs local Node processes, not Vercel. `MIN_CLIENT_BUILD` is empty. The migration is the mildest kind. No online step and no removed API procedure is exercised.
6. **Answer:** an ordinary deploy with an additive migration interrupts nobody and signs nobody out. Users get the new build at their next page load. A forced reload happens only if someone raises `MIN_CLIENT_BUILD`.

### B3. Frozen contracts

1. **`/home/user/System_infra/tools/contract-pending.json` is `[]`.** It lists tests still pending, not the frozen set. The frozen set is the `test/contract` folders and the four contract documents. After the build no check guards them; only the build robot's `protect` list did (`/home/user/System_infra/autobuild/plan.json`, about lines 1868-1880). That list also protects `/home/user/System_infra/packages/server/src/auth/allow-list.ts` and `/home/user/System_infra/packages/config/fixtures/v1`.
2. **Tests under `test/contract`** (files / test files / approximate cases), all under `/home/user/System_infra/packages/<name>/test/contract`:

| Package | Count | Subjects |
|---|---|---|
| db | 9 / 7 / 61 | client-role (§1), platform-api (§3), resolve-tenant (§4.2), rls-catalog (§2.1-2.3), sql-isolation (§2.4), tenant-context (§4.1), write-path (§5) |
| records | 10 / 7 / 63 | expr-browser and expr-sql with `expr-cases.json` (§4, §5), field-types (§2), storage-layout (§1, §3, §7), store-read (§6.1-6.6, §6.10), store-totals (§6.7), store-write (§6.8-6.12) |
| permissions | 9 / 6 / 37 | enforce-read (§3, §5.1), enforce-write (§4), matrix with `matrix-oracle.ts` (§8, the 737 cases), policy (§2), role-cache (§7), system-importers (§6) |
| config | 8 / 5 / 30 | fixtures (§11.5), format (§1, §2, §4, §11), lifecycle (§6, §7, §8.1), resolve (§3, §5), upgrade (§10.1-10.6) |
| server | 5 / 4 / 11 | auth-hooks (§7.3), auth-routes (§7.1, §7.2, §1.3), session-handoff and session-tenant (§6) |
| server-admin | 2 / 2 / 12 | apply-upgrade (§10.7, §7.7, §7.15), templates (§9) |
| blocks | 5 / 4 / 24 | boundary, define, hooks, migrate |

3. **Clause numbering** (all in `/home/user/System_infra/docs/contracts/`):
   - `tenancy.md`: §1 roles and grants (1.1-1.7), §2 tenant tables (2.1-2.5), §3 platform functions, §4 tenant context (4.1-4.3), §5 write path (5.1-5.4), §6 session rule (6.1-6.3), §7 sign-in containment (7.1-7.3), §8 online steps, §9 test helpers, §10 frozen tests.
   - `records.md`: §1 tables (1.1-1.7), §2 field types (2.1-2.5), §3 schema and policy (3.1-3.5), §4 expressions (4.1-4.8), §5 fieldSql, §6 record store (6.1-6.12), §7 test helpers, §8 frozen files.
   - `permissions.md`: §1 (1.1-1.6), §2 (2.1-2.8), §3 (3.1-3.8), §4 (4.1-4.5), §5 (5.1-5.2), §6 (6.1-6.2), §7 (7.1-7.6), §8 matrix, §9 frozen files.
   - `configuration.md`: §1 (1.1-1.5), §2 (2.1-2.8), §3 (3.1-3.6), §4 (4.1-4.5), §5 (5.1-5.10), §6 (6.1-6.7), §7 (7.1-7.16), §8 (8.1-8.3), §9 (9.1-9.4), §10 (10.1-10.7), §11 (11.1-11.5), §12 frozen files.
   - Each document allows a build step only to append a "Deviations" section.
4. **What the documents name today:** the roadmap names clauses for F9 and F10 only. HUMAN_TODO names them for 1.1 (tenancy §1.3 and `client-role.allow.json`) and 1.2 (§1.4). For 1.5, 1.8, 1.10 and 1.11 it only says they "may change frozen contract files" (`/home/user/System_infra/docs/HUMAN_TODO.md:22`).
5. **Frozen changes needed but not named** (the pins I read):
   - **F11 and F12 (sign-in):**
     - tenancy §7.1 says no route is ever added to the allow-list, and `/home/user/System_infra/packages/server/test/contract/auth-routes.test.ts:10-16,46-49` pins exactly five. Passkeys, password, Google or Microsoft callbacks, second factor, device list and SSO all add routes.
     - tenancy §1.3 pins the sign-in tables' grants exactly and says "no password or social accounts" (`/home/user/System_infra/packages/db/test/contract/client-role.test.ts:93-107`).
     - tenancy §6 pins the session rule, which tenant session policies and a device list change.
   - **F12 (staff reach):**
     - tenancy §1.7, §2.5, §4.1, §5.3 (`erp_admin` on tenant tables).
     - configuration §7.1, §9.3, §10.7 (staff apply upgrades).
     - permissions §6 and `system-importers.allow.json`, which names `export.ts` and `config/upgrade.ts`.
     - both server-admin contract tests.
   - **F9, beyond the named clauses:**
     - configuration §3.2, §3.3, §6.2 (whole-object overlay).
     - §7.1 (version table).
     - §10.2-10.4 (upgrade merge).
     - §5.9 ("nothing inside root is filtered").
     - §2.7 (modal action).
     - §11.2 (`schemaVersion: 2` is pinned as unsupported, `/home/user/System_infra/packages/config/test/contract/format.test.ts:98-151`) and the v1 fixtures.
     - permissions §1.2 and §2.8 (builder grants).
     - records §4.2 with `expr-cases.json` (a `user.roles` variable).
   - **F10, beyond §7.3:** permissions §1.2-1.5, §2.1-2.8, §3, §4 and the §8 matrix with its oracle; records §4.2 for branch variables. The staff-roles part touches no frozen test.
   - **S1:**
     - records §1.1 with `/home/user/System_infra/packages/records/test/contract/storage-layout.test.ts:14-30` (columns and index definitions).
     - §1.4, §5, §7.2 (all 14 sample fields must sit in `data`, so long text in its own column breaks it).
     - the sql-isolation test for partitions (inferred).
     - §6.7 for capped counts (inferred).
   - **S5:** tenancy §2.3 pins `audit_log (tenant_id, id)` and `outbox (tenant_id, id)`; time partitions need the time column in the key. §2.5 for batched deletion.
   - **S10:** records §1.5 (typed tables by migration only), §3.3 (`storage_changed` refusal); configuration §2.2 ("storage and table never change").
   - **F2:** tenancy §2.3 (`files.bytes`). A new attachment type breaks `/home/user/System_infra/packages/records/test/contract/field-types.test.ts:101-102` (exactly fourteen types), records §2.1 and configuration §2.3.
   - **F4:** records §2.1 and §4 (new operators are pinned as `invalid_shape`; `"v": 2` is pinned as unsupported at `/home/user/System_infra/packages/records/test/contract/expr-cases.json:1747-1756`).
   - **F1:** records §6.8-6.12 and permissions §4.3-4.4 (the version conflict), tenancy §5 for repeat-safe saves.
   - **S3 and S9:** permissions §5.2 and the CLAUDE.md data rule say no count taken from a copy reaches a caller unless recomputed from re-checked rows. The 60 s shared totals memory and pre-computed totals conflict with that. S3 also adds a row to the transaction pinned in tenancy §5.1.
   - **S2:** tenancy §5.4 pins `processOutbox`; a new worker role would touch §1.
   - **S6 and S7:** tenancy §4.1 (connection lookup), §6.1 (session row lives in `auth.session`).
   - **F5, F7, F8:** new configuration object kinds; configuration §1.2 pins an unknown kind as refused.
   - **F16 and item 1.8:** tenancy §3 (`tenant_runtime` row with `locked`, `provision_tenant` "for a paid signup") and `/home/user/System_infra/packages/db/test/contract/platform-api.test.ts:203-244`.
   - **Item 1.10:** ending "every session on that name" needs a hostname on the session row, which does not exist; that touches tenancy §1.3 and §6.
   - **Item 1.11:** tenancy §4.2, §9 (`<subdomain>.<APP_DOMAIN>`) and the resolve-tenant test.
   - **Item 1.5:** I found no frozen pin a new feature key must change.
   - **F18:** not a frozen test, but the CLAUDE.md rule "four staff packages only" changes with a third app.
   - **New tenant tables and platform functions** go through non-frozen files (`/home/user/System_infra/packages/db/test/client-role.extras.json`, `/home/user/System_infra/packages/db/test/tenant-rows.ts`), so plain additions need no frozen change.

### B4. Stored data to convert, and whether tenants can keep working

| Group | What must be converted or backfilled | While tenants work? |
|---|---|---|
| S1 | `records` and the index table copied into 32 parts; long text moved out of `data`; index entries filled | Fill and long-text move: yes, online step. The swap needs a short write pause: seconds now, hours later (roadmap line 523). |
| S3 | Nothing; `change_log` starts empty | Yes |
| S5 | `audit_log`, `outbox`, usage copied into dated parts; old months moved to files | Copy yes; the swap pauses all writes briefly, since every save writes both tables (inferred). |
| S6 | A moved tenant's rows copied to another database | Yes, except "a few seconds of read-only" for that tenant (roadmap line 205). |
| S7 | Recovery: none. Second region: sessions and entitlements copied per region | Recovery yes. Region part: yes if sessions are copied, otherwise a sign-in (inferred). |
| S10 | One type's rows copied to a new table | Yes, with a short pause for that type at the switch (inferred). |
| F1 | Existing references copied into the relations table; history optionally from the audit log; existing duplicates checked before "unique" | Yes, online step. History backfill must run as the migrator: the client role cannot read `audit_log` (tenancy §5.3). |
| F2 | Logos moved to object storage (small) | Yes |
| F4 | None at release; recalculation runs when a tenant adds a formula | Yes |
| F9 | Every tenant change converted to property-level; versions re-stored per object | Yes, per tenant as the migrator; versions are immutable, so no race. |
| F10 | None; re-seed `staff.roles` before the gate reads the table | Yes |
| F11 | None; new sign-in tables | Yes |
| F12 | Hash chain over existing audit rows; revoking `erp_admin` grants | Yes. Erasure by key needs history encrypted from the start, else a re-encryption (inferred). |
| F15 | None | Yes |
| F16 | Each tenant's billing state mapped from the past-due clock to the full state | Yes (small, platform database) |
| L1 | A default legal entity for existing tenants and records (inferred) | Yes |
| L2 | None; new typed tables by migration | Yes |

### B5. Anything else that forces a sign-in again, a cache clear or an address change

1. **Item 1.11 after launch.** Cookies and the installed app are per address, so moving tenant subdomains to the second domain means every user signs in again and re-installs the app. It also rewrites `tenant_domains` rows and the host in `auth.organization` metadata. It is in the pre-launch list; the roadmap does not mention it.
2. **A cookie prefix change.** Today the prefix is `erp` (`/home/user/System_infra/packages/server/src/auth/instance.ts:236`); decision 015 planned `__Host-`. Changing it signs everyone out (inferred).
3. **Rotating `AUTH_SECRET`** signs everyone out (`instance.ts:70`, inferred). Rotating `ADMIN_AUTH_SECRET` also makes staff authenticator secrets unreadable.
4. **Item 1.1 or a Better Auth upgrade.** The session token is stored plain today; if the fix hashes it, or an upgrade changes the cookie format, existing sessions end (inferred).
5. **A restore to a point in time, or region-loss recovery (S7).** Sessions newer than the restore point vanish (inferred).
6. **Switching a tenant to a custom domain.** New address, so sign in and install again. This is existing behaviour.
7. **Tenant-chosen policies in F11 and F12** (shorter sessions, required methods, SSO, network allow-lists) end sessions by the tenant's own choice.
8. **PostgreSQL major version.** `/home/user/System_infra/docs/HUMAN_TODO.md:99-102` says it cannot be changed without a new project, so an upgrade is an S6-style move or a downtime window.
9. **Not a problem:** each release is a new build id, so the installed app re-downloads its files in the background. That costs bandwidth, not an interruption.

---

## Final table: one row per roadmap group

"Effect" is the effect on a signed-in user when the group is released. Where it reads "none", the new screens arrive at the user's next page load.

| Group | Existing stored data | Frozen contracts changed | Effect | Why | Confidence |
|---|---|---|---|---|---|
| S1 | Restructure | records §1.1, §1.4, §5, §6.7, §7.2; storage-layout and sql-isolation tests | Read-only window (seconds now) | Copy-and-swap needs a rename the checker forbids | Medium |
| S2 | Additive | tenancy §5.4, possibly §1 | None | New queue tables; old outbox rows are already marked processed | High |
| S3 | Additive | tenancy §5.1; permissions §5.2 | None | Old clients keep polling within the 30-day window | Medium |
| S4 | Additive | None found | None | Limits only; heavy users see refusals | Medium |
| S5 | Restructure | tenancy §2.3, §2.5 | Read-only window (brief) | Every save writes `audit_log` and `outbox`, so their swap pauses writes | Medium (inferred) |
| S6 | Restructure for a moved tenant, else additive | tenancy §4.1, §9 | Read-only window, seconds, moved tenant only | Roadmap line 205; sessions stay in the platform database | High |
| S7 | Additive (recovery); convert (region) | tenancy §6.1, §3 | None; sign in again only if session rows move | Sessions today live in the EU platform database | Low (inferred) |
| S8 | Additive | configuration §10.7; apply-upgrade test | None | Upgrades become jobs | Medium |
| S9 | Convert-backfill | permissions §5.2; records §6.7 | None | Totals built from existing records in the background | Medium |
| S10 | Convert-backfill, one type | records §1.5, §3.3; configuration §2.2 | Read-only window for one type (seconds) | Online copy, then a storage switch | Medium (inferred) |
| F1 | Convert-backfill | records §6.8-6.12; permissions §4.3-4.4; tenancy §5 | None | Relations backfilled by an online step | Medium |
| F2 | Convert-backfill (logos) | tenancy §2.3; records §2.1; configuration §2.3; field-types test | None | Small copy; new field type is the contract cost | Medium |
| F3 | Additive | None found | None | New tables; push needs the new worker at next load | Medium |
| F4 | Additive | records §2.1, §4, §5; `expr-cases.json`; configuration §2.3 | None | Recalculation runs per tenant action | Medium |
| F5 | Additive | configuration §1.2, §11.2; permissions §6 | None | Workflows are a new configuration kind | Medium |
| F6 | Additive | tenancy §6 (requests without a session) | None | New keys and tables | Medium |
| F7 | Additive | configuration §1.2, §11.2 | None | New kinds and a rendering service | Medium |
| F8 | Additive | configuration §1.2; blocks contract | None | New kinds and connectors | Low |
| F9 | Convert-backfill | Named: configuration §1.1, §2.4-2.6, §2.8, §4.1, §4.2, §6.7. Unnamed: §2.7, §3.2, §3.3, §5.9, §6.2, §7.1, §10.2-10.4, §11.2; permissions §1.2, §2.8; records §4.2 | Refresh | The resolved configuration the client reads changes shape | Medium |
| F10 | Additive | Named: permissions §7.3. Unnamed: §1.2-1.5, §2, §3, §4, §8 matrix | None | Staff roles already in a table; role cache is 30 s | Medium |
| F11 | Additive | tenancy §7.1, §1.3, §6; auth-routes and client-role tests; `allow-list.ts` | None, if cookie and secret stay | New routes and sign-in tables only | Medium (inferred) |
| F12 | Convert-backfill | tenancy §1.7, §2.5, §4.1, §5.3, §7.1; configuration §7.1, §9.3, §10.7; permissions §6; both server-admin tests | None for tenant users | Staff paths change; tenant policies may end sessions | Medium |
| F13 | Additive | None found | None | Writes use the normal save path | Medium |
| F14 | Additive | None found | None | Labels are already language maps | High |
| F15 | Additive | None found | None | Behind the existing `sendEmail` adapter | High |
| F16 | Convert-backfill (small) | tenancy §3; platform-api test | None | Billing state mapped per tenant | Medium |
| F17 | None on the server | permissions §5.2 and the CLAUDE.md copy rule | Refresh | New worker and device copy | Medium |
| F18 | Additive | None frozen; CLAUDE.md staff-package rule | None (staff only) | Staff-side configuration and a third app | Low |
| L1 | Convert-backfill | records §2 (money), §6.7 | None | Default entity and currency conversion in totals | Low (inferred) |
| L2 | Additive | records §6.8-6.11, §1.2 | None | New typed tables by migration, which the rules allow | Medium |
| M1 | Additive | None found | None | Template content and new blocks | Medium |
| M2 | Additive | None beyond L2 | None | Arrives through a template upgrade | Low |
| M3 | Additive | None beyond L2 | None | Same | Low |
| M4 | Additive | None beyond L2 | None | Same | Low |
| M5 | Additive | None beyond L2 | None | Same | Low |
| V1 | None on the server | records §6.9, §6.11; permissions §5.2; blocks hooks | Refresh | The worker must start handling `/api`, which it never touches today | Low |
| V2 | Additive | tenancy §4.2, §6, §7; permissions §1-3, §8 | None | New kind of user and a new address | Low |

## What was inferred, not read

- That partitions placed in schema `tenant` fail the sql-isolation test.
- That the swaps in S1, S5 and S10 need a write pause, and how long.
- That CI's migrate job and the Vercel deploy are not ordered.
- That a forced reload loses unsaved form input.
- That a cookie prefix change, secret rotation, token hashing or a library upgrade ends sessions.
- The production cookie name.
- That L1 needs a default entity on existing data.
- That F12 erasure needs re-encryption of earlier history.
- The M1 to M5 rows, which rest on the roadmap's one-line descriptions.
- That squawk does not flag partition attach or detach; I did not run it.