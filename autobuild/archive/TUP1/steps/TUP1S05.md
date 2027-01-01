# TUP1S05 · The table, the part, and the mark of the leaver taken off

## Outcome

A user's arrangement has a row of its own per target, behind both walls (tenant and user), is loaded with the app's configuration, forgotten with the person, restored with the workspace and told to nobody in an export. A member who came back and arranges something counts as back at once (finding TUP5-F6).

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json. **You do not start `pnpm verify` and wait for none**: GitHub runs everything once for TUP1S04 and TUP1S05, on the commit that closes TUP1S05, and the last gate of TUP1S06 asks for it. **This line wins** over "run `pnpm verify`" in CLAUDE.md, over builder rule 7 and reviewer rule 4 of autobuild/RULES.md, and over the line on `pnpm verify` in your prompt: that whole run stands in their place.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Name the test files, never a whole package, and put files of several packages into **one** `pnpm test` command. Beside it at most `pnpm typecheck` or `pnpm lint`. Never two at the same moment of these, for each prepares the databases: `pnpm test`, `tup1-checks.mjs cases`, `tools/kpi/personal.mjs`, `tools/verify.mjs --only ..`, `pnpm db:setup`.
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

The files under "Every list" below, and: packages/server/src/personal/layouts.ts (new: every statement on the table), keep.ts (new, or an export of load.ts), load.ts (`keptIds` shared; `keep` of the answer), parts/layout.ts; docs/contracts/configuration.md (the clause on `keep` in §5.14 alone) and tools/contract-frozen.json; packages/server-admin/src/lifecycle/export.ts (the two lines of "The company's export" and their comments); packages/server-admin/test/export-delete/{export-delete,personal-layer}.test.ts; packages/db/src/personal.ts (`markPersonal` and its comment); packages/db/test/personal-layouts-table.test.ts, packages/server/test/personal/layout-part.test.ts (new), load.test.ts, sweep.test.ts, support.ts there; docs/DECISIONS.md (`- TUP1S05:` lines).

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

**layouts.ts.** Each function takes the transaction and a `PersonalUser`. Each writing one **but the `forget` statement** calls `markPersonal` as its **first** write, which locks the user's row, so that two requests of one user come one after the other and the limits are counted without a race.

- `readLayouts(tx, who)`: all targets; `lockLayout(tx, who, target)`: marks, then `{ layout, previous } | null`, `for update`.
- `writeLayout(tx, who, target, layout)`: the row's old `layout` becomes `previous` (null at the first change, which means the company's order), `version + 1`. A layout equal to the stored one writes nothing, so a request sent twice does not lose what undo goes back to. Then the limits.
- `swapLayout(tx, who, target)`: `layout` and `previous` change places; a null `previous` counts as `{}`; `version + 1`; null without a row. The same check of the limits after it.
- **The limits of a user**, one function for both: more than `PERSONAL_LIMITS.layoutTargets` rows, or more than `layoutBytes` for **the sum over their rows of the larger of `layout` and `previous`** (JSON text, UTF-8), throws the `ValidationError` of `@erp/db` with `{ path: 'target' | 'ops', code: 'too_large' }`; the transaction goes back. So an undo can never pass the limit, what one start of the app loads is at most 64 kB, and what is stored at most twice that. A row never counts more after a change to a smaller layout, so somebody at the limit can always make it smaller.
- `dropLayouts(tx, who, target | null)`: marks; reads the keys `for update`; **always** sends one delete, of exactly those keys, also when there are none; a different number throws; always sends the statement that takes the mark off when no row is left. No repeating is needed, since the user's row is locked. So the same writing statements run whether or not there was an arrangement (TUP1S06a needs this). Answers how many went.
- The statement of `forget` deletes one batch and marks nobody: `forgetLast` holds the lock already. Marking here would take `gone_since` off in the middle of forgetting a leaver, or make a row in `personal_users` that nothing removes.

**The part** (parts/layout.ts, key `layout`, feature `personal.layout`, no `sweep`). **The code differs from the spec**: it stands in parts/layout.ts, not personal/layout.ts, and `load(tx, who, ctx, own)` gets no `config` and no `keep`. So the set and the cut use the `config` given to `loadPersonal(ctx, config)`, the app of this answer (`configForStage` may have made it narrower than `ctx.config`; load.test.ts passes one that is not `ctx.config`): hand the part a context whose `config` is that one. With it go the kept ids, for which `keptIds` of load.ts is shared, not written twice; `mustStay(config, kept)` of `@erp/config` makes the set, **once in an answer**. It answers by target each layout **cut by `reconcileLayout`**, without targets whose page is not in the user's app and without empty layouts. A stored layout that is not the shape is left out with a log line of tenant and target kind only, and never breaks the app's start. `forget`: one batch of at most 500 rows, `{ read, deleted }`.

**`keep` in the answer** becomes that whole set of `mustStay`, also for a user without an arrangement, as the design defines it (the ids that cannot be hidden): the marks of the admin, what holds them, and the required form fields as `<nodeId>#fields/<id>`. It held the admin's marks alone. The lines about `keep` in load.test.ts change with this reason, and so does the half sentence on `keep` in docs/contracts/configuration.md §5.14: record it as docs/HOWTO.md, "How to change a frozen contract", says (`pnpm contract:record`), and name it in the report so that the reviewer judges it. The comment in packages/api-contract is TUP1S06's.

