# Spec of track TUP1: order and hiding over the role's app

Part 47 (`docs/design/part-47.md`, sections 3, 5, 6, 9). Each user puts the menu and the contents of pages in their own order and hides what they do not need. For that user only.

Step ids are `TUP1S01` and so on; requirement ids `Q47.<n>`. Branch `claude/final-build-tup1`.
Needs: TUP5. Steps S01 to S04 are pure functions and can start before TUP5 is in `main` (`--early`). Migration `4710` (tenant); 4710 to 4719 are this track's. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## What the owner wants (`docs/REQUIREMENTS.md` section 21, the lines that bind this track)

"An ordinary user can change their own app to display information in the order that is most relevant and remove what is not relevant to
them, change their own navigation, they can add fields if they want but only them will see them." A personal change never changes what a
colleague sees, and can only show less or arrange differently what the user's roles already allow; it never widens access.

## Where the track starts

- `ResolvedConfig` (`packages/config/src/contract.ts`): `navigation: ResolvedNavItem[]` (`{ id, key, label, icon?, pageId?, children }`), `pages: ResolvedPage[]` with
  `root: BlockNode` (`{ id, type, v, settings, on?, visibleWhen?, children?, slots? }`; ids unique in a page). Already cut to the user's roles by `resolveConfig`.
- Lists inside settings: `list` `columns: { field }[]`; `detail` and `form` `sections: { title?, fields: string[] }[]`; `board` `cardFieldIds`; `tabs` `tabs: { id, label }[]`.
  A `field` can also be a system field's name.
- Drawing: `toNavItems` (`packages/runtime/src/nav/toNav.ts`) in `RuntimeShell.tsx`; `PageView` (`packages/runtime/src/render/PageView.tsx`) draws `page.root` by `BlockTree`.
  `DrawerHost.tsx` and `ModalHost.tsx` draw `page.root` themselves.
  `openablePages(config)` (`render/reach.ts`) decides which pages open, from navigation, home page and actions.
- From TUP5: `personalCaller`, `PersonalUser`, `ownRows`, `markPersonal`, `PERSONAL_PARTS`, `loadOwn` and the `own` handed to `load`, the answer's `personal.layouts` and `keep`, the settings, limits.
- `moveBlock` and `moveOps` of `packages/builder` change the draft of everybody's app and are not used. The device copy keeps the answer of `config.resolved` whole, so the
  layer is there at a warm start.

The types (design section 5), word for word:

```ts
export interface PersonalOrder { order: string[]; hidden: string[] }
/** Key: `root` or a nav item id for the menu; `<nodeId>/<slot>` (`children` or a slot's name) or `<nodeId>#<list>` for a page. */
export type PersonalLayout = Record<string, PersonalOrder>;
// PersonalOwn: { fields: { id; typeId }[]; pages: { id }[] }, from ./own.ts (TUP5; until it is there, written by S01 word for word)
export type PersonalBase = { nav: readonly ResolvedNavItem[] } | { page: ResolvedPage };
export type PersonalOp =
  | { op: 'hide'; container: string; id: string }
  | { op: 'show'; container: string; id: string }
  | { op: 'place'; container: string; id: string; after: string | null };
