# TUP1S06 · The procedures, and the admin's reset

## Outcome

A user changes, undoes and resets their own arrangement by operations; an admin puts a member's back without learning whether there was one. No input can reach somebody else's.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json: report lines, `surface`, typecheck, lint, check, and the tests under "Done when". **You do not start `pnpm verify` and wait for none**: after your reviewer has finished, the track session starts the one whole run for TUP1S05 and TUP1S06, detached (`tup1-checks.mjs verify TUP1S06`, which writes autobuild/reports/TUP1S06.verify.md); the gate reads that file. Then nothing may change in the tree until it is over.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Run tests by naming their files, never a whole package. Start independent slow commands side by side in one call (test files of different packages; typecheck beside a test), at most two heavy ones at once. Never two at the same moment that create databases: `pnpm db:setup` and every `node tools/verify.mjs --only ..` do.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S06: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.105, Q47.108, Q47.109; docs/design/part-47.md section 9 and in section 11 the table of the assistant's classes
- packages/server/src/personal/layouts.ts and parts/layout.ts (TUP1S05), load.ts (`loadOwn`), makers.ts, caller.ts
- packages/api-contract/src/contract/intake/ and packages/server/src/procedures/intake/ (a nested group), packages/api-contract/src/meta.ts, packages/api-contract/src/schemas/personal.ts
- packages/server/src/auth/members.ts near line 364 (`tenantMember`); packages/server/test/personal/rows/types.ts, matrix.test.ts, support.ts
- packages/server/test/isolation-inputs/comments.ts and api-keys.ts (form of an inputs file); packages/server/src/assistant/rules/people.ts and rules/index.ts; tools/checks/assistant-actions.mjs

## Owns

- packages/api-contract/src/contract/personal/{index,layout,admin}.ts (new), one import and one entry in contract/index.ts; schemas/personal.ts (shapes)
- packages/server/src/procedures/personal/{index,layout,admin}.ts (new), one import and one entry in procedures/index.ts; packages/server/src/personal/layout-change.ts (new), layouts.ts; makers.ts (**its head table and comment only**)
- packages/server/src/assistant/rules/personal.ts (new), rules/index.ts, card.ts beside that folder (`IDS_SHOWN` alone), packages/server/src/assistant/locales/en.json, packages/i18n/locales/ (texts)
- packages/server/test/personal/rows/TUP1.ts, layout.test.ts, admin-reset.test.ts (new), packages/server/test/isolation-inputs/personal.ts (new), packages/server/test/assistant/rules.test.ts (the list of class `write`)
- tools/checks/personal-tables.mjs (`MAKER_IMPORTERS.resetUser`), tools/checks/assistant-actions.mjs (`WRITE_ROWS`), tools/checks/test/personal-tables.test.ts; docs/ARCHITECTURE.md (rows of section 10, the maker table), docs/HOWTO.md (the list of class `write`), docs/DECISIONS.md (`- TUP1S06:` lines)

## Do not change

The `protect` list of this step in autobuild/plan.json. What else a step before this one made stays as it is; a mistake in it is a repair of at most a few lines, named in the report, or `STATUS: BLOCKED`. matrix.test.ts loads the folder rows/ and is not edited. Lists several tracks add to get single lines, in the order of the key: another track adds `personal.pages` at the same time.

## Interfaces

