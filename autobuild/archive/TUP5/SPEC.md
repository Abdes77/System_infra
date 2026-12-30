# Spec of track TUP5: the ground of the personal layer

Part 47 (`docs/design/part-47.md`, sections 3, 4, 6 to 9, 11). Whose rows are whose, the member `personal` of `config.resolved`, the switches, the daily sweep. The other tracks of the part each fill one place prepared here. No user notices anything yet.

Step ids are `TUP5S01` and so on; requirement ids `Q47.<n>`. Branch `claude/final-build-tup5`.
Needs: nothing. Migrations `4700` (tenant), `4701` (platform); 4700 to 4709 are this track's. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## What the owner wants (`docs/REQUIREMENTS.md` section 21, the lines that bind this track)

"An ordinary user can change their own app to display information in the order that is most relevant and remove what is not relevant to
them, change their own navigation, they can add fields if they want but only them will see them." A personal change never changes what a
colleague sees, and can only show less or arrange differently what the user's roles already allow; it never widens access.

## Where the track starts

- `config.resolved` (`packages/server/src/procedures/config.ts`) answers `{ version, config }`. `config` is the shared, frozen answer kept per role
  set (`resolvedKey` in `packages/config/src/server/loader.ts`, no user in the key). In a builder's preview it is `drawn`; in the billing stage
  `restricted` a read-only view. None of this changes.
- The session: `context.user.id`, `actor.staffId` and `session.supportStaffId` (set in a support session, where `actor.userId` is the member).
- Tenant settings: `defineModule`, `defineSetting` (`@erp/settings-registry`); pattern `packages/server/src/shell/settings.ts`; written by
  `settings.module.set` (grant `customize`), audited.
- A stop for all: pattern `platform.assistant_switch`, `platform_api.assistant_mode()` and its 5 s cache on branch `claude/final-build-tas8`
  (`4601_assistant_switch.sql`, `packages/server/src/assistant/mode.ts`). Copy the shape of our own code; do not wait for the branch.
- `recipientAccess(db, tenantId, userId, requestId)` (`packages/server/src/notifications/recipient.ts`) gives a member's present access and
  store in a job, or null when they are no member. `members.remove` cleans by hand, leaving by oneself cleans nothing.
- `tenant_fn.protect` makes one policy, by tenant. `getTenantDb` sets `app.tenant_id` at the start of each transaction.
- The database separates tenants, not users: requests, jobs and the reporting copy run as `erp_client` with the one policy by tenant. For users of one tenant the wall is code, so it is built in one place and attacked (Q47.1, Q47.2).
- The audit log a tenant's admin reads: `auditItems` (`packages/server/src/procedures/audit.ts`), used by `audit.list` and by the audit export; it can be filtered by person and action. It reads through `readAuditPage` and `auditListQuery` (`packages/db/src/logs.ts`), which the staff list (`packages/server-admin/src/procedures/audit.ts`) uses too.
- Part 46 writes audit rows of its own for what the assistant does (`ai.action_confirm`, `ai.action_auto`: proposal id, procedure and type; design part 46, 5.3).
- A preview: `previewOptions(headers.get(PREVIEW_HEADER), features, grants) !== null` (`packages/server/src/context.ts`), any kind, also as roles; `readOnlyPreview` (`preview-guard.ts`) covers only some.
- A schedule queues a job only for tenants that hold the job's feature (`wouldRun` in `packages/jobs/src/schedules.ts`).

## Rules that hold for every step

- **Whose rows**: the user is the session's (`personalCaller(ctx, 'read' | 'change', part)` of TUP5, first line of every handler). It returns a `PersonalUser`, a branded id; every
  function that reads or writes a personal table takes only that type, every `where` comes from `ownRows` and every insert's owner from `ownColumns` (the exceptions stand by name in design section 4). No input
  names a user unless this spec says so. A thing of somebody else answers exactly like a thing that does not exist.
- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate,
  apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency.
- **What a change leaves behind** (design D11): action `personal.changed`, object `{ kind: 'personal', id: <user id> }`, detail `{}`, event
  topic `personal.changed` with payload `{ userId }` and `feed: { subject: 'personal', userId }`. No record, type, field, page, label or
  value in the audit row, the event, a log line or an error.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in `TENANT_TABLES`
  (`packages/db/src/tenant-tables.ts`, restore kind `restore`, for `personal_page_shares` `keep`), a Drizzle definition, a row factory (`packages/db/test/tenant-rows.ts`),
  its line in `client-role.extras.json`; once TS6D is in `main` also its entry in `MOVE_POLICIES` (`packages/db/src/copy/policies.ts`): `personal_values` as
  `append` by `updated_at` (it can pass the 50,000 rows a `whole` table may have), the others `whole`. It has the one policy of `protect` and no other. Migrations are additive and use this track's numbers only.
