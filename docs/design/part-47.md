# Part 47: each user's own app

Design of 23 December 2026 (chain D, the owner's order 27). What the owner wants is `docs/REQUIREMENTS.md` section 21; it wins over this page. The tracks are `autobuild/tracks/part-47.json`, their specs `autobuild/specs/TUP<n>/SPEC.md`. Facts about code are of `main` at `b97228fc` and of the branches named. Requirement ids are `Q47.<n>`, KPI ids `KUP<n>`, migrations 4700 to 4799.

## Summary in plain language

**For an ordinary user.** Your company's admin decides which app your role gets. On top of it you arrange your own: put the menu in your order, hide what you never use, move or hide parts of a page, columns of a list and fields of a record. You can add fields of your own to a customer or an order ("ask about the boat"), and pages of your own. Nobody else sees any of it. If your company switches it on, you can show a page of your own to a colleague or a team; they then see it with *their* rights, and you can take it back at once. Everything can be undone or put back to how the company set it.

**For an admin.** Your app stays yours to design. When you add something to it, everybody gets it, also those who rearranged theirs. You can switch each of the four things off for the company or for one person, mark parts that nobody may hide, and put one person's arrangement back to the company's. You are not shown that a colleague has fields of their own, on which record, or what is in them.

**For the owner's staff.** Four features, each given by plan or tenant, and one stop for everybody that works within 10 seconds. A support sign-in, which is recorded and announced to the customer as always, sees the app as that user sees it and cannot change the personal part.

**The one rule.** The personal layer orders, hides and adds for one user. It can never show more than the role allows, because no code that decides what may be read or done ever looks at it.

Terms: the **role's app** is what `config.resolved` answers today for the roles a user holds; the **layer** is one user's order and hiding over it; an **own field** or **own page** is one the user made.

Six tracks, about 45 steps. TUP5 (the ground) can start at once, and the first steps of TUP1, TUP2 and TUP3 beside it.

## 1. What exists already, so that nothing is built twice

"Branch" means built but not in `main`. Nothing of a personal layer, own fields, own pages, favourites or general user preferences exists on any branch.

| Need | Met with | State |
| --- | --- | --- |
| The app of a user's roles together | `resolveConfig(input, roles, user)` (`packages/config/src/resolve.ts`): `pagesFor`, `trimBlocks`, `resolveNavigation`; already trimmed by role, feature and hidden field | `main` |
| Stable ids to arrange by | each navigation item is a configuration object with an id; `BlockNode.id` is unique in its page; list columns, tabs and sections of fields sit in the block's settings | `main` |
| Delivery to the client | `config.resolved` answers `{ version, config }`; kept on the server **per role set, not per user** (`resolvedKey`), frozen and shared | `main`; the layer must stay beside it, not in it |
| Which pages open | `openablePages(config)` (`packages/runtime/src/render/reach.ts`) from the navigation, the home page and actions | `main`; must go on reading the role's app, or a hidden item's page would stop opening |
| A user's choice in the menu so far | `shell.navigation.members` (side or bottom menu), set by an admin | `main`; kept, another thing |
| Views | configuration objects of the tenant (T09B), by role | `main`; no view of a user's own exists |
| Settings of a tenant | `defineModule`, `defineSetting` (`@erp/settings-registry`), `settings.module.set` (grant `customize`), audited | `main` |
| Record values and rights | `RecordStore`; `getMany(typeId, ids)` "the re-check for any copy of record data kept outside record storage", at most 200 ids | `main` |
| Checking and normalising a value | `normalizeValue(field: FieldDef, input)` and the 17 field types (`packages/records`) | `main` |
| A side table of records | `tenant.search_index`, `(tenant_id, type_id, record_id)` | `main`, the pattern |
| A person's access inside a job | `recipientAccess(db, tenantId, userId, requestId)` (`packages/server/src/notifications/recipient.ts`) | `main` |
| Rows of one user | `where tenant_id = $1 and user_id = $2` with the id from the session, never from the input (push, AI conversations) | `main`; no wall by user beyond the query itself; **new here**: one maker of the user, one builder of the query, an attack per procedure (D5) |
| Telling only one user's browsers of a change | an event with `feed: { subject, userId }` (`packages/db/src/write-path.ts`), read by `visibleChanges` | `main` |
| A screen from existing blocks, checked and cut to a person's rights | `ScreenDoc`, `SCREEN_BLOCKS`, `checkScreen`, `trimScreen`, `AnswerScreen` | branch `claude/final-build-tas10` (10 of 11 steps) |
| Showing a screen by link or e-mail | `screens.share` | branch `claude/final-build-tas5`; **not** named persons or teams: new here (TUP4) |
| Arranging by asking; "keep as page" | TAS6 and TAS11 of part 46 call this part's procedures; they build no layer themselves | planned |
| How the assistant may use a procedure | `defineRules` (`packages/server/src/assistant/rules/`) | branch `claude/final-build-tas8` |
| A stop for all | `platform.assistant_switch` with `platform_api.assistant_mode()` read every 5 s | branch TAS8, the pattern |
| Teams | `tenant.org_units`, `user_org_units`, `user_groups`, `user_group_members` (feature `org.units`) | `main` |
| Moving things in the builder | `moveBlock`, `moveOps` of `packages/builder`: they change the draft of everybody's app | `main`; not usable for one user |
| What happens when a user leaves | `members.remove` clears roles and units by hand; leaving by oneself clears nothing; no list of clean-ups | `main`; **new here**: a daily sweep (D10) |
| One user's data taken out or erased | none (T12I plans it) | this part exports `forgetPersonal` for it |

**Packages.** None is added. For the later screens: `@dnd-kit/core` 6.3.1 (MIT) is already used by the board and the calendar; `@dnd-kit/sortable` 10.0.0 (MIT) fits it and is what the mock-up track should take. Looked at and left: *pragmatic-drag-and-drop* (Apache-2.0; a second library for the same thing), *react-grid-layout* (MIT; free placing on a grid, our pages are trees), *fractional-indexing* (CC0, not on the list of `CLAUDE.md`; an order is a short list of ids here and needs no such numbers), *rfc6902* and *json-merge-patch* (MIT; a patch over the role's app would break when that app changes, D3).

## 2. Decisions

| # | Decision | Reason, and what was rejected |
| --- | --- | --- |
| D1 | `config.resolved` answers the role's app **unchanged** and beside it an optional member `personal`; the client draws the two together with one pure function of `@erp/config` | The kept, shared answer stays shared. Pages, print, reports and `openablePages` go on reading the role's app. Rejected: a merged app from the server (a copy per user in memory, and the user could no longer find what they hid) |
| D2 | The layer holds only ids, orders and hidden marks: **no member of it can carry a right, a setting, a filter or a block** | What cannot be said cannot widen. Proven three ways, section 3 |
| D3 | An order is a list of ids per container, laid over the role's order; not a copy and not a patch | The role's app can change under it (section 5) |
| D4 | A thing moves only among its brothers: same menu group, same container of a page, same list of columns or fields | A block moved out of its tab or card can lose the variable or the condition it depends on, and the page is then wrong rather than rearranged. Can be widened later without a new format |
| D5 | The personal tables keep **the one policy by tenant**. The wall between users of one tenant is code in one place: a branded `PersonalUser` that only named makers can make, one builder of the `where`, a check that keeps all other code off the tables, and an attack suite by a second user of the same tenant and role | A second, restrictive policy by user was designed and **dropped** (chain session, 23 December 2026, after the review on Fable). It is sound but not necessary; it would change two frozen isolation tests, the isolation suite and the hourly isolation probe; a later mistake in such a policy, written permissive, would join the tenant policy by OR and let a member of two companies read rows of the one while the other is set, so it would put tenant isolation at risk to protect a weaker wall; and it had to be deployed before the first table, which the lane cannot enforce, so that every database could raise a false critical alarm |
| D6 | Own values live in a table of their own, reached only through the record store's package; the ordinary store does not know them | Lists, exports, reports, search, history, automations, print, the public API and the AI read through the ordinary store, so they have nothing to leave out. Rejected: own fields in `records.data` with a hidden mark (every one of about fifteen outlets, and each later one, would have to remember) |
| D7 | Before each read or write of own values, `getMany` of the caller's own store says which records they may read now | The rule of `CLAUDE.md` for data kept beside the record tables; a record out of reach takes its own values with it at once |
| D8 | **Own fields cannot be shared.** Own pages can be shown to named colleagues and teams, built but **off for every tenant** until the owner answers C47-6 | The owner: "only them will see them"; section 21: "visible to that user alone"; section 20: "Neither form shows personal fields". A field others should see is a field of the app and the admin's (C47-1). For pages, section 20 names a fixed copy and a link to the live page (TAS5); naming people and teams is our addition |
| D9 | No sorting, filtering, adding up or searching by own fields | It would put them into the query of the ordinary store, its index plan and its shared totals, which D6 keeps them out of. Open point C47-3 |
| D10 | Lost access hides at once and **deletes after 30 days**; so do leaving the company and removing an own field | An admin's slip with a role, undone the next day, must not destroy a user's notes. One daily job, one clock. Erasure on request is immediate (`forgetPersonal`) |
| D11 | A personal change writes an audit row without record, type, field, title or value, and **the audit log a tenant's admin reads and exports leaves out these rows and every row another part writes about a personal procedure** (the assistant's), by one predicate in one place | Section 21: not in "the audit log as the tenant's admins see it". The write path demands a row; seen by an admin, even an empty one would tell when and how often a colleague wrote. Staff and the full export have it |
| D12 | The assistant never **reads** an own value. It may write one the user dictates | Reading them would send all of a user's notes to the provider without need. What does go there, said plainly: the **labels** of the own fields (so that the assistant can name them), and each value the user dictates, in the user's message, which is also kept in the conversation and the proposal. Open point C47-2 |
| D13 | A support session reads the personal layer and own values as its member does and changes nothing; a builder's preview has none | Section 21 lets recorded staff access reach them; the entry is already recorded and announced |
| D14 | An admin can switch off and put back an arrangement, and is never shown contents or counts | What a colleague keeps for themselves is not the admin's |
| D15 | Hiding is comfort, not protection: a hidden page still opens by a link, and a hidden block's data may still be read elsewhere | The roles protect. Saying otherwise would invite admins to rely on it |
| D16 | A field that must be filled in cannot be hidden in a form, and what the admin marks as "always visible" cannot be hidden | Else a user could not save and would not see why |

## 3. The central rule and its proof

**A personal layer can never widen what a user sees or does.**

1. **By construction.** `applyPersonal(config, layout, own)` receives the app the server already cut for this user. Its result is made by ordering and leaving out members of that input. The only things it can add are the user's own field ids to lists of fields and links to own pages.
2. **On the server.** Before the answer leaves, `reconcileLayout` drops every id that is not in this user's role app now or is not their own, so an old layer tells nothing about what the user lost. Every read and write of records, print, export and report is judged by role policy and `ctx.config`. `ctx.config` never contains the layer.
3. **Nobody else reads it.** A check in `pnpm check` (`tools/checks/personal-tables.mjs`) fails when a file outside `packages/records/src/personal/`, `packages/server/src/personal/` and the lists of tables names one of the tables, or when access code (`packages/permissions`, `packages/config/src/resolve.ts`, the ordinary store, `context.ts`, workflows, reports, print, search, AI) imports the personal code.
4. **Between users of one tenant** the wall is code, not the database: the database separates tenants only. Every function on a personal table takes a `PersonalUser`, made in one file each reviewer reads, and every `where` comes from one builder (D5). For the staff role and for jobs the check and this brand are the **only** wall. And closed is not silent: a delete that did less than it read fails loudly. That finds a broken delete, not a wrong user; the attack rows find that.
5. **Measured**: KUP1 (10,000 generated apps, roles and layers: nothing in the result that was not in the input), KUP2 (marked values looked for in every way out), KUP3 (every procedure called by everybody who should not, first of all a colleague with the same role, each with a control that the owner is served).

## 4. Data

All tables are tenant tables: key starting with `tenant_id`, `tenant_fn.protect`, `TENANT_TABLES`, Drizzle definition, row factory, line in `client-role.extras.json`. Restore kind `restore`: they go back with the records they belong to; the sweep then removes rows of people who left, and T12I's erasures are run again. Only `personal_page_shares` is `keep`: a restore must not open again what was taken back. When TS6D (moving a tenant) is in `main`, each has its entry in `MOVE_POLICIES`, `personal_values` as `append`.

| Number | Table | Holds | Track |
| --- | --- | --- | --- |
| 4700 | `tenant.personal_users` | `(tenant_id, user_id)`; `has_layout`, `has_fields`, `has_pages` boolean; `gone_since`, `swept_at` null | TUP5 |
| 4701 | `platform.personal_switch` (platform) | one row: `layout`, `fields`, `pages`, `share` boolean, `reason`, `set_by`, `set_at`; read by `platform_api.personal_switch()`; no row means all off | TUP5 |
| 4710 | `tenant.personal_layouts` | `(tenant_id, user_id, target)`; `target` text: `navigation` or a page id; `layout`, `previous` jsonb; `version`, `updated_at` | TUP1 |
| 4720 | `tenant.personal_fields` | `(tenant_id, id)`; `user_id`, `type_id`, `label` ≤ 80, `field_type`, `options` jsonb, `position`, `removed_at` null, `command_id`; unique `(tenant_id, user_id, command_id)`; index `(tenant_id, user_id, type_id)` | TUP2 |
| 4721 | `tenant.personal_values` | `(tenant_id, type_id, record_id, user_id)`; `data` jsonb by field id; `lost_since` null, `updated_at`; index `(tenant_id, user_id, type_id, record_id)` | TUP2 |
| 4730 | `tenant.personal_pages` | `(tenant_id, id)`; `user_id`, `title` ≤ 120, `screen` jsonb, `position`, `version`, `command_id`; unique `(tenant_id, user_id, command_id)` | TUP3 |
| 4740 | `tenant.personal_page_shares` | `(tenant_id, page_id, grantee_kind, grantee_id)`; `owner_id`, `title`, `created_at`; `grantee_kind` `user`, `group`, `unit`; index by grantee | TUP4 |

4702 to 4709, 4711 to 4719, 4722 to 4729, 4731 to 4739 and 4741 to 4749 are reserved for the same tracks, 4750 to 4759 for TUP6. **Why this block is free**: `docs/HOWTO.md` gives a part the block of its number; no migration file and no reservation between 4700 and 4799 exists in `main` or on any of the 266 branches of the other chains (looked up on 23 December 2026; parts 40 to 46 hold 4000 to 4699).

The six tenant tables have the ordinary shape and the one policy of `tenant_fn.protect`; no isolation test, frozen test or probe changes for this part. Every `where` comes from `ownRows(table, who)` and every insert's owner from `ownColumns(table, who)` (`packages/db/src/personal.ts`; the owner's column is `owner_id` in `personal_page_shares`, `user_id` in the others). **Statements that do not go by one user**, each with its reason beside it: the sweep's walk through `personal_users` and its stamp of `swept_at` there; a grantee's search in `personal_page_shares` and the deletion of the rows made **to** a person who is forgotten; `openShares`' test that the page of a share exists (it selects the id alone); all in `makers.ts`; and everybody's own values on one record that is erased or exported, in `packages/records/src/personal/person.ts`. The makers of a `PersonalUser` and these two files are what each reviewer reads line by line.

