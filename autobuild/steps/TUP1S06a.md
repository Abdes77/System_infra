# TUP1S06a · The admin's reset of a member's arrangement

## Outcome

An admin puts a member's arrangement back to the company's. Neither the answer, nor the audit log, the event, or the statements that run tell whether there was one.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json. **You do not start `pnpm verify` and wait for none**: GitHub runs everything once for TUP1S06a and TUP1S07, on the commit that closes TUP1S07, and the last gate of TUP1S08 asks for it. `whole` in your gate is about TUP1S06; what it says is red is repaired by the reviewer of this step, with a case and an `Also changed:` line. **This line wins** over "run `pnpm verify`" in CLAUDE.md, over builder rule 7 and reviewer rule 4 of autobuild/RULES.md, and over the line on `pnpm verify` in your prompt: that whole run stands in their place.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Name the test files, never a whole package, and put files of several packages into **one** `pnpm test` command. Beside it at most `pnpm typecheck` or `pnpm lint`. Never two at the same moment of these, for each prepares the databases: `pnpm test`, `tup1-checks.mjs cases`, `tools/kpi/personal.mjs`, `tools/verify.mjs --only ..`, `pnpm db:setup`.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S06a: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.109; docs/design/part-47.md section 9 (rows 1, 3, 16) and decision D11
- packages/server/src/personal/makers.ts whole (its head table), layouts.ts (`dropLayouts`), caller.ts; tools/checks/personal-tables.mjs (`MAKER_IMPORTERS`)
- packages/server/src/procedures/personal/layout.ts, packages/server/test/personal/rows/TUP1.ts and types.ts, packages/server/test/personal/layout.test.ts (all TUP1S06)
- packages/server/src/auth/members.ts near line 364 (`tenantMember`); packages/server/src/assistant/rules/people.ts (a member as the id of an action, class `always`)

## Owns

- packages/api-contract/src/contract/personal/admin.ts (new), its line in index.ts there, schemas/personal.ts (one shape)
- packages/server/src/procedures/personal/admin.ts (new), its line in index.ts there; packages/server/src/personal/makers.ts (**its head table and comment only**), layouts.ts (a repair at most)
- packages/server/src/assistant/rules/personal.ts, card.ts beside that folder (`IDS_SHOWN` alone), packages/server/src/assistant/locales/en.json, packages/i18n/locales/ (texts)
- packages/server/test/personal/admin-reset.test.ts (new), rows/TUP1.ts there, packages/server/test/isolation-inputs/personal.ts, packages/server/test/assistant/rules.test.ts and card.test.ts
- tools/checks/personal-tables.mjs (`MAKER_IMPORTERS.resetUser`) and tools/checks/test/personal-tables.test.ts; docs/ARCHITECTURE.md (the row `personal.admin` of section 10, the maker table), docs/DECISIONS.md (`- TUP1S06a:` lines)

## Do not change

The `protect` list of this step in autobuild/plan.json. What else a step before this one made stays as it is; a mistake in it is a repair of at most a few lines, named in the report, or `STATUS: BLOCKED`. matrix.test.ts and rows/types.ts have what this step needs.

## Interfaces

- **Contract**: `personal.admin.reset({ userId })`, `procedure({ feature: 'personal.layout', scope: 'tenant', effect: 'change', .. })` with the grant `manageMembers`, not `publicApi`; answers `{ ok: true }`, always.
- **Handler**: first `const who = await personalCaller(context, 'change', 'layout')`, then the member by `tenantMember(ctx.tenant.id, userId)`. An id that is no member (unknown, another tenant's, somebody who has left) answers `{ ok: true }` and writes nothing. For a member `resetUser(ctx, userId)` makes the user and `dropLayouts(tx, target, null)` runs in one `commitChange`.
- **Whether or not there was an arrangement** the same is written: the audit row `personal.reset` (object `{ kind: 'personal', id: <the member> }`, detail `{}`), the event `personal.changed` with the payload `{ userId }` and `feed: { subject: 'personal', userId }`, and the same writing statements (`dropLayouts` always sends its delete). No count, no target in an answer, a log line or an error. What an admin does learn is that the id is a member's, which they may know.
- Own fields and own pages stay. A member in the setting `off_for` can be reset too. The admin's own arrangement is untouched unless the id is their own.
- **`resetUser` gets its one importer**: `packages/server/src/procedures/personal/admin.ts`, on the line in `MAKER_IMPORTERS`, in the head table of makers.ts and in the maker table of docs/ARCHITECTURE.md.
- **Matrix row** in rows/TUP1.ts: `sameAnswer` with its reason; `differs.colleague` with `changesOwner: true` for the colleague with the grant; the other tenant gets `{ ok: true }` as for a wrong id, and changes nothing.
- **K1**: the entry in isolation-inputs/personal.ts, with the swapped id. **Assistant**: `admin.reset` in `defineRules('personal', ..)`, class `always`, the id a member; its texts in both catalogs, then `pnpm i18n:test-language`.
- Rule 14: `tenantMember`, `resetUser`, `dropLayouts`, the audit and event of TUP1S06 (one function makes both, if that is no larger than two).

## Tests (through the real request path of support.ts)

admin-reset.test.ts, titles `admin reset 1: ..` to `admin reset 9: ..`: (1) with an arrangement and without: the same answer, audit rows, event and writing statements, counted; (2) an id nobody has: `{ ok: true }`, nothing written; (3) a member of another tenant: the same, and their rows unchanged; (4) somebody who has left: the same; (5) without the grant: `FORBIDDEN`, nothing written; (6) own fields and pages of the member stay, as far as rows of them exist, and `has_fields` and `has_pages` are as they were; (7) a member in `off_for`; (8) the admin's own arrangement and a third member's are untouched; (9) the member's next `config.resolved` has no layout, and the audit log an admin can read names neither target nor number.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/admin-reset.test.ts 'admin reset=9'` passes
- `pnpm test` with matrix.test.ts, layout.test.ts, audit-quiet.test.ts, makers.test.ts of packages/server/test/personal, packages/api-contract, the three procedures files of packages/server/test/isolation, rules.test.ts, card.test.ts, texts.test.ts of packages/server/test/assistant, packages/i18n/test/i18n.test.ts and tools/checks/test/personal-tables.test.ts passes, in one command (autobuild/plan.json has it written out)
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `node autobuild/steps/tup1-checks.mjs surface TUP1S06a` passes
- The report has `Rule 14:`, `Interfaces kept:` and `What an admin can learn:` (from answer, status, audit row, event, feed, statements, one by one)

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S06a` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: `NOT_FOUND` for an id that is no member; the audit row only when something was deleted; `dropLayouts` that sends no delete for nothing; the grant left out; the reset run for the admin in place of the member; a second importer of `resetUser`; the number deleted in the answer or the detail.

Ask: can an admin tell from time, answer, audit, feed or statements whether a member had arranged anything? Does any other path lead to `resetUser`? Can the id of another tenant's member do anything but answer?

## Out of scope

- The button (autobuild/UI_DEFERRED.md). A reset of own fields or pages. Anything in the runtime or the client.