- **Closed is not silent**: a delete selects its keys `for update`, deletes exactly those keys, throws when the number differs, and repeats until nothing is read; so a write in between neither survives nor raises a false alarm.
  The counts do not find a wrong user (0 = 0): the attack rows do.
- `config` of `config.resolved`, `permissionsVersion`, `configVersion` and `accessDigest` never change by a personal change. No code that
  decides access imports personal code.
- No procedure of this part is `publicApi`. Each names its feature key. Every procedure gets its rows in the matrix, in this track's own file
  `packages/server/test/personal/rows/<track id>.ts` (`matrix.test.ts` and `canary.test.ts` load the folder and are not edited), and, when TAS8 is in `main`, its row in `packages/server/src/assistant/rules/personal.ts`.
- Jobs: `defineJob`, `defineSchedule`; a job may be killed at any point and may run twice.
- Built-in text comes from the catalog. A list several tracks add to gets one line, in the order of the key.
- No code is copied from the projects `CLAUDE.md` forbids; no package is added.
- The gates are those of `autobuild/COORDINATION.md` section 7; each builder report carries `Verify: exit 0`.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q47.1 Whose rows.** `packages/db/src/personal.ts`: the branded type `PersonalUser` (tenant and user; a `unique symbol`) with its one constructor `personalUser(tenantId, userId)`, which the check lets only `makers.ts` and tests import; `ownRows(table, who, alias?)`, the one builder of `tenant_id = … and <owner column> = …`,
  the column from a closed map (`owner_id` for `personal_page_shares`, `user_id` for the other five); `ownColumns(table, who)`, the same for inserts. Every function on a personal table takes a `PersonalUser`, `markPersonal` and `createPersonalValues` too. `@erp/records` and `@erp/server` may both import `@erp/db`.
  **The makers** stand in `packages/server/src/personal/makers.ts`: `personalCaller` (a request), `personalReader` (the loader of Q47.5: no part, never throws, null for a preview, a portal visitor or a member in `offFor`), `sweepUser` and `forgetUser` (jobs, erasure), `sharedPageOwner` (TUP4, only after a share was found), `resetUser`
  (the admin's reset, layout only), `exportUser` (the staff side's export, TUP2). **Statements that do not go by one user**, each with its reason beside it: the sweep's walk through `personal_users` and its stamp of `swept_at` there; a grantee's search in `personal_page_shares` and the deletion of the rows made **to** a person who is forgotten; `openShares`' test that the page of a share exists (it selects the id alone); all in `makers.ts`;
  and everybody's own values on one record that is erased or exported, in `packages/records/src/personal/person.ts` (TUP2; `@erp/records` cannot import from the server). Every reviewer of the part reads `makers.ts` and `person.ts` line by line. For the staff role and for jobs this and the check are the only wall.
- **Q47.2 The attack from the next desk.** `packages/server/test/personal/matrix.test.ts` with one file of rows a track: a second user of the **same** tenant with the **same** role calls every procedure of the group with the first user's ids and gets what a wrong id gets, and the first user's rows are
  unchanged; a control in each row shows that the owner does get it, so that a broken procedure cannot pass as a safe one.
- **Q47.3 `tenant.personal_users`** (4700): `(tenant_id, user_id)`, `has_layout`, `has_fields`, `has_pages` boolean default false, `gone_since`, `swept_at`
  timestamptz null. `markPersonal(tx, who, part, on)` is called in the change of the part.
- **Q47.4 The parts.** `packages/server/src/personal/parts.ts`: `PERSONAL_PARTS`, one entry a part:
  `{ key: 'fields' | 'pages' | 'layout' | 'share'; feature: FeatureKey; load?(tx, who, ctx, own): Promise<unknown>; own?(loaded): Partial<PersonalOwn>; forget(tx, who): Promise<{ read: number; deleted: number }>; sweep?(input: { db, who, access: Recipient, now }): Promise<void> }`.
  This track ships the four keys with empty parts; TUP2, TUP3, TUP1 and TUP4 replace one each, in a file of their own. The type `PersonalOwn` (`{ fields: { id, typeId }[]; pages: { id }[] }`) stands in `packages/config/src/personal/own.ts`.