**Limits**, as data in `packages/config/src/personal/limits.ts` (config, records, contract and server can all read it there): 200 targets a user and 64 kB of layout in all; 30 own fields a record type and 100 in all; 16 kB of own values a record and 20,000 records a user; 30 own pages of 32 kB; 50 grantees a page.

## 5. The layer over the role's app (`@erp/config`, TUP1)

```ts
export interface PersonalOrder { order: string[]; hidden: string[] }            // ids; at most 500 each
/** Key: `root` or a nav item id for the menu; `<nodeId>/<slot>` (slot `children` or a slot's name) or
 *  `<nodeId>#<list>` (a list of PERSONAL_LISTS) for a page. */
export type PersonalLayout = Record<string, PersonalOrder>;
export interface PersonalOwn { fields: { id: string; typeId: string }[]; pages: { id: string }[] }

export type PersonalBase = { nav: readonly ResolvedNavItem[] } | { page: ResolvedPage };
export type PersonalOp =
  | { op: 'hide'; container: string; id: string }
  | { op: 'show'; container: string; id: string }
  | { op: 'place'; container: string; id: string; after: string | null };       // null: first

export function applyPersonalOps(base: PersonalBase, layout: PersonalLayout, ops: PersonalOp[], own: PersonalOwn, keep: ReadonlySet<string>):
  { layout: PersonalLayout } | { issue: 'unknown_id' | 'not_here' | 'must_stay' | 'too_large' };
