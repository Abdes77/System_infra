# TUP1S05 · The table, the part, and the mark of the leaver taken off

## Outcome

A user's arrangement has a row of its own per target, behind both walls (tenant and user), is loaded with the app's configuration, forgotten with the person, restored with the workspace and told to nobody in an export. A member who came back and arranges something counts as back at once (finding TUP5-F6).

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json: report lines, `surface`, typecheck, lint, check, and the tests under "Done when". **You do not start `pnpm verify` and wait for none**: the track session starts one whole run for TUP1S05 and TUP1S06, detached, after the review of TUP1S06.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Run tests by naming their files, never a whole package. Start independent slow commands side by side in one call (test files of different packages; typecheck beside a test), at most two heavy ones at once. Never two at the same moment that create databases: `pnpm db:setup` and every `node tools/verify.mjs --only ..` do.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S05: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.104, Q47.107, Q47.110; docs/design/part-47.md section 4
- docs/HOWTO.md: "Add a part of the personal layer" and "Add a tenant table" (the instructions of this step)
- packages/db/src/personal.ts; packages/db/migrations/tenant/4700_personal_users.sql (the pattern)
- packages/server/src/personal/load.ts, forget.ts, parts.ts, parts/layout.ts (the stub you replace), batch.ts
- packages/server-admin/src/restore/versions.ts whole; packages/server-admin/test/restore/record-version.test.ts lines 240 to 345 and 745 to 800
- autobuild/FINDINGS.md, the line `- TUP5-F6`

## Owns

The files under "Every list" below, and: packages/server/src/personal/layouts.ts (new: every statement on the table), keep.ts (new, or an export of load.ts), load.ts (`keptIds` shared), parts/layout.ts; packages/db/src/personal.ts (`markPersonal` and its comment); packages/db/test/personal-layouts-table.test.ts, packages/server/test/personal/layout-part.test.ts (new), load.test.ts, sweep.test.ts, support.ts there; docs/DECISIONS.md (`- TUP1S05:` lines).

## Do not change

The `protect` list of this step in autobuild/plan.json. What else a step before this one made stays as it is; a mistake in it is a repair of at most a few lines, named in the report, or `STATUS: BLOCKED`. `ownRows`, `ownColumns`, makers.ts, caller.ts, parts.ts, forget.ts, sweep.ts. No other migration number than 4710; it only adds.

## Interfaces

**Table** (Q47.107), migration 4710: `tenant.personal_layouts`: `tenant_id`, `user_id` (uuid), `target` text (`navigation` or a page id), `layout` jsonb not null, `previous` jsonb null, `version` integer not null default 1, `updated_at` timestamptz not null default now(); primary key `(tenant_id, user_id, target)`; `select tenant_fn.protect('tenant.personal_layouts')`, no other policy. A comment as in 4700.

**Every list a new tenant table enters, as the code has them now** (`Lists entered:` in the report goes through them by number):

1. packages/db/migrations/tenant/4710_personal_layouts.sql
2. packages/db/src/tenant-tables.ts, `TENANT_TABLES`: `personal_layouts: { restore: 'restore' }`, beside `personal_users`
3. the same file, `UNEXPORTED_PERSONAL_TABLES`: add `'personal_layouts'`. **Decided: it is left out of the archive.** The design wants no one told how a colleague arranged their app, and C47-4 speaks of own fields only. tools/rehearse/restore.mjs reads this list, so it needs no change; `MEMBERS_OWN` in packages/server-admin/test/export-delete/export-delete.test.ts (line 91) does
4. packages/db/src/schema/tenant.ts, after `personalUsers`: `personalLayouts`
5. packages/db/test/tenant-rows.ts, the row factory, after `personal_users`
6. packages/db/test/client-role.extras.json (near line 307): `"SELECT, INSERT, UPDATE, DELETE on tenant.personal_layouts"`
7. packages/db/test/tenant-tables.test.ts: one more `restore` in the title and in `toHaveLength`, and the comment line above
8. packages/server-admin/test/restore/swap-support.ts, `VERSIONED` (in order of the alphabet), since `version` is a whole number outside the key
9. packages/server-admin/src/restore/versions.ts: `REMOVALS` `personal_layouts: 'personal.changed'`, and `HARMLESS_KEYS` with the reason: a change sends operations that are laid on the row as it is under its lock, never a version
10. packages/server-admin/test/restore/record-version.test.ts, `removable`, `seedRemovable`, `changeAndRemove`: the row is seeded at version 1, changed twice and removed **through layouts.ts** in `commitChange` with the action `personal.changed` and the object `{ kind: 'personal', id: <user id> }`; the loop `version = version + 2` leaves it out. The entry of a removal has the detail `{}` (design D11), so the last version is counted from the entries of that object: every change writes exactly one, thus never fewer entries than versions
11. packages/server/test/isolation/world.ts near line 1465: a row of `personal_layouts`
12. `MOVE_POLICIES` (packages/db/src/copy/policies.ts): not in the code yet. Look once more; when it is there, the kind is `whole`

