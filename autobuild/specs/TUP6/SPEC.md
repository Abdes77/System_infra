# Spec of track TUP6: own fields in one's lists and records

Part 47 (`docs/design/part-47.md`, sections 5, 6). A user's own fields appear in their own lists and records, beside the company's.

Step ids are `TUP6S01` and so on; requirement ids `Q47.<n>`. Branch `claude/final-build-tup6`.
Needs: TUP1 (laying together), TUP2 (own fields, `usePersonalValues`). No migration (4750 to 4759 are reserved). This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## What the owner wants (`docs/REQUIREMENTS.md` section 21, the lines that bind this track)

"An ordinary user can change their own app to display information in the order that is most relevant and remove what is not relevant to
them, change their own navigation, they can add fields if they want but only them will see them." A personal change never changes what a
colleague sees, and can only show less or arrange differently what the user's roles already allow; it never widens access.

## Where the track starts

- `applyPersonalPage(page, layout, own)` (TUP1) puts own field ids into the lists `columns` of `list` and `fields` of `detail`, the unplaced ones at the end of the last section of `detail` (Q47.103). Nothing draws them yet: the blocks look a field up in
  `usePageScope().recordTypes` and leave out what they do not find.
- `usePersonalValues(typeId, recordIds)` (TUP2) asks only when the user has fields of the type.
- The blocks get data only through the hooks of `@erp/blocks` (`CLAUDE.md`); the runtime provides them (`BlockRuntimeContext`, `packages/blocks/src/hooks.ts`).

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

- **Q47.601 The hook.** `usePersonalFields(typeId, recordIds)` in `@erp/blocks`, given by the runtime: `{ fields, valueOf(recordId, fieldId) }`; empty without a request when there is nothing. In a preview, a shared page, an answer screen and a print it is
  empty.
- **Q47.602 Drawing.** `list` draws an own column and `detail` an own field with the same cell for its type as any other, read-only, with the catalog's mark "only you" as text for screen readers and sighted users alike. Own columns offer no sorting, no filter and no total, and
  are not in the CSV, the print or the query of the list.
- **Q47.603 Where they stand without a place.** As TUP1 lays them: at the end of the last section of a `detail`, in the order of `position`, unless hidden; in a `list` not until placed. So a new own field is seen at once on the record and does not fill lists.
- **Q47.604 Placing.** `personal.layout.change` accepts the caller's own field ids for `columns` and `fields` of a block of the same record type; another user's id or another type answers `unknown_id`. TUP5's loader gives `own.fields` from TUP2's part (Q47.16); this track proves it over the whole path and changes no server file.
- **Q47.605 No trace in the ordinary query.** A test holds the input of `records.list`, `records.totals`, `csv` and `print` for a page with own columns equal to that of the same page without.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KUP12 cost | a list of 50 rows with own columns: 1 request more; for a user without own fields: 0 | `pnpm test packages/runtime/test/personal-fields.test.tsx` |
| Accessibility | 0 axe violations on list and detail with own fields | `pnpm test:e2e`, the pages of the part |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

A user's own fields stand on the record and, where placed, as columns in their lists, marked "only you".

## Independent review

Reads: Q47.604, Q47.605, and that the hook is empty in shared pages, prints and previews. It is a change to permissions (`docs/REQUIREMENTS.md` section 12): Fable, high, before the merge
(`autobuild/COORDINATION.md` section 13, point 1); if the account has no Fable left, Opus at high and a line in `autobuild/FABLE_OWED.md`.

## Frozen clauses changed

None expected.

## Owns

`packages/blocks/src/personal/`, `packages/runtime/src/personal/fields.tsx`; additive lines in the blocks `list` and `detail`.

## Out of scope

Entering a value on the record (a form: waits for the mock-ups; until then the assistant writes it). Own fields in `form`, `board`, `calendar`, `chart`, `figure`.

## Decisions taken by default

- Shown on the record at once, in a list only when placed.
- The mark "only you" is always there, so that nobody types into an own field what colleagues should read.

## Screens for later

Entering and changing a value on the record; choosing own columns. Rows in `autobuild/UI_DEFERRED.md`, "Part 47".

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TUP6S01 | Hook; placing over the whole path | build | `usePersonalFields`, Q47.604 | opus, high | opus, high | Q47.601, Q47.604 |
| TUP6S02 | Drawing | build | `list`, `detail` | sonnet, medium | opus, high | Q47.602, Q47.603 |
| TUP6S03 | Proofs | test | KUP12, equal queries, axe, e2e with a colleague beside | sonnet, medium | opus, high | Q47.605, KPIs |
| TUP6S04 | Independent review, hardening, acceptance | accept | findings repaired with a case each; documents | opus, high | fable, high (arranged by the chain session) | all |