```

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
- The gates are those of `autobuild/COORDINATION.md` section 7. The whole run is shared by the steps of a group and got by the track session (`autobuild/steps/TRACK_SESSION.md`; board orders 159 and 1031), so no builder report carries `Verify: exit 0`.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q47.101 The lists.** `packages/config/src/personal/lists.ts`: `PERSONAL_LISTS`, a closed table: `list` `columns`, `detail` and `form` `fields` (all fields of all sections, one list), `board`
  `cardFieldIds`, `tabs` `tabs`; for each how its ids are read and put back, and its least and largest number (`list` 1 to 30 columns, a section 1 to 60 fields). A test in `packages/blocks` holds every block of the standard registry to an entry or a line why not.
- **Q47.102 Laying together.** `applyPersonalNav(items, layout, own)`, `applyPersonalPage(page, layout, own)`: per container (1) the ids of `order` that exist, in the user's order;
  (2) every other id behind its nearest placed predecessor of the role's order, else first; (3) without those in `hidden`. A menu group left with nothing is left out. An empty
  layout returns the input object itself. Never throws; at most one pass over the tree, no recursion.
- **Q47.111 Fields in sections.** Sections have no id, and an admin's new section or a role that hides one shifts their numbers. So nothing names a section: the block has one order and one `hidden` for all its fields, and each section sorts the fields
  it holds by it. `place` puts a field of the app behind another of its own section, else `not_here`; with `after: null` first in its own section. An own field belongs to no section: behind a field it stands in that field's section, with
  `after: null` first in the last section. A section left without a visible field is left out, never the last one.
- **Q47.103 What it can add.** Only `own.pages` to the menu (each once; without a place at the end, in their order) and `own.fields` of the block's own record type to the lists `columns`,
  `fields` of `detail`: placed ones where the layout says (in the section of the field they stand behind); unplaced ones at the end of the last section of `detail`, in the order of `own.fields`, and nowhere in a `list`. `hide` and `place` accept them in both. Never past the
  block's largest number: what does not fit is left out when drawn, and `place` answers `too_large`. Nothing else in the result was not in the input. `own` comes from TUP5's loader (Q47.16); this track's tests give it by hand.
- **Q47.104 Cutting.** `reconcileLayout(base, layout, own, keep)`: drops containers and ids not in the user's present app and not their own, and hidden marks of what must stay. Applied on the server
  before the answer.
- **Q47.105 Changing.** `applyPersonalOps(base, layout, ops, own, keep)` → the new layout or `{ issue }`: `unknown_id` (not in the user's app now, whether it exists for others or not), `not_here`
  (not a member of that container), `must_stay`, `too_large`. The first `place` in a container writes its whole order. Ids gone from the app are kept until the layout passes half of
  its limit, then cut. The same operations twice give the same layout.
- **Q47.106 What must stay.** Ids of the tenant's `keepVisible` with everything that holds them; in a `form`, a field that is required and has no default; the last visible tab, list column and field of a block (its settings would no longer pass its own schema, and it would not be drawn).
- **Q47.107 Table** `tenant.personal_layouts` (4710): `(tenant_id, user_id, target)`, `target` text (`navigation` or a page id), `layout` jsonb, `previous` jsonb null, `version`, `updated_at`. At most 200 targets and 64 kB a user.
- **Q47.108 Procedures**, feature `personal.layout`, `packages/api-contract/src/contract/personal/layout.ts`: `personal.layout.change({ target, ops })` (1 to 50 operations, the row locked, judged
  against `ctx.config` of this request), `.undo({ target })` (swaps `layout` and `previous`), `.reset({ target | null })`. All answer `{ layout }` reconciled.
- **Q47.109 The admin's reset.** `personal.admin.reset({ userId })`, grant `manageMembers`: removes the user's arrangement, never fields or pages; answers `{ ok: true }` whether or not there was
  one; audit action `personal.reset`, object the user. An id that is no member of the tenant answers the same as an unknown one.
- **Q47.110 In force.** The part `layout` of `PERSONAL_PARTS` (`load`, `forget`; no `sweep`). The runtime draws the menu, and pages on all three ways (page, drawer, modal) through one helper `personalRoot(page)`, by Q47.102; `openablePages`, print, reports and actions still get
  `config`. After a change the client puts the answered layout into its kept `['config']`; the subject `personal` of the change feed makes the user's other browsers read `config` anew.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KUP1 never wider | 10,000 generated apps, roles, layers: 0 members in the result that were not in the role's app or the user's own; every block of the result passes its own settings schema; 0 exceptions, hostile layouts included | `pnpm test packages/config/test/personal-never-widens.test.ts` |
| KUP9 follows the admin | 5,000 generated pairs before and after a change: every new thing visible, nothing hidden back on screen, the user's relative order kept; with sections added, removed and emptied by a role | `pnpm test packages/config/test/personal-follows.test.ts` |
| KUP4 cost, second half | largest layer: `config.resolved` ≤ 15 ms more at p95; shell ≤ 2 kB gzip more; K3, K5, K6 at their gates | `node tools/kpi/personal.mjs --only KUP4 --gate`; `pnpm bundle:report`; `pnpm kpi:k3`, `k5`, `k6` |
| KUP5 drawing | 2,000 blocks and the menu ≤ 10 ms p95 | `… --only KUP5 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `personal.layout` on, and until the mock-ups come by asking the assistant (TAS6), a user can put menu, page parts, columns, fields and tabs in their own order, hide them, undo it and put it back. Colleagues see no difference. What the admin adds later still appears.

