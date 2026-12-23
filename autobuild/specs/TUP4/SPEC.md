# Spec of track TUP4: showing an own page to colleagues and teams

Part 47 (`docs/design/part-47.md`, sections 6, 7, 9). A user shows one of their own pages to named colleagues, groups or teams, who see it with their own rights, and takes it back.

Step ids are `TUP4S01` and so on; requirement ids `Q47.<n>`. Branch `claude/final-build-tup4`.
Needs: TUP3. Migration `4740` (tenant); 4740 to 4749 are this track's. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## What the owner wants (`docs/REQUIREMENTS.md` section 21, the lines that bind this track)

"An ordinary user can change their own app to display information in the order that is most relevant and remove what is not relevant to
them, change their own navigation, they can add fields if they want but only them will see them." A personal change never changes what a
colleague sees, and can only show less or arrange differently what the user's roles already allow; it never widens access.

## Where the track starts

- Section 20: "live page can only be opened if you have the app", and then only shows what that person's own permissions allow; "Neither form shows personal fields". Section 22: an ordinary user "shares what they choose".
- `screens.share` of TAS5 (part 46) makes a link any member may open for 90 days, or a PDF by e-mail. This track is the lasting way to named people; it builds neither links nor mail.
- `trimScreen(ctx, screen, { dropText: true })` (TAS10) cuts a screen to the reader's rights and removes everything the sender wrote: titles, captions, texts, typed filter values.
- Teams (feature `org.units`): `tenant.org_units`, `org_unit_closure`, `user_org_units`, `user_groups`, `user_group_members` (`1200_org_units.sql`); functions in `packages/permissions/src/server/org.ts`.
- Members: `tenantMember(tenantId, userId)`; choosing people: what the people field uses (`usePeople`). Notices: `notify` (`packages/server/src/notifications/`).
- From TUP3: `personal_pages`, whose user policy lets a row be read only as its owner. From TUP5: the setting `share` (`off`, `users`, `users_and_teams`) and the stop's `share`.

## Rules that hold for every step

- **Whose rows**: the user is the session's (`personalCaller(ctx, 'read' | 'change')` of TUP5, first line of every handler). No input
  names a user unless this spec says so. A thing of somebody else answers exactly like a thing that does not exist.
- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate,
  apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency.
- **What a change leaves behind** (design D11): action `personal.changed`, object `{ kind: 'personal', id: <user id> }`, detail `{}`, event
  topic `personal.changed` with payload `{ userId }` and `feed: { subject: 'personal', userId }`. No record, type, field, page, label or
  value in the audit row, the event, a log line or an error.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in `TENANT_TABLES`
  (`packages/db/src/tenant-tables.ts`, restore kind `restore`, for `personal_page_shares` `keep`), a Drizzle definition, a row factory (`packages/db/test/tenant-rows.ts`),
  its line in `client-role.extras.json`; once TS6D is in `main` also its entry in `MOVE_POLICIES` (`packages/db/src/copy/policies.ts`): `personal_values` as
  `append` by `updated_at` (it can pass the 50,000 rows a `whole` table may have), the others `whole`. A table with a user's content also gets, word for word:
  `create policy personal_owner on tenant.<name> as restrictive for all to erp_client using (user_id = nullif(current_setting('app.personal_user', true), '')::pg_catalog.uuid) with check (user_id = nullif(current_setting('app.personal_user', true), '')::pg_catalog.uuid);`
  and a line in `packages/db/src/personal-policy.ts` (TUP5), and is read and written only after `asPersonalUser(tx, userId)`. Migrations are additive and use this track's numbers only.
- `config` of `config.resolved`, `permissionsVersion`, `configVersion` and `accessDigest` never change by a personal change. No code that
  decides access imports personal code.
- No procedure of this part is `publicApi`. Each names its feature key. Every procedure gets its rows in the matrix
  (`packages/server/test/personal/matrix.test.ts`) and, when TAS8 is in `main`, its row in `packages/server/src/assistant/rules/personal.ts`.
- Jobs: `defineJob`, `defineSchedule`; a job may be killed at any point and may run twice.
- Built-in text comes from the catalog. A list several tracks add to gets one line, in the order of the key.
- No code is copied from the projects `CLAUDE.md` forbids; no package is added.
- The gates are those of `autobuild/COORDINATION.md` section 7; each builder report carries `Verify: exit 0`.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q47.401 Table** `tenant.personal_page_shares` (4740): `(tenant_id, page_id, grantee_kind, grantee_id)`, `owner_id`, `title` ≤ 120, `created_at`; `grantee_kind` `user`, `group`, `unit`; index `(tenant_id, grantee_kind, grantee_id)`. Its grantees
  must find it, so it has no user policy and is on TUP5's short list; besides ids it holds only the title typed for them. Restore kind `keep`, as for `portal_users`: a restore must not open again what was taken back; a share whose page is gone answers `NOT_FOUND`. At most 50 grantees a page.