- **Contract**: `procedure({ feature: 'personal.layout', scope: 'tenant', effect: 'change' })`, none `publicApi`. `personal.layout.change({ target, ops })` (1 to 50 operations), `.undo({ target })`, `.reset({ target: target | null })`; all answer `{ layout }`, cut to the present app. `personal.admin.reset({ userId })` with the grant `manageMembers`; answers `{ ok: true }`. `target` is `'navigation'` or a page id; `ops` is the union `PersonalOp` of `@erp/config`, held equal to it by a type test. Texts of ids are at most 200 characters.
- **First line of each handler**: `const who = await personalCaller(context, 'change', 'layout')`. No input names the user, but for `admin.reset`.
- **change**, in one `commitChange`: the base is `context.config` **of this request**; a page not in it is `NOT_FOUND`, whether it exists for others or not (attack 1). `lockLayout`, `loadOwn(tx, who, ctx)`, `mustStay`, `applyPersonalOps`, `writeLayout`. An `issue` is `VALIDATION` with `issues: [{ path: 'ops', code: <issue> }]`, no id in it; limits likewise.
- **undo**: `swapLayout`; without a row it answers `{ layout: {} }` and writes nothing, also no audit row (look before the change is opened; under the lock look again). **reset**: `dropLayouts` for the target or, with null, for all; answers `{ layout: {} }`. A page that has left the user's app can still be reset, never changed.
- **What a change leaves behind** (design D11): action `personal.changed`, object `{ kind: 'personal', id: <user id> }`, detail `{}`, event topic `personal.changed`, payload `{ userId }`, `feed: { subject: 'personal', userId }`. Nothing of target, operations or number in it, in a log line or an error.
- **admin.reset**: the caller first, then the member by `tenantMember(ctx.tenant.id, userId)`. An id that is no member (unknown, another tenant's, malformed as far as the schema lets it) answers `{ ok: true }` and writes nothing. For a member `resetUser(ctx, userId)` makes the user and `dropLayouts(tx, target, null)` runs; **the audit row `personal.reset`** (object the user, detail `{}`) **and the event are written whether or not there was an arrangement**, so neither answer nor log tells. Fields and pages stay. A member in `off_for` can be reset too. `resetUser` gets its one importer: the line in `MAKER_IMPORTERS`, in the head table of makers.ts and in the table of docs/ARCHITECTURE.md.
- **Matrix rows** rows/TUP1.ts, one per procedure. The attacker's own right answer differs from a wrong id's (page ids come from one template): `differs.colleague` and `differs.otherTenant` with a reason, `holds` true only when the answer holds nothing of the owner's and the owner's rows are unchanged; `admin.reset` has `changesOwner: true` for the colleague with the grant; the other tenant gets `{ ok: true }` as for a wrong id.
- **K1**: isolation-inputs/personal.ts names an input, the swapped ids and the `valid` statuses for the four; `contract.test.ts` compares docs/ARCHITECTURE.md section 10, which needs the rows `personal.layout` and `personal.admin`. (The spec names neither; the code needs both.)
- **Assistant** (the registry is in the code): `defineRules('personal', ..)` with `layout.change` and `layout.reset` class `write` (`repeat: 'safe'`), `layout.undo` `write` (`'once'`), `admin.reset` class `always` with the id a member. Each `write` row also enters `WRITE_ROWS`, docs/HOWTO.md and the list in rules.test.ts. Ids inside `ops` and the target take an id kind that exists or stand in `IDS_SHOWN` with a reason. Texts under `assistant.actions` and `assistant.card` in both catalogs, then `pnpm i18n:test-language`. Never name `personal.share` (C47-6).
- Rule 14: `tenantMember`, `loadOwn`, the store of TUP1S05, `mustStay`.

## Tests (titles `<name> <n>: ..`; through the real request path of support.ts)

- layout.test.ts: `change` 8 (menu; page; second change; same request twice keeps undo; unknown page and page of another role alike; issues without ids; own ids of `loadOwn`; 51 operations), `undo` 5, `reset` 4, `race` 2 (two changes of one user at once both stand; a change beside a forgetting leaves no row that nothing leads to), `attack` 7: **1** the page of another tenant and of another role; **2** an operation, and a stored layout, that would bring in what the role hides; **4** two members in one process, warm, each gets only their own, and `accessDigest`, `permissionsVersion` and `configVersion` are the same before and after; **5** a preview is refused, in a support session too; **7** an id of another container and a hidden thing that must stay; **13** a member of two workspaces; **16** the event, its feed row and the webhooks hold no target.
- admin-reset.test.ts: `admin reset` 7: with and without an arrangement the same answer, audit rows and number of statements that write; not a member; another tenant's id; without the grant; fields and pages stay; a member in `off_for`; the admin's own is untouched.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/layout.test.ts 'change=8' 'undo=5' 'reset=4' 'attack=7' 'race=2'` and `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/admin-reset.test.ts 'admin reset=7'` pass
- `pnpm test packages/server/test/personal/matrix.test.ts packages/server/test/personal/audit-quiet.test.ts packages/server/test/personal/makers.test.ts packages/server/test/personal/layout-part.test.ts packages/api-contract` passes
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts packages/server/test/assistant/rules.test.ts packages/server/test/assistant/texts.test.ts packages/i18n/test/i18n.test.ts tools/checks/test/personal-tables.test.ts` passes
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `node autobuild/steps/tup1-checks.mjs surface TUP1S06` passes
- The report has `Rule 14:`, `Interfaces kept:` and `Attack rows:` (attack 1, 2, 4, 5, 7, 13, 16: the case that covers each)

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S06` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: the base taken from the published configuration in place of `context.config`; `personalCaller` as the second line; an id in an issue; `NOT_FOUND` for a non-member in `admin.reset`; the audit row only when something was deleted; the target in the event; `effect: 'read'` on undo; a `holds` that is always true.

Ask: by which input does a request name another user? Can an admin tell from time, answer, audit, feed or statements whether a member had arranged anything? Do two requests at once lose one?

## Out of scope

- The runtime and the client (TUP1S07); a screen; the assistant's offering of these actions beyond its rows; `change` of anything but order and hiding.