**markPersonal** (TUP5-F6): the `do update set` takes `gone_since = null` too. The statement's end (`where` with `ownRows(..., 'mine')`), its parameters and its always being `do update` stay. The comment that says `gone_since` is never set is corrected. First write the two cases below and see them red (`Red before:` in the report quotes the failure). The case `personal_users two parts` of packages/db/test/personal-users-table.test.ts asserted the old rule and changes with this reason; `swept_at` is still kept.

Rule 14: personalBatch, `keptIds`, `mustStay`, `reconcileLayout` and the pattern of forget.ts are reused.

**The company's export** (found 31 December; to settle before this track lands). A member's change writes a row `personal` with their user id into the change feed (`feed: { subject: 'personal', userId }`), and packages/server-admin/src/lifecycle/export.ts leaves out the audit rows and events of the layer but not these. First the case `export feed 1` in packages/server-admin/test/export-delete/personal-layer.test.ts, seen red: a change through layouts.ts in `commitChange` with that feed leaves nothing of the member in the archive, while a `personal` row without a user (the workspace's setting) stays. Then take the `feed` line of `ABOUT_PERSONAL` and the `change_log` line of `ROWS_KEPT_OUT` **letter for letter** from `git show origin/claude/final-build-tup3-f:packages/server-admin/src/lifecycle/export.ts` (track TUP3 has the same two lines, so the branches join without a conflict), with its two comments as far as they fit this track. `EXPORT_RULE` stays 1. `Red before:` quotes this failure too.

## Tests (titles `<name> <n>: ..`)

- packages/db/test/personal-layouts-table.test.ts, `table` 6: key; other tenant neither reads nor writes; no tenant set; a colleague's row untouched by a statement with `ownRows`; defaults; the migration runs twice through `db:migrate` without a change.
- packages/server/test/personal/layout-part.test.ts:
  - `load` 6: only one's own; cut to the app; a page of another role left out; a kept thing not hidden, and `keep` is the whole set; a damaged row; nothing read of the table without the mark.
  - `cost` 3 (counted, by packages/server/test/support/statements.ts and by calls): without an arrangement no more statements than before this step, no `reconcileLayout`, one `mustStay`; with twenty targets one statement on the table, one `mustStay`, one `reconcileLayout` each; the parts switched off do none of it.
  - `store` 9: first change; second; an equal layout writes nothing; swap, and swap again; swap at null; drop one; drop all takes the mark off; drop with and without an arrangement sends the same writing statements; the first write of each function is the mark.
  - `forget` 6: all gone; batches; a colleague's kept; run twice; `gone_since` is the same after one batch; no row of `personal_users` appears for somebody who had none.
  - `limits` 7: 200 targets; the 201st; bytes; two requests at once end at the limit; a large `previous` is counted, so no undo passes it; 60 kB on one page, then a small layout there, then 60 kB on another page: the last is refused; at the limit a smaller layout is accepted.
- `back 1`, `back 2` in packages/db/test/personal-users-table.test.ts (the first write takes `gone_since` off, for each part and for `on = false`; a colleague's stays); `back 1` in packages/server/test/personal/sweep.test.ts: removed and noted, back and arranges something, removed again: the 30 days begin anew.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/db/test/personal-layouts-table.test.ts 'table=6'` and `node autobuild/steps/tup1-checks.mjs cases packages/db/test/personal-users-table.test.ts 'back=2'` pass
- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/layout-part.test.ts 'load=6' 'cost=3' 'store=9' 'forget=6' 'limits=7'` and `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/sweep.test.ts 'back=1'` pass
- `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/contract packages/server/test/isolation/client-role.test.ts packages/server/test/isolation/tables.test.ts packages/server/test/personal/load.test.ts packages/server/test/personal/forget.test.ts` passes
- `pnpm test packages/server-admin/test/restore/record-version.test.ts packages/server-admin/test/restore/swap.test.ts packages/server-admin/test/export-delete tools/checks/test/personal-tables.test.ts` passes
- `node autobuild/steps/tup1-checks.mjs cases packages/server-admin/test/export-delete/personal-layer.test.ts 'export feed=1'` passes
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `node autobuild/steps/tup1-checks.mjs surface TUP1S05` passes
- The report has `Rule 14:`, `Interfaces kept:`, `Red before:`, `Lists entered:` and `KUP4 first half:` (one reading of `node tools/kpi/personal.mjs --only KUP4`, alone; it stood at 2.4 of 3 ms. Above 3 ms: make `load` cheaper here, by what `cost` counts; do not hand it on)

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S05` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: `gone_since` left alone; the mark written after the rows; `ownRows` replaced by the tenant alone in one statement; the limit counted before the lock, or without `previous`; `forget` that marks; the `change_log` line of the export taken out; no delete sent for an empty list of keys; `reconcileLayout` left out of `load`; the table taken out of `UNEXPORTED_PERSONAL_TABLES`; the entry of a removal not written.

Ask: does every statement on the table go by `ownRows` or `ownColumns`? Can a damaged row stop the app from opening? Does a restore bring the row back at a version no client saw before?

## Out of scope

- Procedures and audit of requests (TUP1S06), drawing (TUP1S07), own fields and pages.