## Independent review

Reads: Q47.103 to Q47.106 as an attacker who writes the layout; that no access decision and no server lookup of a page uses the layer; attack cases 2, 4, 5, 7 of design section 9. It is a change to permissions (`docs/REQUIREMENTS.md` section 12): Fable, high, before the merge
(`autobuild/COORDINATION.md` section 13, point 1); if the account has no Fable left, Opus at high and a line in `autobuild/FABLE_OWED.md`.

## Frozen clauses changed

None beyond TUP5's.

## Owns

`packages/config/src/personal/`, `packages/server/src/personal/layout.ts`, `packages/server/src/procedures/personal/layout.ts`, `packages/api-contract/src/contract/personal/layout.ts`, `packages/runtime/src/personal/` (`usePersonal.ts`), one line each in `RuntimeShell.tsx`, `PageView.tsx`, `DrawerHost.tsx` and `ModalHost.tsx`.

## Out of scope

Moving a block into another container; changing a block's settings, title or filter; an own start page; own fields and pages themselves (TUP2, TUP3, TUP6); the editor.

## Decisions taken by default

- Things move only among their brothers (design D4).
- A hidden page still opens by its address: hiding is comfort, the role protects (D15).
- Print, PDF and reports follow the company's order.

## Screens for later

"Arrange" on the menu and on a page: hide, move, show what is hidden, undo, back to the company's; `@dnd-kit/sortable` (MIT) with keyboard moves. An admin's button "put back this person's arrangement". Rows in `autobuild/UI_DEFERRED.md`, "Part 47".

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TUP1S01 | The lists of blocks | build | `PERSONAL_LISTS`, the test over the registry | opus, high | opus, high | Q47.101 |
| TUP1S02 | Laying together | build | `applyPersonalNav`, `applyPersonalPage` | opus, high | opus, high | Q47.102, Q47.103, Q47.111 |
| TUP1S03 | Changing and cutting | build | `applyPersonalOps`, `reconcileLayout`, what must stay | opus, high | opus, high | Q47.104 to Q47.106 |
| TUP1S04 | Generated proofs | test | KUP1, KUP9 | opus, high | opus, high | KPIs |
| TUP1S05 | Table and part | build | 4710, `load`, `forget` | opus, high | opus, high | Q47.107, Q47.110 |
| TUP1S06 | Procedures | build | change, undo, reset, admin's reset; matrix rows | opus, high | opus, high | Q47.108, Q47.109 |
| TUP1S07 | Drawing it | build | runtime, feed subject, a second browser | opus, high | opus, high | Q47.110 |
| TUP1S08 | Whole path and cost | test | e2e with two users of one role, a drawer; KUP4, KUP5 | sonnet, medium | opus, high | KPIs |
| TUP1S09 | Independent review, hardening, acceptance | accept | findings repaired with a case each; documents | opus, high | fable, high (arranged by the chain session) | all |
