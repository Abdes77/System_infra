# Spec of track TUP3: own pages

Part 47 (`docs/design/part-47.md`, sections 4, 6, 9). A user keeps pages of their own, made of the existing blocks. Only they see them, always with their present rights.

Step ids are `TUP3S01` and so on; requirement ids `Q47.<n>`. Branch `claude/final-build-tup3`.
Needs: TUP5, TAS10 (`ScreenDoc`, `checkScreen`, `trimScreen`, `AnswerScreen`; branch `claude/final-build-tas10`, nearly done). Step S01 can start before them (`--early`). It does not need TUP1; whichever of the two lands second joins them (Q47.306). Migration `4730` (tenant); 4730 to 4739 are this track's. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## What the owner wants (`docs/REQUIREMENTS.md` section 21, the lines that bind this track)

"An ordinary user can change their own app to display information in the order that is most relevant and remove what is not relevant to
them, change their own navigation, they can add fields if they want but only them will see them." A personal change never changes what a
colleague sees, and can only show less or arrange differently what the user's roles already allow; it never widens access.

## Where the track starts

- From TAS10, in `packages/server/src/assistant/screens.ts`: `checkScreen(ctx, input): { screen: ScreenDoc } | { issues }` judges a screen for the person of `ctx` and gives new ids;
  `trimScreen(ctx, screen, { dropText? }): Promise<{ screen: ScreenDoc | null; removed: number }>` cuts it to what they may see now. In `packages/api-contract/src/schemas/screen.ts`: `ScreenDoc = { format: 1; title; root: BlockNode }`,
  `SCREEN_BLOCKS` = `figure`, `chart`, `list`, `board`, `calendar`, `detail`, `text`, `tabs`; at most 12 blocks, depth 4, 32 kB, title 120. `AnswerScreen` (`packages/runtime/src/render/AnswerScreen.tsx`) draws one that neither saves nor acts.
  Its code wins over this page where they differ.
- TAS11 (part 46) calls `personal.pages.create({ title, root, commandId }) → { pageId }` from the browser when a user presses "keep as page", and needs rename, remove and list. TAS11 has no own table.
- Section 20: "It disapears but he should have the option to add as a page too"; only the user sees it unless they share it (TUP4).
- Pages of the app open at `/p/$pageId` (`apps/client/src/router.tsx`, loader in `page-data.ts`), settings pages are separate files loaded when opened.
- From TUP5: `personalCaller`, `PersonalUser`, `ownRows`, `markPersonal`, `PERSONAL_PARTS`, limits.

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

- **Q47.301 Table** `tenant.personal_pages` (4730): `(tenant_id, id)`, `user_id`, `title` ≤ 120, `screen` jsonb ≤ 32 kB, `position`, `version`, `command_id`, `created_at`, `updated_at`; unique `(tenant_id, user_id, command_id)`; index
  `(tenant_id, user_id, position)`. At most 30 a user.
- **Q47.302 Making and changing**, feature `personal.pages`, `packages/api-contract/src/contract/personal/pages.ts`: `personal.pages.create({ title, root, commandId }) → { pageId }`; `.update({ id, title?, root?, position?, expectedVersion })` →
  `{ version }` or `CONFLICT`; `.remove({ id })`; `.list()`. `root` goes through `checkScreen` with the caller's present rights; its issues are answered as `VALIDATION`. Pressed twice: one page.
- **Q47.303 Opening.** `personal.pages.get({ id })` → `{ title, screen, removed, version }`: `trimScreen` at each call; `screen` null when nothing of it is left. The stored page is not changed, so parts come back with the right.
  A title is the user's own text and stays.
- **Q47.304 No wider.** The page holds references and the user's texts, never record data; what its blocks show comes through the ordinary hooks with the user's own rights. A role's page cannot link to an own page.
- **Q47.305 The part `pages`** of `PERSONAL_PARTS`: `load` answers `{ id, title, position }` of each, never the screen (the start of the app stays small); `forget`. No `sweep`.
- **Q47.306 In the menu.** Own pages stand behind the role's menu in their order. TUP5's loader hands them to TUP1 as `own.pages` (Q47.16). With TUP1 in `main` `applyPersonalNav` draws them, and a user can place or hide them with `personal.layout.change`; without it a small function of S01 appends them.
- **Q47.307 The address** `/my/$pageId` in `apps/client`: a file loaded when opened, `personal.pages.get`, then `AnswerScreen`; the existing "not found" view for an unknown id or `screen` null. No other new view.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KUP10 rights of the moment | right, field or type taken away between saving and opening, 500 generated pages: 0 parts outside present rights; `personal.pages.get` ≤ 150 ms p95 | `node tools/kpi/personal.mjs --only KUP10 --gate` |
| Kept twice, killed | 1 page | `pnpm test packages/server/test/personal/pages.test.ts` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `personal.pages` on, a page kept from the assistant (TAS11) stands in the user's own menu and opens like any other. Nobody else sees it.

## Independent review

Reads: that nothing is answered without `trimScreen`; that a page cannot save, act or open what the user may not; attack cases 1, 2 and 13 of design section 9. It is a change to permissions (`docs/REQUIREMENTS.md` section 12): Fable, high, before the merge
(`autobuild/COORDINATION.md` section 13, point 1); if the account has no Fable left, Opus at high and a line in `autobuild/FABLE_OWED.md`.

## Frozen clauses changed

None beyond TUP5's.

## Owns

`packages/server/src/personal/pages.ts`, `packages/server/src/procedures/personal/pages.ts`, `packages/api-contract/src/contract/personal/pages.ts`, `packages/runtime/src/personal/pages.ts`, the route `/my/$pageId` with its file.

## Out of scope

An editor for pages. Forms, buttons and actions on own pages. Own fields on own pages (`checkScreen` accepts only the published configuration). An own start page. Sharing (TUP4).

## Decisions taken by default

- An own page only shows: a form or button on it would be a second way to save that nobody of the company designed.
- Titles are plain text, not a language map.

## Screens for later

Rename, order, remove, build a page by hand from the eight blocks. Rows in `autobuild/UI_DEFERRED.md`, "Part 47".

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TUP3S01 | Placing | build | the pure part: order, menu without TUP1 | sonnet, medium | opus, high | Q47.306 |
| TUP3S02 | Table and part | build | 4730, `load`, `forget` | opus, high | opus, high | Q47.301, Q47.305 |
| TUP3S03 | Making, changing, removing | build | procedures with `checkScreen`; matrix rows | opus, high | opus, high | Q47.302 |
| TUP3S04 | Opening | build | `get` with `trimScreen`, generated rights | opus, high | opus, high | Q47.303, Q47.304 |
| TUP3S05 | Address and menu | build | `/my/$pageId`, the menu | sonnet, medium | opus, high | Q47.306, Q47.307 |
| TUP3S06 | Whole path | test | e2e, KUP10 | sonnet, medium | opus, high | KPIs |
| TUP3S07 | Independent review, hardening, acceptance | accept | findings repaired with a case each; documents | opus, high | fable, high (arranged by the chain session) | all |