- **Q47.402 Showing**, feature `personal.share` (and `personal.pages`), `packages/api-contract/src/contract/personal/share.ts`: `personal.pages.share({ id, title, to: { kind, id }[] })`, only by the owner; each grantee must be a member, group or unit of this
  tenant, else `VALIDATION` with one code for "unknown" and "of another tenant"; `group` and `unit` need `org.units` and the setting `users_and_teams`. `title` is what the owner types for the readers; the page's own title is not taken over.
  `personal.pages.shares({ id })` lists them for the owner. Sharing again with the same person changes only the title.
- **Q47.403 Reading.** `personal.shared.list()` → `{ pageId, title, ownerName }[]`; `personal.shared.get({ pageId })` → `{ title, ownerName, screen, removed }`. One function, `readSharedPage`, decides at each call: a share to the caller, to a group they
  are in now, or to a unit they or a unit above theirs belong to; the owner is still a member and has the feature and the setting; only then it reads the page as its owner and cuts it with `dropText` to the **reader's** rights. Everything else is `NOT_FOUND`. A support
  session may read, as everywhere.
- **Q47.404 Taking back.** `personal.pages.unshare({ id, to? })` (without `to`: all); removing the page, the owner's leaving, `forget` and the setting `off` end it too. The next call answers `NOT_FOUND`; an open browser learns it at its next reading of the page.
- **Q47.405 Keeping.** `personal.shared.keep({ pageId, title, commandId })`: what the reader sees now, as a page of their own through `personal.pages.create`. Taking back does not reach it, as with a page copied by hand; the text beside the button says so.
- **Q47.406 What is recorded.** Audit `personal.shared`, `personal.unshared`: page id, kind and id of the grantee, no title. One notice to a named colleague (kind `personal.page_shared`: owner's name and the title); none to groups and units.
- **Q47.407 No start cost.** Shared pages are not in `config.resolved`; the list is asked when it is opened.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KUP11 the reader's rights | 2,000 generated pairs of owner and reader: 0 parts, texts or values the reader may not see; after taking back, leaving the group, the owner's leaving: 0 openings | `pnpm test packages/server/test/personal/share.test.ts` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `personal.share` on, a user can show a page of their own to colleagues or a team and take it back. Each reader sees only what their own role allows.

## Independent review

Reads: `readSharedPage`, the only place that reads another user's row; that `asPersonalUser` is set to the owner only there and ends with the transaction; that `dropText` always applies; attack cases 8, 9, 10 of design section 9. It is a change to permissions (`docs/REQUIREMENTS.md` section 12): Fable, high, before the merge
(`autobuild/COORDINATION.md` section 13, point 1); if the account has no Fable left, Opus at high and a line in `autobuild/FABLE_OWED.md`.

## Frozen clauses changed

`docs/contracts/permissions.md`: one sentence on shared pages in TUP5's clause.

## Owns

`packages/server/src/personal/share.ts`, `packages/server/src/procedures/personal/share.ts`, `packages/api-contract/src/contract/personal/share.ts`.

## Out of scope

Sharing own fields or an arrangement. Links and e-mail (TAS5). Readers who change the page. Pages for customers in the portal.

## Decisions taken by default

- A unit means its members and those of the units below it.
- The reader never sees the owner's typed texts except the title typed for sharing: a caption or filter value can repeat what the reader may not see (as part 46, D16 and case 18).
- An admin can switch sharing off, not look into shares.

## Screens for later

"Show to…" on an own page, who sees it, take back; "shown to me" with "keep a copy". Rows in `autobuild/UI_DEFERRED.md`, "Part 47".

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TUP4S01 | Table, grantees | build | 4740, checking who can be named | opus, high | opus, high | Q47.401 |
| TUP4S02 | Showing and taking back | build | `share`, `unshare`, `shares`; matrix rows | opus, high | opus, high | Q47.402, Q47.404, Q47.406 |
| TUP4S03 | Reading | build | `readSharedPage`, `list`, `get` | opus, high | opus, high | Q47.403, Q47.407 |
| TUP4S04 | Keeping; notice | build | `keep`, `notify` kind | sonnet, medium | opus, high | Q47.405, Q47.406 |
| TUP4S05 | Generated proof | test | KUP11 | opus, high | opus, high | KPIs |
| TUP4S06 | Independent review, hardening, acceptance | accept | findings repaired with a case each; documents | opus, high | opus, high | all |