- **Q47.16 What is the user's own.** The loader loads `fields` and `pages` first, builds `own` from what they answer, and hands it to the part `layout`; `loadOwn(tx, who, ctx)` gives the same to `personal.layout.change`. So no track edits another's file to make own things placeable.
- **Q47.5 The answer.** `config.resolved` gains the optional member `personal`, the whole shape at once in `packages/api-contract/src/schemas/personal.ts`:
  `can: { layout, fields, pages: boolean; share: 'off' | 'users' | 'users_and_teams' }`, `layouts: Record<string, Record<string, { order: string[]; hidden: string[] }>>`,
  `keep: string[]` (only ids that stand in this user's app now, never the tenant's whole list), `fields: { id, typeId, label, type, options, position }[]`, `pages: { id, title, position }[]`. Absent: every feature off, a builder's preview, a
  portal visitor. `loadPersonal(ctx)`, with the user of `personalReader`: with every feature off no statement; else `personal_users` by key and nothing more without a row; else the
  parts it names, in one read transaction. An error in it answers the app without `personal` and is reported: the app never fails to open because of it.
- **Q47.6 The caller.** `personalCaller(ctx, kind: 'read' | 'change', part: 'layout' | 'fields' | 'pages' | 'share')`: refuses every preview (`previewOptions(...) !== null`, also as roles); in a support session lets `read` pass and refuses `change` (`FORBIDDEN`); refuses when the
  tenant's setting, `offFor` or the stop switches the part off (`NOT_FOUND`); returns a `PersonalUser`.
- **Q47.7 The tenant's settings**: module `personal`: `layout`, `fields`, `pages` (default true), `share` (`off`, `users`, `users_and_teams`; default `off` until the owner has answered C47-6), `keepVisible`
  (at most 200 ids), `offFor` (at most 500 member ids). Off means not answered, not changeable, kept.
- **Q47.8 The stop for all**: `platform.personal_switch` (4701; one row, `layout`, `fields`, `pages`, `share` boolean, `reason`, `set_by`, `set_at`; seeded all true),
  `platform_api.personal_switch()` as `security definer`, no row means all off; read at most every 5 s by a process, and an error keeps the last answer for 60 s, then
  off. Staff procedures `personalSwitch.get`, `personalSwitch.set({ …, reason })` in the admin API with an audit row, behind the staff right that part 46's
  switch uses, else the one for tenant features.