**layouts.ts.** Each function takes the transaction and a `PersonalUser`; each writing one calls `markPersonal` as its **first** write, which locks the user's row, so that two requests of one user come one after the other and the limits are counted without a race.

- `readLayouts(tx, who)`: all targets; `lockLayout(tx, who, target)`: marks, then `{ layout, previous } | null`, `for update`.
- `writeLayout(tx, who, target, layout)`: the row's old `layout` becomes `previous` (null at the first change, which means the company's order), `version + 1`. A layout equal to the stored one writes nothing, so a request sent twice does not lose what undo goes back to. Then the limits of the user: more than `PERSONAL_LIMITS.layoutTargets` rows or `layoutBytes` bytes of all `layout` (JSON text, UTF-8; `previous` is not counted) throw the `ValidationError` of `@erp/db` with `{ path: 'target' | 'ops', code: 'too_large' }`; the transaction goes back.
- `swapLayout(tx, who, target)`: `layout` and `previous` change places; a null `previous` counts as `{}`; `version + 1`; null without a row.
- `dropLayouts(tx, who, target | null)`: marks first; deletes that row or all of the user: keys read `for update`, exactly those deleted, a different number throws, repeated until nothing is read; at the end the mark is off when no row is left. Answers how many went.

**The part** (parts/layout.ts, key `layout`, feature `personal.layout`, no `sweep`). **The code differs from the spec**: it stands in parts/layout.ts, not personal/layout.ts, and `load(tx, who, ctx, own)` gets no `config` and no `keep`. So `load` uses `ctx.config` (the user's resolved app) and the kept ids, for which `keptIds` of load.ts is shared, not written twice; `mustStay(config, kept)` of `@erp/config` makes the set. It answers by target each layout **cut by `reconcileLayout`**, without targets whose page is not in the user's app and without empty layouts. A stored layout that is not the shape is left out with a log line of tenant and target kind only, and never breaks the app's start. `forget`: one batch of at most 500 rows, `{ read, deleted }`.

**markPersonal** (TUP5-F6): the `do update set` takes `gone_since = null` too. The statement's end (`where` with `ownRows(..., 'mine')`), its parameters and its always being `do update` stay. The comment that says `gone_since` is never set is corrected. First write the two cases below and see them red (`Red before:` in the report quotes the failure). The case `personal_users two parts` of packages/db/test/personal-users-table.test.ts asserted the old rule and changes with this reason; `swept_at` is still kept.

Rule 14: personalBatch, `keptIds`, `mustStay`, `reconcileLayout` and the pattern of forget.ts are reused.

## Tests (titles `<name> <n>: ..`)

- packages/db/test/personal-layouts-table.test.ts, `table` 6: key; other tenant neither reads nor writes; no tenant set; a colleague's row untouched by a statement with `ownRows`; defaults; the migration runs twice through `db:migrate` without a change.
- packages/server/test/personal/layout-part.test.ts, `load` 6 (only one's own; cut to the app; a page of another role left out; a kept thing not hidden; a damaged row; nothing read without the mark), `store` 9 (first change; second; equal layout; swap; swap twice; swap at null; drop one; drop all takes the mark off; the first statement of each is the mark, by packages/server/test/support/statements.ts), `forget` 4 (all gone; batches; colleague kept; run twice), `limits` 4 (200 targets; the 201st; bytes; two at once end at the limit).
- `back 1`, `back 2` in packages/db/test/personal-users-table.test.ts (the first write takes `gone_since` off, for each part and for `on = false`; a colleague's stays); `back 1` in packages/server/test/personal/sweep.test.ts: removed and noted, back and arranges something, removed again: the 30 days begin anew.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/db/test/personal-layouts-table.test.ts 'table=6'` and `node autobuild/steps/tup1-checks.mjs cases packages/db/test/personal-users-table.test.ts 'back=2'` pass
- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/layout-part.test.ts 'load=6' 'store=9' 'forget=4' 'limits=4'` and `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/sweep.test.ts 'back=1'` pass
- `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/contract packages/server/test/isolation/client-role.test.ts packages/server/test/isolation/tables.test.ts packages/server/test/personal/load.test.ts packages/server/test/personal/forget.test.ts` passes
- `pnpm test packages/server-admin/test/restore/record-version.test.ts packages/server-admin/test/restore/swap.test.ts packages/server-admin/test/export-delete tools/checks/test/personal-tables.test.ts` passes
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `node autobuild/steps/tup1-checks.mjs surface TUP1S05` passes
- The report has `Rule 14:`, `Interfaces kept:`, `Red before:` and `Lists entered:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S05` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: `gone_since` left alone; the mark written after the rows; `ownRows` replaced by the tenant alone in one statement; the limit counted before the lock; `reconcileLayout` left out of `load`; the table taken out of `UNEXPORTED_PERSONAL_TABLES`; the entry of a removal not written.

Ask: does every statement on the table go by `ownRows` or `ownColumns`? Can a damaged row stop the app from opening? Does a restore bring the row back at a version no client saw before?

## Out of scope

- Procedures and audit of requests (TUP1S06), drawing (TUP1S07), own fields and pages.
