# TUP1S06 · The procedures of the user: change, undo, reset

## Outcome

A user changes, undoes and resets their own arrangement by operations. No input can reach somebody else's, and nobody is told what was arranged.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json. **You do not start `pnpm verify` and wait for none**: GitHub runs everything once for TUP1S06, on the commit that closes TUP1S06, and the last gate of TUP1S06a asks for it. `whole` in your gate is about TUP1S04 and TUP1S05; what it says is red is repaired by the reviewer of this step, with a case and an `Also changed:` line. **This line wins** over "run `pnpm verify`" in CLAUDE.md, over builder rule 7 and reviewer rule 4 of autobuild/RULES.md, and over the line on `pnpm verify` in your prompt: that whole run stands in their place.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Name the test files, never a whole package, and put files of several packages into **one** `pnpm test` command. Beside it at most `pnpm typecheck` or `pnpm lint`. Never two at the same moment of these, for each prepares the databases: `pnpm test`, `tup1-checks.mjs cases`, `tools/kpi/personal.mjs`, `tools/verify.mjs --only ..`, `pnpm db:setup`.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S06: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.105, Q47.108; docs/design/part-47.md section 9 and in section 11 the table of the assistant's classes
- packages/server/src/personal/layouts.ts and parts/layout.ts (TUP1S05), load.ts (`loadOwn`), makers.ts, caller.ts
- packages/api-contract/src/contract/intake/index.ts, packages/server/src/procedures/intake/index.ts and one other file of each folder (a nested group), packages/api-contract/src/meta.ts, packages/api-contract/src/schemas/personal.ts
- packages/server/test/personal/rows/types.ts, matrix.test.ts (`attackedBy`, `ownerIsServed`, `mismatches`), support.ts
- packages/server/test/isolation-inputs/comments.ts and api-keys.ts (form of an inputs file); packages/server/src/assistant/rules/people.ts and rules/index.ts; tools/checks/assistant-actions.mjs

## Owns

- packages/api-contract/src/contract/personal/{index,layout}.ts (new), one import and one entry in contract/index.ts; schemas/personal.ts (shapes, and the comment of `keep`: it is the whole set of what must stay)
- packages/server/src/procedures/personal/{index,layout}.ts (new), one import and one entry in procedures/index.ts; packages/server/src/personal/layout-change.ts (new), layouts.ts
- packages/server/src/assistant/rules/personal.ts (new), rules/index.ts, card.ts beside that folder (`IDS_SHOWN` alone), packages/server/src/assistant/locales/en.json, packages/i18n/locales/ (texts)
- packages/server/test/personal/rows/TUP1.ts (new), rows/types.ts and matrix.test.ts (**exactly the addition below**), layout.test.ts (new), packages/server/test/isolation-inputs/personal.ts (new), packages/server/test/assistant/rules.test.ts (the list of class `write`), card.test.ts (`NULL_WORDS` for a reset of everything)
- tools/checks/assistant-actions.mjs (`WRITE_ROWS`); docs/ARCHITECTURE.md (the row `personal.layout` of section 10, and the words `(none yet)` in the row `personalCaller` of the maker table, no longer true; in "The personal layer", "The answer": `keep` is the whole set of `mustStay`, not the ids of `keepVisible` alone; and the line on `UNEXPORTED_PERSONAL_TABLES` names `personal_layouts` too), docs/HOWTO.md (the list of class `write`), docs/DECISIONS.md (`- TUP1S06:` lines)

## Do not change

The `protect` list of this step in autobuild/plan.json. What else a step before this one made stays as it is; a mistake in it is a repair of at most a few lines, named in the report, or `STATUS: BLOCKED`. Lists several tracks add to get single lines, in the order of the key: another track adds `personal.pages` at the same time.

## Interfaces

- **Contract**: `procedure({ feature: 'personal.layout', scope: 'tenant', effect: 'change' })`, none `publicApi`. `personal.layout.change({ target, ops })` (1 to 50 operations; a list that `placesBehindLater` of `@erp/config` names is refused by the input schema, thus `VALIDATION`), `.undo({ target })`, `.reset({ target: target | null })`; all answer `{ layout }`, cut to the present app. `target` is `'navigation'` or a page id; `ops` is the union `PersonalOp` of `@erp/config`, held equal to it by a type test. Texts of ids are at most 200 characters.
- **First line of each handler**: `const who = await personalCaller(context, 'change', 'layout')`. No input names the user.
- **change**, in one `commitChange`: the base is `context.config` **of this request**; a page not in it is `NOT_FOUND`, whether it exists for others or not (row 1). `lockLayout`, `loadOwn(tx, who, ctx)`, `mustStay`, `applyPersonalOps`, `writeLayout`. An `issue` is `VALIDATION` with `issues: [{ path: 'ops', code: <issue> }]`, no id in it; limits likewise.
- **undo**: `swapLayout`; without a row, or for a page that is not in the user's app, it answers `{ layout: {} }` and writes nothing, also no audit row: look before the change is opened. When the row has gone by the time the lock is held, `swapLayout` answers null and the change **throws a private error of this file, so that the transaction with its mark goes back**; the handler catches that one error and answers `{ layout: {} }`. **reset**: `dropLayouts` for the target or, with null, for all; answers `{ layout: {} }`. A page that has left the user's app can still be reset, never changed.
- **What a change leaves behind** (design D11): action `personal.changed`, object `{ kind: 'personal', id: <user id> }`, detail `{}`, event topic `personal.changed`, payload `{ userId }`, `feed: { subject: 'personal', userId }`. Nothing of target, operations or number in it, in a log line or an error.
- **Matrix rows** rows/TUP1.ts, one per procedure. `change`: the attacker's own right answer differs from a wrong id's (page ids come from one template), so `differs.colleague` and `differs.otherTenant` with a reason, and `holds` true only when the answer holds nothing of the owner's. **An addition to the matrix**: `reset` answers `{ layout: {} }` to everybody, so no `control` can tell the owner's answer from a wrong id's. rows/types.ts gets one optional member `sameAnswer?: string` (why, a sentence of at least 20 characters). For such a row alone, in place of `control(wrong)` and `control(got)` being false, the matrix shows by the state: a wrong id **sent by the owner** leaves the owner's rows as they are, and the owner's own call changes them. And after an attack with `changesOwner` the matrix seeds again before `ownerIsServed` (TUP1S06a needs it). Rows without the member run as before, line for line. A new case `matrix coverage: ..` shows that a `sameAnswer` that is short, or on a row whose state does not change, is named.
- **K1**: isolation-inputs/personal.ts names an input, the swapped ids and the `valid` statuses for the three; `contract.test.ts` compares docs/ARCHITECTURE.md section 10, which needs the row `personal.layout`.
- **Assistant** (the registry is in the code): `defineRules('personal', ..)` with `layout.change` and `layout.reset` class `write` (`repeat: 'safe'`), `layout.undo` `write` (`'once'`). Each `write` row also enters `WRITE_ROWS`, docs/HOWTO.md and the list in rules.test.ts. Ids inside `ops` and the target take an id kind that exists or stand in `IDS_SHOWN` with a reason. Texts under `assistant.actions` and `assistant.card` in both catalogs, then `pnpm i18n:test-language`. Never name `personal.share` (C47-6).
- Rule 14: `loadOwn`, the store of TUP1S05, `mustStay`.