export function reconcileLayout(base: PersonalBase, layout: PersonalLayout, own: PersonalOwn, keep: ReadonlySet<string>): PersonalLayout;
export function applyPersonalNav(items: readonly ResolvedNavItem[], layout: PersonalLayout, own: PersonalOwn): ResolvedNavItem[];
export function applyPersonalPage(page: ResolvedPage, layout: PersonalLayout, own: PersonalOwn): ResolvedPage;
```

`PersonalOwn` is built by TUP5's loader from the user's fields and pages (`packages/config/src/personal/own.ts`). `PERSONAL_LISTS` is a closed table: `list` `columns`, `detail` and `form` `fields` (all sections together: sections have no id, and their numbers shift; each section sorts what it holds by the one order; an own field stands behind the field it was placed after, first in the last section with `after: null`, and at the end of the last section without a place), `board` `cardFieldIds`, `tabs` `tabs`. A test holds every block of the standard registry to an entry or to a line that says why it has none.

**How the two are laid together**, for one container with the role's order `R` and the user's `order` and `hidden`:

1. Take from `order` the ids that are in `R` (or are the user's own), in the user's order.
2. Each id of `R` that is not in `order` is new to the user: it goes behind its nearest predecessor in `R` that is placed, or first.
3. Leave out what is in `hidden`, unless it must stay (D16); the last column, field or tab of a block always stays, because its settings demand one.

What follows from it:

| Under the layer changes | The user sees |
| --- | --- |
| The admin adds an item, a block or a column | It appears, near its neighbour of the company's order, never hidden |
| The admin removes one | It is gone; its id in the layer has no effect |
| The admin reorders | The user's order holds for what the user placed; the rest follows the admin |
| The admin builds a page anew (new ids) | The company's page; the old arrangement has no effect |
| The user gets another role, or a second one | The union app of the roles, with the layer on what both have; nothing of the lost role shows, and it is there again if the role comes back |
| The admin publishes an older version again | As at that time |
| All items of a menu group are hidden | The group is left out |

An `order` is written in full for the container at the first `place`, so that later changes of the admin do not shuffle what the user arranged. Ids that no longer exist are cut at the next change when the layout passes half of its limit. **Undo**: each change keeps the state before it in `previous`; `undo` swaps the two, for that target. **Reset** removes the target's row, or all.

Pages opened as a drawer or modal are laid out the same way. `print`, `reports.export` and PDF of a page follow the role's app, not the layer: a document is the company's.

## 6. Server, API, client

`personal` in the answer of `config.resolved` (absent when nothing is on, in a preview and for a portal visitor):

```ts
interface PersonalAnswer {
  can: { layout: boolean; fields: boolean; pages: boolean; share: 'off' | 'users' | 'users_and_teams' };
  layouts: Record<string, PersonalLayout>;              // by target, reconciled
  keep: string[];                                       // ids of this user's app that cannot be hidden
  fields: { id: string; typeId: string; label: string; type: FieldTypeKey; options: PersonalOption[]; position: number }[];
  pages: { id: string; title: string; position: number }[];
}
```

One loader, `loadPersonal(ctx)`, for the user of `personalReader` (a maker that never throws), in `packages/server/src/personal/load.ts`: with every feature off it reads nothing. Else it reads `personal_users` by key; without a row it is done. Only for the parts the row names does it read on, in the same transaction, through `PERSONAL_PARTS` (one entry a track: `load`, `forget`, `sweep`). TUP5 ships the whole answer with empty parts, so TUP1 to TUP4 each fill their own and wait for nobody. The loader reads fields and pages first and hands them as `own` to the part `layout` and to `personal.layout.change`.

`personalCaller(ctx, 'read' | 'change', part)` is the first line of each handler: every preview is refused (`previewOptions(...) !== null`, also as roles), a support session may only read, the member and part must not be switched off by the tenant or by staff; it returns the `PersonalUser` **of the session**. No input of this part names a user, except `personal.admin.reset` and the grantees of a share.

| Procedure | Feature, effect | Input → output | Track |
| --- | --- | --- | --- |
| `personal.admin.reset` | `personal.layout`, change, grant `manageMembers` | `{ userId }` → `{ ok }`; arrangement only, the same answer whether there was one | TUP1 |
| `personal.layout.change` | `personal.layout`, change | `{ target, ops: PersonalOp[] ≤ 50 }` → `{ layout }`; running it twice gives the same | TUP1 |
| `personal.layout.undo`, `.reset` | same | `{ target }`; `reset` also `{ target: null }` for all → `{ layout }` | TUP1 |
| `personal.fields.list` | `personal.fields`, read | `{ typeId?, removed? }` | TUP2 |
| `personal.fields.create` | change | `{ typeId, label, type, options?, commandId }` → `{ field }` | TUP2 |
| `personal.fields.update`, `.remove`, `.restore` | change | `{ id, label?, options?, position? }`; the type of a field does not change | TUP2 |
| `personal.values.get` | read | `{ typeId, recordIds ≤ 200 }` → `{ values: Record<recordId, Record<fieldId, value>> }`; records out of reach are left out without a word | TUP2 |
| `personal.values.set` | change | `{ typeId, recordId, values: Record<fieldId, value or null> }`; `NOT_FOUND` for a record out of reach as for one that does not exist | TUP2 |
| `personal.pages.create` | `personal.pages`, change | `{ title, root: BlockNode, commandId }` → `{ pageId }` | TUP3 |
| `personal.pages.list`, `.get`, `.update`, `.remove` | read, read, change, change | `get` → `{ title, screen, removed, version }` cut to the user's rights **now**; `update` with `expectedVersion` | TUP3 |
| `personal.pages.share`, `.unshare`, `.shares` | `personal.share`, change, change, read | `{ id, title, to: { kind, id }[] }` | TUP4 |
| `personal.shared.list`, `.get`, `.keep` | read, read, change | pages shown to me; `keep` makes a page of my own of what I may see | TUP4 |
| `personalData.export` (admin API) | staff, the right of `tenants.export` | `{ tenantId, typeId, recordId }` or `{ tenantId, userId }` → a member's or everybody's own values | TUP2 |
| `personalSwitch.get`, `.set` (admin API) | staff | the stop for all, with a reason | TUP5 |

None is marked `publicApi`, so none exists for an API key. Each writes with `commitChange`: action `personal.changed`, left out of what an admin reads by the predicate `hiddenFromTenant` (`packages/db/src/logs.ts`), which also leaves out every row another part writes about a `personal.*` procedure, except the admin's reset, `share` and `unshare` (`personal.reset` for the admin's reset, `personal.shared` and `personal.unshared` with grantee and page id are shown), object `{ kind: 'personal', id: <user id> }`, detail `{}`; event topic `personal.changed`, payload `{ userId }`, `feed: { subject: 'personal', userId }`. The user's other browsers get the subject and read `config` anew; nobody else's do. `permissionsVersion`, `configVersion` and `accessDigest` do not change.

**Own fields** (`packages/records/src/personal/`, TUP2): `createPersonalValues({ db, store, who, actor, limits })` with `get`, `set`; it calls `store.getMany` first (D7) and `normalizeValue` for each value. Types: `text`, `longText`, `number`, `money`, `date`, `dateTime`, `boolean`, `choice`, `multiChoice`, `email`, `phone`, `url`. Not `reference`, `multiReference`, `user`, `orgUnit`, `attachment` (each writes into tables others read), nothing computed, nothing required.

| Who or what | Sees of an own field |
| --- | --- |
| Its owner | the field, and its values on records the owner may read now |
| Colleagues, the tenant's admins | nothing, not even that it exists |
| Lists, totals, CSV and report export, PDF, also the owner's own | nothing: a file is passed on. Open point C47-3 |
| Import | cannot fill it: the field is unknown to it |
| API key, webhook, change feed of others | nothing |
| Automations, scripts, templates | nothing, also when they run as the owner |
| Search, history of a record | nothing |
| AI chat and assistant | reads no value; it knows the labels, creates fields and writes a dictated value, which then stands in the user's own conversation (TAS6) |
| Audit log | the admin's list and export: nothing, not even a row; for staff "changed their own app", without what |
| The tenant's full export (made by the owner's staff only: `tenants.export`), deletion, restore | contained: the one named exception to "visible to that user alone" (section 21, default) |
| Support session (recorded, announced) | what the owner sees; no change |

**Own pages** (TUP3): a page is a `ScreenDoc` of TAS10 with the eight blocks that only show (`figure`, `chart`, `list`, `board`, `calendar`, `detail`, `text`, `tabs`). `checkScreen` judges it when saved; `trimScreen` cuts it at each opening to what the user may see that moment. An own page stands behind the role's menu until its owner places it; it opens at `/my/<id>`, drawn by `AnswerScreen`, which neither saves nor acts. Own fields cannot be named on own pages, because `checkScreen` accepts only the published configuration.

**Sharing** (TUP4; off for every tenant until C47-6 is answered). An own page can be shown to named colleagues, groups or teams (a unit with those below it). It stays one page: the reader gets it live, cut by `trimScreen` to the *reader's* rights with `dropText`, so typed texts, captions and filter values, which could repeat what the reader may not see, stay out; the name shown is the one typed when sharing. Who is in a group, and whether the owner is still a member with the feature, is read at each opening and for the list by the same test. Taking it back removes the row: the next opening answers `NOT_FOUND`. Rows whose owner, page or grantee is gone are deleted by `forget` and the sweep. Beside `screens.share` of TAS5 (a link anyone in the workspace may open, 90 days; or a copy by e-mail), this is the lasting way, to named people.

**Client.** The runtime draws menu and pages through `applyPersonalNav` and `applyPersonalPage`, and `openablePages` still gets `config`. Without a `personal` member both return their input itself, the same object. No editor is built (section 13).

## 7. When a user changes, leaves, or a record goes

| Event | At once | Later |
| --- | --- | --- |
| Role changed | layer reconciled at the next answer; own values of records out of reach not answered | values gone after 30 days out of reach, kept if access returns |
| Removed from the company, or left | no session, so no access; shared pages closed | the sweep sets `gone_since`; after 30 days `forgetPersonal`. Invited again before that: all is there |
| Record deleted | not answered | values gone after 30 days |
| Record type removed | not answered; the field is still listed to its owner as not usable | values gone after 30 days; the field goes when its owner removes it |
| Own field removed | gone from every answer; can be put back 30 days | field and values deleted |
| Erasure of a member (T12I) | `forgetPersonal(tenantId, userId)`: everything, now | |
| Erasure of a record's person (T12I, `privacy.eraseRecord`; the record can stay) | `erasePersonalOnRecord`: the own values of **all** users on it, now. The admin who erases is not told whether there were any | |
| Export of a record's person | the staff procedure `personalData.export` (TUP2), recorded whether or not there was anything; the admin's own export says, the same in every case, that members' own notes are given by the provider on request. The same for the export of a member | |
| Company closed | `purge_tenant` | |

**The sweep** (`personal.sweep`, daily per tenant with `defineSchedule`, TUP5): walks `personal_users` by oldest `swept_at`, at most 200 users and 60 seconds a run; compares with the members; calls each part's `sweep`, which for values asks `recipientAccess(...)`'s store in batches of 200 and sets or clears `lost_since`, then deletes what is 30 days old. It reads first, then marks and deletes in short batches, then stamps `swept_at` for the users done, in one change that names none of them (each batch has an audit row that says only that the sweep marked, deleted, forgot or stamped, and the admin's log leaves it out); a killed run is repeated without harm. Its feature is `core`, so that notes of people who left go also when the tenant loses the feature. When membership or access cannot be read, nothing is marked: an error is never "lost"; a record type gone from a configuration that was read is. A tenant that is not `active` is left out. Reach is judged again right before anything is deleted, so an old mark alone deletes nothing.

## 8. What an admin and staff can switch

Module `personal` of the settings registry (tenant, grant `customize`): `layout`, `fields`, `pages` (default on), `share` (`off`, `users`, `users_and_teams`; default `off` until C47-6 is answered), `keepVisible` (at most 200 ids of menu items or blocks), `offFor` (at most 500 members, for all four). Switched off means: not answered, not changeable, **kept**; switched on again, everything is there.

Staff: the features by plan or tenant (30 s), the stop for all (`platform.personal_switch`, read every 5 s by each process; 10 s). These are the times within which **the server** refuses and answers no more. An open browser goes back to the role's app when it next reads `me`, whose features leave out what is stopped: within 75 s, with the change feed (which asks `me` every 300 s) within 345 s, and at once when a call is refused. A setting of the tenant reaches open browsers through the feed within a minute; without the feed at the next start or refused call.

## 9. Isolation, sign-in and permissions

Every track changes who may see what, so each has an independent review before its merge (`docs/REQUIREMENTS.md` section 12), on Fable (`autobuild/COORDINATION.md` section 13, point 1, names this part).

| # | Attack, by whom | Must hold | Track |
| --- | --- | --- | --- |
| 1 | Another tenant uses a target, field, page or share id | `NOT_FOUND`, no row | each |
| 2 | A colleague uses the id of my field or page in `update`, `remove`, `values.set`, `place` | as if it did not exist | TUP1 to TUP3 |
| 3 | An admin with every grant looks for a colleague's own fields: audit log, member page, full-text search, export, report, workflow as that user, history, feed | nothing, not even a count | TUP2 |
| 4 | A user places an id they do not see (guessed, or of a former role) | `unknown_id`, the same as for nonsense | TUP1 |
| 5 | A crafted layout (containers that do not exist, an id in two places, the parent as its own child, `__proto__`, 10,000 ids) | refused or without effect, no exception | TUP1 |
| 6 | Asking `values.get` or `.set` to find out whether a record exists | no difference between out of reach and absent | TUP2 |
| 7 | Hiding used to escape: a required field, a notice the admin marked | stays | TUP1 |
| 8 | A page whose filter or title names a field the reader may not see, shared | part gone, value never sent | TUP4 |
| 9 | Opening a shared page after it was taken back, after leaving the group, after the owner left | `NOT_FOUND` at the next request | TUP4 |
| 10 | A share to a person of another tenant, or to a group id of one | refused, the same as for an unknown id | TUP4 |
| 11 | A support session changes; a builder's preview reads | refused; nothing | TUP5 |
| 12 | An `http` or `javascript:` address in an own `url` field; markup in a label | the same rules as an ordinary field; shown as text | TUP2 |
| 13 | Filling the database | limits of section 4, `VALIDATION` with the limit's name | each |
| 14 | A new query elsewhere, or one of ours, forgets the user | the check fails, by SQL name and Drizzle name; without `ownRows` too | TUP5 |
| 15 | Values in a log, an error report or a request trace | never; errors name codes | TUP2 |
| 16 | A second user of the same tenant and the same role calls each procedure with the first user's ids | what a wrong id gets; the control: the owner is served | each |
| 17 | An admin reads the audit log after a colleague changed an own field by asking the assistant, and after the sweep | no row | TUP5, TUP2 or TAS6 |

What remains: a colleague at the user's unlocked screen; the company's full export, which contains own fields: the owner's staff run it, and whoever at the company receives the file can read them (section 21, default; open point C47-4). The screens must say this where an own field is made.

## 10. Frozen contract clauses changed

`docs/contracts/configuration.md` section 5: `config.resolved` may carry `personal`; `config` itself is unchanged (TUP5). `docs/contracts/permissions.md`, a new clause at the end of section 5: "The personal layer orders, hides and adds for one user. No access decision reads it. Own fields and their values are answered to their owner only, after `getMany`" (TUP5; TUP4 adds the sentence on shared pages). `docs/contracts/tenancy.md` does not change. `docs/contracts/records.md`, a new clause 6.17: own values are kept beside the record tables (TUP2). Each with its reason in `docs/DECISIONS.md` and reviewed.

## 11. Scale and reliability (`autobuild/COORDINATION.md`, section 15)

| Question | Answer | Proof |
| --- | --- | --- |
| 5,000 tenants | Every statement reads one tenant's keys. Own values: 200 ids by the primary key. The sweep is spread over the day and bounded per run | KUP6, KUP7 |
| Killed half-way, run twice | Changes are one transaction; `create` has a `commandId`; `place`, `hide`, `show` and `values.set` give the same state twice; the sweep goes on from `swept_at` | KUP7 |
| Cost for normal pages | Features off: no statement, no request. On, without a layer: one read by key in `config.resolved`, which is asked at the start and after a change, not at each page. Own values are asked only for a type on which this user has fields | KUP4, KUP12 |
| Off for one tenant, for all | feature 30 s; stop 10 s; no deployment | KUP8 |

## 12. Measurements

| KPI | What | Target | Track | Command |
| --- | --- | --- | --- | --- |
| KUP1 | 10,000 generated apps × roles × layers: things in the result that were not in the role's app or the user's own; blocks whose settings no longer pass | 0; 0; 0 exceptions | TUP1 | `pnpm test packages/config/test/personal-never-widens.test.ts` |
| KUP2 | Marked own values and labels, looked for in every way out (table of section 6, at least 20) as colleague, admin, workflow, other tenant | 0 found | TUP2 | `pnpm test packages/server/test/personal/canary.test.ts` |
| KUP3 | Every `personal.*` procedure × other tenant, colleague, support session, preview, part switched off, member in `offFor` | 100 % refused as designed; a procedure without a case fails | TUP5 on `personalCaller`; from TUP1 on each procedure | `pnpm test packages/server/test/personal/matrix.test.ts` |
| KUP4 | Cost at the start: statements and requests with features off; p95 added to `config.resolved` for a user without a layer, and with the largest | 0 and 0; ≤ 3 ms; ≤ 15 ms. `me.get` unchanged; shell ≤ 2 kB gzip more; K3, K5, K6 at their gates | TUP5, TUP1 | `node tools/kpi/personal.mjs --only KUP4 --gate` |
| KUP5 | Drawing the largest page (2,000 blocks) and menu with a layer | ≤ 10 ms p95 | TUP1 | `… --only KUP5 --gate` |
| KUP6 | 5,000 tenants, 5,000,000 rows of own values: `values.get` of 200 records, the part's own statement | p95 ≤ 15 ms, index scans only | TUP2 | `… --only KUP6 --gate` |
| KUP7 | Sweep killed at each point and run twice, access lost and returned | 0 values deleted that any sweep of the last 30 days found in reach, 0 left over, shares included; a run ends within 60 s and goes on in the next, one user with 20,000 records included; time a user measured, at most 100 ms | TUP5, TUP2 | `… --only KUP7 --gate` |
| KUP8 | Time until the server refuses; until an open browser shows the role's app | ≤ 30 s one tenant, ≤ 10 s all; ≤ 75 s, with the change feed ≤ 345 s | TUP5 | `… --only KUP8 --gate` |
| KUP9 | 5,000 generated pairs of an app before and after an admin's change: new things visible, the user's relative order kept | 100 % | TUP1 | `pnpm test packages/config/test/personal-follows.test.ts` |
| KUP10 | Opening an own page after a right was taken away; server's share of the time | 0 parts outside present rights; ≤ 150 ms p95 | TUP3 | `… --only KUP10 --gate` |
| KUP11 | Shared pages: 2,000 generated pairs of owner and reader; after taking back | 0 parts the reader may not see; 0 openings | TUP4 | `pnpm test packages/server/test/personal/share.test.ts` |
| KUP12 | A list of 50 rows with own columns; the same list for a user without own fields | 1 request more; 0 | TUP6 | `pnpm test packages/runtime/test/personal-fields.test.tsx` |
| KUP13 | The 5,000 daily sweep jobs of 5,000 tenants, one worker (measured on 500) | ≤ 15 min in all; other jobs wait no longer than `pnpm kpi:jobs` allows | TUP5 | `… --only KUP13 --gate` |
| K1, K2 | Isolation, permissions | pass | each | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

`tools/kpi/personal.mjs` loads one file per KPI from `tools/kpi/personal/`, so that tracks do not write in one file.

## 13. Screens

No editor, form or new page layout is built (`docs/REQUIREMENTS.md` section 23). What is built draws existing things in another order: the menu and pages (TUP1), an own page with the existing blocks at `/my/<id>` (TUP3), own columns and fields read-only in existing lists and details (TUP6). Changing goes through the assistant (TAS6) until the mock-ups come. The list is in `autobuild/UI_DEFERRED.md`, "Part 47".

## 14. Feature keys (all start off)

| Key | Switches | Track |
| --- | --- | --- |
| `personal.layout` | own order and hiding | TUP5 declares, TUP1 uses |
| `personal.fields` | own fields | TUP5, TUP2 |
| `personal.pages` | own pages | TUP5, TUP3 |
| `personal.share` | showing own pages to colleagues and teams | TUP5, TUP4 |

## 15. Tracks

| Track | Name | Needs | Steps | Starts |
| --- | --- | --- | ---: | --- |
| TUP5 | The ground: whose rows, the answer, switches, the sweep | none | 9 | at once |
| TUP1 | Order and hiding | TUP5 | 9 | S01 to S04 at once (`--early`) |
| TUP2 | Own fields and their values | TUP5 | 10 | S01 and S02 at once (`--early`) |
| TUP3 | Own pages | TUP5, TAS10 | 7 | S01 at once (`--early`) |
| TUP6 | Own fields in one's lists and records | TUP1, TUP2 | 4 | |
| TUP4 | Showing an own page to colleagues and teams | TUP3 | 6 | |

45 steps; the first cut had 28 in three tracks. TUP1 to TUP3 keep their meaning.

**Why the early steps are safe.** TUP1 S01 to S04 are pure functions of `@erp/config`. TUP2 S01 and S02 are pure (types, labels, options, values by type). TUP3 S01 is the pure part of placing and limits. None needs a table, a feature key or a tool of another track.

**Files two tracks touch** get one line per entry: `packages/server/src/personal/parts.ts`, `packages/server/src/procedures/index.ts`, `packages/api-contract/src/contract/index.ts`, `tenant-tables.ts`, `packages/server/src/personal/makers.ts`, `packages/server/src/assistant/rules/personal.ts` (when TAS8 is in `main`; else the track that finds it there adds the rows of all). `packages/api-contract/src/contract/personal/` and the attack rows in `packages/server/test/personal/rows/` have one file per track. Everything else has one owner, named in the specs.

**For part 46** (its table "Needed from part 47"):

| It asked for | It gets |
| --- | --- |
| read and change the layer, undo or reset, no grant | `personal` of `config.resolved`; `personal.layout.change`, `.undo`, `.reset`; class `write`, `repeat: 'safe'` (`undo`: `once`) |
| own fields | `personal.fields.*`, `personal.values.set` (class `write`; `personal.fields.remove` `always`, as TAS6 Q46.123 says); `personal.values.get` is class `never` (D12); `isPersonalField(ctx, fieldId)` in `packages/server/src/personal/fields.ts`; own fields stand in `personal.fields`, beside `config.recordTypes` |
| own pages | `personal.pages.create({ title, root, commandId }) → { pageId }`, `.update` (renames too), `.remove`, `.list` |
| audit rows (needed **from** part 46) | a row TAS1 or TAS6 writes about a `personal.*` procedure names it in `detail.procedure`, so that `hiddenFromTenant` leaves the row out of the admin's log (section 19) |
| no change of `accessDigest` or `permissionsVersion` | holds |
| sharing | `personal.pages.share`, `.unshare`: class `always`; `personal.admin.reset`: `always` |

## 16. What the owner has to do

In `docs/HUMAN_TODO.md`, "Part 47": 12.TUP2-1, the privacy notice and the data-processing agreement name own fields, also as notes about a person who asks to be erased or told (before `personal.fields` is switched on for customers). Nothing else: no account, no key, no paid service.

## 17. Open points only the owner can settle

In `docs/OPEN_QUESTIONS.md` as C47-1 to C47-6, each with the default that is built: sharing an own field (no); showing an own page to named colleagues and teams (built, off); the assistant reading own values (no); filtering, sorting and exporting by own fields (no); own fields in the company's full export (yes); the 30 days between losing a record and losing one's notes on it (yes).

## 18. Decided by default (lines for `docs/DECISIONS.md`, written by the tracks)

D1 to D16 (D5 is there already), and: 30 days before anything lost is deleted; the limits of section 4; everything except the feature keys is on for a tenant that has the feature; the company's print-outs follow the company's order; no own start page (the owner named order, hiding, menu, fields and pages); a change on one device reaches the user's others through the change feed, else at the next start.

## 19. Corrections to other plans

- The plan of 22 December 2026 says 28 steps in three tracks and home chain B; it is 45 in six, home chain D (order 27).
- Part 46: TAS11 also gets a page through TUP3's `checkScreen`, the same function, so its test Q46.201 holds by construction. TAS6 must not offer to read own values (D12), and "put it back" is `personal.layout.undo`.
- **T12I** (`docs/design/part-12.md` 2.33): `privacy.eraseMember` calls `forgetPersonal`, `privacy.eraseRecord` calls `erasePersonalOnRecord`, and both kinds of the admin's person export carry the fixed sentence of section 7; the notes themselves come from the staff procedure of TUP2, because T12I's export runs as an admin of the tenant. The personal tables are not marked `person` in its list of tables. Whichever of T12I and TUP2 lands second joins them (Q47.211).
- **T12H**: when staff read the tenant's audit list under a grant, that reading asks with `reader: 'staff'` and has the hidden rows; a support sign-in as a member has not.
- **TAS1, TAS6, TAS8** (part 46): an audit row about a `personal.*` procedure (except the admin's reset, `share`, `unshare`) carries no procedure name, type or count that an admin can read: either it is written as `personal.changed`, or it names the procedure in `detail.procedure` (Q46.29 names no member yet), so that `hiddenFromTenant` leaves the whole row out. A total such as "saves without asking today" that an admin can read does not count them either. TAS6 or TUP2, whichever lands second, adds the canary's case.
- **T09A** (webhooks): the topics `personal.changed` and `personal.swept` are never registered with `defineWebhookEvent`; the check `personal-tables` refuses it.
- Any later part that copies tenant tables out (TINT, a reporting tool over the copy of TS9A) leaves the `personal_*` tables out; the check of section 3 fails otherwise.