- **Q47.9 The sweep.** Job `personal.sweep`, daily per tenant by `defineSchedule`: users by oldest `swept_at`, at most 200 and 60 s a run (a run that stops early enqueues
  the next). Its feature is `core`, as that of `ai-conversations-expire.ts`: with a `personal.*` key a tenant that loses the feature would never delete a leaver's notes.
  "No member" is judged by `tenantMember`, not by `recipientAccess`, which is also null when the tenant is not active. No member any more: `gone_since` is set, cleared when they are back, and after 30 days
  `forgetPersonal`. A member: each part's `sweep`. **Reading comes first, outside any write**: `getMany` opens a read of its own, and a worker's transaction ends after 30 s. Then short `commitChange` batches of at most 500 rows
  mark and delete; what is to be deleted is judged once more right before, and what was deleted is counted against it (a difference throws and is reported). Each batch has its audit row and event: action `personal.changed`, object `{ kind: 'personal', id: 'sweep' }`, detail
  `{ did: 'mark' | 'delete' | 'forget' | 'stamp' }` (an erasure's id is `erasure`), event topic `personal.swept` with payload `{}` and no `feed`: no user, no number. `swept_at` is written for up to 200 users in one change of this kind. A run killed anywhere is repeated without harm.
  When membership, runtime or configuration cannot be read, or `accessFor` fell back to the empty access of a tenant that is not set up, nothing is marked or deleted.
- **Q47.15 An open browser.** `shell.tsx` reads `config` anew only on a new `permissionsVersion` or billing stage. It also does so on the feed subject `personal`, when a `personal.*` key in `me.features` changes, and when a `personal.*` call is refused. A
  change of the module's settings writes the subject `personal` for every member. The features `me.get` answers leave out the `personal.*` keys that the stop switches off (the switch is kept in memory: no statement), so that a browser notices the stop at its next reading of `me`: 30 s, with `changes.feed` 300 s.
- **Q47.10 Forgetting.** `forgetPersonal(tenantId, userId)`: every part's `forget` and the row, in batches, repeated until nothing is read, safe to run again. Exported for T12I. The personal tables are left to it: they are not marked `person` in T12I's list of tables, whose rows T12I deletes itself.
- **Q47.11 Features** `personal.layout`, `personal.fields`, `personal.pages`, `personal.share` in `packages/config/src/features.ts`, off.
- **Q47.12 The wall in the code.** `tools/checks/personal-tables.mjs` with fixtures and an entry in `index.json`: a file outside `packages/records/src/personal/`,
  `packages/server/src/personal/`, `packages/db/src/personal.ts`, the table lists and Drizzle definitions, migrations, tests and `tools/kpi/personal/` that names a personal table fails, by its SQL name (`personal_values`, with or without the schema) **or** its Drizzle export name
  (`personalValues`); so does an import of `personalUser` outside `makers.ts` and tests, and a statement on a personal table inside the two folders without `ownRows` or `ownColumns`, except in `makers.ts` and `person.ts`; so does an import of
  personal code from `packages/permissions`, `packages/config/src/resolve.ts`, `packages/records/src/store`, `packages/server/src/context.ts`, and the folders `workflows`,
  `reports`, `print`, `ai`, `feed`, `imports`, `jobs` (its own job file aside) and `procedures/search.ts`, `procedures/csv.ts`.
- **Q47.14 The audit log keeps quiet.** One predicate, `hiddenFromTenant` in `packages/db/src/logs.ts`, says which rows a tenant's admin does not get: (1) action `personal.changed`; (2) every row another part writes about a `personal.*` procedure, whatever its action, known by the member
  `procedure` of its detail (`detail->>'procedure'` starts with `personal.`; part 46's `ai.action_confirm`, `ai.action_auto`, and what else TAS1 writes), except `personal.admin.reset`, `personal.pages.share` and `personal.pages.unshare`. A row without that member is an ordinary row and stays (`coalesce(…, '')`: a null must not drop it; a case). `readAuditPage` applies it **in the query** when asked with `reader: 'tenant'`, which `auditItems` always does; so neither rows, page
  sizes, the cursor nor a filter by person or action tell an admin when, how often or on which type a colleague wrote. The staff list asks with `reader: 'staff'` and still has every row; when T12H lets staff read the tenant's own list under a grant, that reading asks with `'staff'` too, a support sign-in as a member with `'tenant'`. Cases: `audit.list` and the audit export, each filter; a row as TAS1 writes it; the list after a sweep that marked, deleted
  and forgot; the staff list. `personal.reset`, `personal.shared`, `personal.unshared` stay visible. 10,000 hidden rows in front of a page do not make it slower than 200 ms at p95.
- **Q47.13 The matrix.** `packages/server/test/personal/matrix.test.ts` walks every procedure of the group `personal`: other tenant, colleague, support session, preview, part off,
  member in `offFor`, stop. A procedure without rows fails. As this track has no procedure in the group yet, it tests `personalCaller` directly in every case.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KUP3 who may not | 100 % refused as designed | `pnpm test packages/server/test/personal/matrix.test.ts` |
| KUP4 cost, first half | features off: 0 statements and 0 requests more; on, user without a layer: `config.resolved` ≤ 3 ms more at p95; `me.get` unchanged | `node tools/kpi/personal.mjs --only KUP4 --gate` |
| KUP13 every tenant, every day | 5,000 tenants, one in ten with 40 users of the part: the 5,000 daily jobs of one worker take ≤ 15 min in all, measured on 500 and said so; the queue's other jobs keep the waiting time of `pnpm kpi:jobs` | `… --only KUP13 --gate` |
| KUP7 the sweep, first half | killed at each point and run twice: same end; a run ends within 60 s and goes on in the next; time a user measured first, the gate set at twice the reading, at most 100 ms | `… --only KUP7 --gate` |
| KUP8 off | the server refuses and leaves out: ≤ 30 s one tenant, ≤ 10 s all. An open browser shows the role's app after the stop or a feature taken away: ≤ 75 s, with `changes.feed` ≤ 345 s, at once after a refused call; after the tenant's setting ≤ 60 s with `changes.feed`, without it at the next start or refused call | `… --only KUP8 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing. An admin sees the page "Personal changes" only once a `personal.*` feature is on; the owner's staff see the stop for all.

## Independent review

Reads: `makers.ts` line by line, `ownRows`, `ownColumns`, `personalCaller`, the check and what it cannot see, `hiddenFromTenant`, the sweep's deletions and counts. It is a change to permissions (`docs/REQUIREMENTS.md` section 12): Fable, high, before the merge
(`autobuild/COORDINATION.md` section 13, point 1); if the account has no Fable left, Opus at high and a line in `autobuild/FABLE_OWED.md`.

## Frozen clauses changed

`docs/contracts/configuration.md` section 5 (`config.resolved` may carry `personal`; `config` unchanged); `docs/contracts/permissions.md`, a clause at the end of section 5 (design section 10); Reason in `docs/DECISIONS.md`. No clause of `tenancy.md`, no frozen test and no isolation test changes.

## Owns

`packages/db/src/personal.ts`, `packages/config/src/personal/own.ts`, `packages/server/src/personal/` (`caller.ts`, `makers.ts`, `load.ts`, `parts.ts`, `settings.ts`, `switch.ts`, `sweep.ts`, `forget.ts`), `packages/config/src/personal/limits.ts` (pure, so that config, records, contract and server can all use the numbers), `packages/api-contract/src/schemas/personal.ts`, the job `personal.sweep`, the check `personal-tables`, `tools/kpi/personal.mjs` (one file per KPI in `tools/kpi/personal/`), the staff procedures of the switch; the changed lines in `packages/db/src/logs.ts`, `packages/server/src/procedures/audit.ts`, `procedures/config.ts`, `procedures/me.ts`, `packages/server-admin/src/procedures/audit.ts`, `apps/client/src/views/shell.tsx`; `matrix.test.ts` with its folder `rows/`.

## Out of scope

Any layout, field or page. A policy by user in the database (design D5: decided against). The erasure of a person as a whole (T12I).

## Decisions taken by default

- One policy by tenant and the wall by user in code (design D5).
- 30 days before anything lost is deleted (design D10).
- An admin never sees whether a colleague has a personal layer.

## Screens for later

TUP5S10 builds the two screens of this track (`docs/REQUIREMENTS.md` section 23): the company's switches at `/settings/personal` and the staff's stop for all at `/personal-switch`. Not built: choosing blocks of `keepVisible` by pointing at them (the builder) and a control for `share` (TUP4, once C47-6 is answered); the generic settings form is track TSET's. TUP5S10 corrects the row of `autobuild/UI_DEFERRED.md`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TUP5S01 | Whose rows | build | `PersonalUser`, `ownRows`, `ownColumns`, `makers.ts` | opus, high | opus, high | Q47.1 |
| TUP5S02 | Table, features, limits, KPI runner | build | 4700, `markPersonal`, features, limits, `tools/kpi/personal.mjs` | opus, high | opus, high | Q47.3, Q47.11 |
| TUP5S03 | Switches | build | 4701, settings, staff procedures | opus, high | opus, high | Q47.7, Q47.8 |
| TUP5S04 | The caller and the matrix | build | `personalCaller`, `personalReader`, matrix test and its rows | opus, high | opus, high | Q47.2, Q47.6, Q47.13 |
| TUP5S05 | The answer; open browsers | build | schema, `loadPersonal`, parts, `own`, reading anew | opus, high | opus, high | Q47.4, Q47.5, Q47.15, Q47.16 |
| TUP5S06 | The quiet audit log | build | `hiddenFromTenant`, list, export, staff list | opus, high | opus, high | Q47.14 |
| TUP5S07 | Sweep and forgetting | build | job, `forgetPersonal` | opus, high | opus, high | Q47.9, Q47.10 |
| TUP5S08 | The check; measuring | test | `personal-tables.mjs`, KUP4, KUP7, KUP8, KUP13 | sonnet, medium | opus, high | Q47.12, KPIs |
| TUP5S10 | The two switch screens (built before TUP5S09) | build | `/settings/personal` (client), `/personal-switch` (admin) | opus, high | opus, high | Q47.7, Q47.8 |
| TUP5S09 | Independent review, hardening, acceptance | accept | findings repaired with a case each; contracts, documents | opus, high | fable, high (arranged by the chain session) | all |