- **An undo of nothing goes back whole** (found by the review of TUP1S05): `lockLayout` and `swapLayout` set the user's mark before they answer null, so the handler must end the transaction by throwing when there is no row, and answer after it; else the mark stays for somebody who has nothing.

## Tests (titles `<name> <n>: ..`; through the real request path of support.ts)

- layout.test.ts, the behaviour:
  - `change` 8: the menu; a page; a second change; the same request twice keeps undo; an unknown page and one of another role answer alike; an issue holds no id; own ids of `loadOwn`; 51 operations are refused, and so is an operation behind an id that a later one places.
  - `undo` 6: the first change back to the company's order; undo twice; without a row nothing is written, no audit row and no mark; the row gone between the look and the lock: `{ layout: {} }`, no audit row, `has_layout` as it was; a page that left the app: as without a row, and the row unchanged; the answer is cut to the present app.
  - `reset` 5: one target; all; nothing there gives the same answer; a page that left the app; undo after a reset finds nothing.
  - `race` 2: two changes of one user at once both stand; a change beside a forgetting leaves no row that nothing leads to.
  - `guard` 4: two members in one process, warm, each get only their own, and `accessDigest`, `permissionsVersion` and `configVersion` are what they were; a preview is refused, in a support session too; a member of two workspaces; the event, its feed row and the webhooks hold no target.
- layout.test.ts, **the rows of design section 9 by their numbers there** (titles `attack row <number> <n>: ..`):
  - `attack row 1` 2: a page id of another tenant, and one of another role, get `NOT_FOUND` like one that never was, and no row.
  - `attack row 2` 1: the id of a colleague's own field and own page in `place` (`id` and `after`) gets `unknown_id`, like nonsense. Rows of own things do not exist yet: hand them in as `loadOwn` will give them.
  - `attack row 4` 2: an id the role hides in `hide`, `show` and `place` gets `unknown_id`; a stored layout of a former role brings nothing in.
  - `attack row 5` 3, over the wire: a container that does not exist, and a block as a child of itself; `__proto__` and `constructor` as container, id and target, and one id in two places; 10,000 ids and a text of 10,000 characters. Each is refused or without effect, and none is a 500.
  - `attack row 7` 2: a required field and a notice the admin marked stay; so does what holds them, hidden in two steps.
  - `attack row 13` 1: the 201st target answers `VALIDATION` with the limit's name (the rest is `limits` of TUP1S05).
  - Row 16 is the matrix (`matrix colleague`), row 11 is TUP5's.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases` passes for packages/server/test/personal/layout.test.ts and for matrix.test.ts beside it, with the names and numbers autobuild/plan.json gives
- `pnpm test packages/server/test/personal/audit-quiet.test.ts packages/server/test/personal/makers.test.ts packages/server/test/personal/layout-part.test.ts packages/api-contract` and the files of the next line, in one command, pass
- packages/server/test/isolation/procedures.test.ts, procedures-2.test.ts, procedures-valid.test.ts there; packages/server/test/assistant/rules.test.ts, card.test.ts, texts.test.ts there; packages/i18n/test/i18n.test.ts
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `node autobuild/steps/tup1-checks.mjs surface TUP1S06` passes
- The report has `Rule 14:`, `Interfaces kept:` and `Attack rows:` (rows 1, 2, 4, 5, 7, 13, 16: the case that covers each)

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S06` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: the base taken from the published configuration in place of `context.config`; `personalCaller` as the second line; an id in an issue; the target in the event; an undo that commits its mark without a row; the refusal of a repeated anchor taken out of the schema; `effect: 'read'` on undo; a `holds` that is always true; a `reset` that deletes nothing (the matrix must see it through `sameAnswer`).

Ask: by which input does a request name another user? Do two requests at once lose one? **Read the diff of matrix.test.ts and rows/types.ts line by line**: it may only add; is the proof of any row that was there before weaker than it was? Say so on your line `Read:`.

## Out of scope

- The admin's reset (TUP1S06a). The runtime and the client (TUP1S07); a screen; the assistant's offering of these actions beyond its rows; `change` of anything but order and hiding.
