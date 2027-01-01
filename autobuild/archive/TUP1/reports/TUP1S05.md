STATUS: DONE

A user's arrangement has a row of its own per target (`tenant.personal_layouts`, migration 4710), is loaded with `config.resolved` and cut to the app of the answer, is forgotten with the person, restored with the workspace and left out of the workspace's archive. The first write of somebody who was noted as gone takes the note off (TUP5-F6). Every statement on the table stands in `packages/server/src/personal/layouts.ts`; the set of what must stay is made in `packages/server/src/personal/keep.ts`.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/db/test/personal-layouts-table.test.ts 'table=6'`: `tup1 cases: 6 cases of packages/db/test/personal-layouts-table.test.ts passed; table=6`
- `node autobuild/steps/tup1-checks.mjs cases packages/db/test/personal-users-table.test.ts 'back=2'`: `tup1 cases: 16 cases of packages/db/test/personal-users-table.test.ts passed; back=2`
- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/layout-part.test.ts 'load=6' 'cost=3' 'store=9' 'forget=6' 'limits=7'`: `tup1 cases: 31 cases of packages/server/test/personal/layout-part.test.ts passed; load=6, cost=3, store=9, forget=6, limits=7`
- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/sweep.test.ts 'back=1'`: `tup1 cases: 38 cases of packages/server/test/personal/sweep.test.ts passed; back=1`
- `node autobuild/steps/tup1-checks.mjs cases packages/server-admin/test/export-delete/personal-layer.test.ts 'export feed=1'`: `tup1 cases: 3 cases of packages/server-admin/test/export-delete/personal-layer.test.ts passed; export feed=1`
- The first `pnpm test` command of the brief, with layout-part.test.ts added: `Test Files 13 passed (13)`, `Tests 2293 passed (2293)`
- The second `pnpm test` command of the brief, with sweep, personal-users-table and personal-layouts-table added: `Test Files 12 passed (12)`, `Tests 189 passed (189)`
- At the end, on the final code, both lists once more in one command, with all of packages/server/test/personal, all of packages/server-admin/test/restore, packages/db/test/personal.test.ts and the two logs/quiet.test.ts: `Test Files 67 passed (67)`, `Tests 2857 passed (2857)`
- `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok in 0.4 s` (from the cache of a full run of 77.9 s just before, 64 of 64 tasks)
- `node tools/verify.mjs --only lint`: `verify: pnpm lint ok in 18.1 s`
- `node tools/verify.mjs --only check`: `verify: pnpm check ok in 100.7 s`, `frozen` and `personal-tables` among them
- `node autobuild/steps/tup1-checks.mjs surface TUP1S05`: `tup1 surface: 30 path(s) changed by TUP1S05, none it must not touch; no test loosened, no new environment read` (run before this report was written)
- `pnpm verify` was not run, as the brief says.

Rule 14: nothing generic is implemented, so no package was searched for. Reused: `personalBatch` (through forget.ts, unchanged), `keptIds` (moved from load.ts to keep.ts, one copy), `mustStay`, `reconcileLayout` and `PERSONAL_LIMITS` of `@erp/config`, the pattern of forget.ts, and `personalSchema` of `@erp/api-contract`, whose member `layouts` judges whether a stored row is a layout.

Interfaces kept: `ownRows`, `ownColumns`, makers.ts, caller.ts, parts.ts, forget.ts and sweep.ts are unchanged; `markPersonal` keeps its signature, its parameters, its closing `where` and is always `do update`; `loadPersonal` and `loadOwn` keep their signatures. New for TUP1S06: `readLayouts`, `lockLayout`, `writeLayout`, `swapLayout` (answers the layout that stands now, or null), `dropLayouts` (answers how many went), `forgetLayouts`, `layoutOf` and `NAVIGATION` of layouts.ts; `stayingIds(ctx)` of keep.ts, the set for `ctx.config`.

Red before: with the table there and the two sources as they were: `back 1` (users table) `AssertionError: main layout true: expected { has_layout: true, …(4) } to match object { gone: false, swept: true, …(1) }`; `back 2` `"gone": false` expected, `"gone": true` received; `back 1` (sweep) `AssertionError: expected '2026-06-15T12:00:00.000Z' to be null`; `export feed 1` `AssertionError: expected [ 'mine', 'row' ] to deeply equal []`, that is the member's id and the id of the feed's row stood in the archive.

Lists entered: 1 migration 4710; 2 `TENANT_TABLES` `restore`; 3 `UNEXPORTED_PERSONAL_TABLES` and `MEMBERS_OWN` of export-delete.test.ts; 4 `personalLayouts` in schema/tenant.ts; 5 tenant-rows.ts; 6 client-role.extras.json; 7 tenant-tables.test.ts, 67 `restore`; 8 `VERSIONED`; 9 `REMOVALS` and `HARMLESS_KEYS`; 10 record-version.test.ts (seeded at 1, changed twice and removed through layouts.ts, back at 4); 11 isolation/world.ts, a row whose layout holds the sentinel; 12 `MOVE_POLICIES` looked for again, `packages/db/src/copy` does not exist, so no entry.

KUP4 first half: 2.2 ms of 3 ms (`config.resolved` p95 15.4 ms off, 17.6 ms on, 2000 calls each in turn; 20 statements off, 28 on, as before); target met, one reading, run alone.

## For the reviewer: the frozen contract

`docs/contracts/configuration.md`, the clause on `keep` in §5.14 alone. It named the ids of the setting `keep_visible` in the answer's `config`; it names every id of that `config` the user cannot hide now, also for a user who arranged nothing (`mustStay`). Recorded with `pnpm contract:record` (tools/contract-frozen.json) and a CONTRACT line in docs/DECISIONS.md that names `autobuild/reports/TUP1S05.review.md` as its review, so that report must name the file by this full path.

## Existing tests changed

- packages/db/test/personal-users-table.test.ts, `personal_users two parts`: it asserted that a mark leaves `gone_since`, the rule TUP5-F6 found wrong. `swept_at` is still asserted.
- packages/server/test/personal/load.test.ts: expectations of `keep` alone, which are the whole set now. In the read-only stage no form can be saved, so `keep` holds no field there; the case asserts that and compares all the rest as before.
- packages/server/test/personal/support.ts: `mark` goes through the new helper `ownChange`; it writes the same.

## Faults tried

Seventeen edits of layouts.ts and parts/layout.ts, each taken back: `ownRows` replaced by the tenant alone in each of nine statements; the mark after the rows; the limit counted before the lock; without `previous`; `forget` that marks; no delete for an empty list; an undo without the limits; an equal layout written; no `reconcileLayout`. Each turned at least one case of layout-part.test.ts red. Not tried: the entry of a removal left out, and the table taken out of `UNEXPORTED_PERSONAL_TABLES`.

Deviations:
- The part gets the configuration of the answer in its context (`loadPersonal` puts `config` there), and the set of what must stay is kept for that context object (`stayingIds`), because `load(tx, who, ctx, own)` has no other way to share it and parts.ts is frozen. It is made once in an answer and is gone with the request.
- "The parts switched off do none of it" is read so: with all parts off, or for a member in `off_for`, nothing at all is done. With `layout` alone off the table is not read and nothing is cut, but the answer still carries the whole `keep`, as the contract has no exception; that is the one `mustStay`. `cost 3` asserts both.
- The bytes of the limit are counted from the rows by `JSON.stringify`, as `applyPersonalOps` counts them, and not in SQL, whose text of a `jsonb` has a space behind each comma and colon.
- The two lines of the export are letter for letter those of TUP3, at the same places. One of the two comments differs in half a sentence (how people arranged the app, where TUP3 names the pages they made), so the join of the branches meets a conflict in that comment.
- docs/ARCHITECTURE.md ("The personal layer", "The answer") still says that `keep` holds the ids of `keepVisible`, and its line on `UNEXPORTED_PERSONAL_TABLES` names `personal_users` alone. The file is protected in this step; TUP1S06 owns it and should correct both.
- The line `- TUP5-F6` of autobuild/FINDINGS.md still says OPEN; the file is not this step's.

Skipped: none; the step has no live check.
