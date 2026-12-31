# TUP2S04 · Procedures, the part `fields`, the matrix and the assistant's rows

## Gate note

You do not run `pnpm verify`, and the gate does not either: it takes 80 to 150 minutes here. One whole run is shared by the steps of a group; the track session starts it on the commit that holds them, and the last gate of a later step asks for its proof. Write exactly this line into the report, and no other line that starts with `Verify:`: `Verify: shared run of TUP2S04, not run yet`. The gate runs this step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`; run them yourself first. **The proof files of the track session (`autobuild/reports/TUP2S*.verify.md`, `autobuild/reports/TUP2S09.where.md`) are not yours: neither builder nor reviewer creates, edits or deletes one, also not to repair a red gate; `whole` compares them with GitHub or with a log kept outside the tree.** 
Machine: 4 CPUs, 15 GB; `pg_ctlcluster 16 main start` first. Put all named test files with a database into one `pnpm test` call. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. While a whole run or a measure of the track session goes on, start nothing heavy. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and counts work (statements, rows, calls) rather than time.
Report `autobuild/reports/TUP2S04.md` (`autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, no bullet, no bold, content on the same line: `Rule 14:`, `Refusals:`, `Joins:` (each shared file and what whoever lands second does), `Contract:`. `Rule 14:` says what was looked for and reused. No private detail, account name or model name in reports, code or documents. When you find a fault that `main` has already, write only that there is one and where; its way of attack goes into your last message, not into a file. No process you started runs when you finish; you never commit or push.

## Built already

This step was built once; only a miscount in the plan's check (five `matrix coverage` cases, the unchanged file has four) stopped it. The whole work is in `autobuild/failed/TUP2S04.patch`: apply it with `git apply --3way autobuild/failed/TUP2S04.patch` (leave out autobuild/state.json if it does not apply), and do not write it anew. Then run every item of "Done when" once on it, write one line `- TUP2S04:` in docs/DECISIONS.md that the count of the check was corrected from 5 to 4 because the plan had miscounted, and write the report from the patch's (`autobuild/reports/TUP2S04.md` in it, if it is there).

## Outcome

A signed-in user makes, lists, changes, removes and puts back own fields and reads and writes own values through the API; the start of the app names the fields they can use now; the attack matrix, K1's inputs and the assistant's rows know every procedure.

## Read

- autobuild/SPEC.md, "Rules that hold for every step", Q47.204, Q47.205 (`load`, `forget`), Q47.206 with their lines "Plan:"; docs/design/part-47.md section 9, rows 1, 2, 6, 13, 15 and 16
- packages/server/src/personal/fields.ts and packages/records/src/personal/values.ts (TUP2S03); parts.ts, parts/fields.ts, load.ts (`loadOwn`); packages/api-contract/src/schemas/personal.ts
- docs/HOWTO.md: "Set `effect` on a new procedure", "Tell the assistant about a new procedure"
- packages/server/src/procedures/records.ts (`mapped`: the store's errors to the contract's) and packages/api-contract/src/contract/comments.ts (a small group with `commandId`)
- packages/server/test/personal/matrix.test.ts, rows/types.ts, rows/tup5.ts, support.ts; packages/server/test/isolation-inputs/comments.ts; packages/server/src/assistant/rules/types.ts, rules/comments.ts, names.ts, card.ts (`IDS_SHOWN`), packages/server/test/assistant/{rules,card}.test.ts
- docs/contracts/records.md, the end of section 6 (6.17 is `setRecordOwner`, so the new clause is **6.18**)

## Owns

- packages/api-contract/src/contract/personal/fields.ts (new), its line in contract/index.ts; packages/api-contract/src/schemas/personal.ts (`fields.options` becomes `{ id, label: string }[]`), exports in packages/api-contract/src/index.ts
- packages/records/src/personal/values.ts: `storeNow` alone, with a case in own-values.test.ts
- packages/server/src/procedures/personal/fields.ts (new), its line in procedures/index.ts; packages/server/src/personal/parts/fields.ts, fields.ts
- packages/server/src/assistant/rules/personal.ts (new) with its line in rules/index.ts; single lines in rules/types.ts, names.ts, card.ts; texts in packages/server/src/assistant/locales/en.json and packages/i18n/locales/en.json, then `pnpm i18n:test-language`; `WRITE_ROWS` in tools/checks/assistant-actions.mjs with its list in docs/HOWTO.md and rules.test.ts; the inputs of card.test.ts
- packages/server/test/personal/rows/tup2.ts, own-procedures.test.ts (new), load.test.ts (added cases); packages/server/test/isolation-inputs/personal.ts (new); lists of packages/api-contract/test that name every group
- docs/contracts/records.md §6.18, tools/contract-frozen.json by `pnpm contract:record`, docs/DECISIONS.md (`- TUP2S04:` and the CONTRACT line), docs/ARCHITECTURE.md (the row of the procedures)

## Interfaces (final: TAS6 and TUP6 rely on them)

Feature `personal.fields` (declared, starts off), scope `tenant`, no grant, never `publicApi`:
- `personal.fields.list({ typeId?, removed? }) → { fields: { id, typeId, label, type, options, position, usable, removedAt }[] }` (`read`)
- `personal.fields.create({ typeId, label, type, options?, commandId }) → { field }` (`change`), `.update({ id, label?, options?, position? }) → { field }`, `.remove({ id }) → { ok: true }`, `.restore({ id }) → { field }` (all `change`)
- `personal.values.get({ typeId, recordIds }) → { values: Record<recordId, Record<fieldId, value>> }` (`read`), `personal.values.set({ typeId, recordId, values }) → { ok: true }` (`change`)

Rules:
- **First line of each handler:** `const who = await personalCaller(context, 'read' | 'change', 'fields')`. The store is `context.store`, the limits are `PERSONAL_LIMITS`. The procedure file names no table.
- **The second question of `set` loads the access anew** (found in TUP2S03). `context.store` keeps the policy of the request's start, so the question right after the commit would miss a role taken away meanwhile. `PersonalValuesDeps` in packages/records/src/personal/values.ts gets one optional member `storeNow?: () => Promise<Pick<RecordStore, 'getMany'>>`, asked for the second question alone (absent: `store`, as today). `values.set` hands in a function that calls `accessFor` of packages/server/src/context.ts with the request's tenant, user, features, `db` and actor and with caches of this question alone (`createRoleCache()`, `createAttributeCache()`, as packages/server/src/share/send.ts `standingNow` does), and answers its `store`. When the access cannot be loaded, that is an error as a failed second `getMany` is today, never "still in reach". The other rules of values.ts do not change; `values.get` keeps one question and `context.store`. Two cases in own-procedures.test.ts: a role taken away between the first question and the commit answers `NOT_FOUND` and leaves what stood there before, and with the role kept `set` answers `ok` with the same number of statements inside its write transaction.
- `readable` for `create` is `context.store.allows(typeId, 'read')`, `NotFoundError` counted as false: a type that does not exist and one the caller cannot read are the same `VALIDATION` `{ path: 'typeId', code: 'unknown_type' }`.
- `list` also answers fields whose type the caller cannot read now or that is gone: `usable: false` and the bare `typeId`, no name of the type, so that they can be removed; they count for the limits. `removed: true` answers the removed ones alone, with `removedAt`.
- `values.set` with an id that is no live own field of the caller: `VALIDATION` `{ path: 'values', code: 'unknown_field' }`; `values.<id>` stands only in the issues of the caller's own live fields.
- `VALIDATION`, `NOT_FOUND` and nothing else tell of a refusal; no value, label or id of somebody else stands in one.
- **The part** (`parts/fields.ts`): `load(tx, who, ctx)` answers live fields of types the caller can read now, in the form of `personalSchema`, with one statement and no statement for the access question (a case counts them); `own(loaded)` → `{ fields: [{ id, typeId }] }`; `forget: forgetFields`. `sweep` is TUP2S05's.
- `personalSchema.fields.options` was made with the workspace's option form, whose label is a language map; an own option is one text like the own label. Nothing has filled or read it yet, so the form is corrected here (one DECISIONS line). `configuration.md` §5.14 names `personalSchema` alone and does not change.
- `isPersonalField` is exported by packages/server/src/index.ts only if a caller outside the package needs it (none today).

**Assistant** (design D12): `fields.create`, `.update`, `.restore` and `values.set` `write`; `fields.remove` `always`; `fields.list` `read` with grounds `overflow` (labels are the user's words); **`values.get` `never`**: the assistant does not read own values, and `values.set` answers none. A `write` row runs unasked only with a permit, can be seen and changed back: say for each how. New `IdKind` `ownField`, named through `call('personal.fields.list', {})` with the caller's own rights; a colleague's id hides the card. The card of `values.set` shows the field's label and the new value, **never the old one** (it would read it). No file of `assistant/` imports personal code (rules/personal.ts alone is exempt and needs none).

**Matrix** (`rows/tup2.ts`, a row for each of the seven; matrix.test.ts and rows/types.ts are not edited; no `differs` but where stated): `create` serves a colleague and a stranger a field of their own: `differs` with its reason and `holds` (another id, nothing of the owner's), as the type is theirs to read only for the colleague. `values.get`: `wrongId` is a record nobody has; a colleague who can read the record gets the same `{ values: {} }`. `values.set`: `wrongId` is a field nobody has, on the same record: colleague and wrong id get the very same `{ path: 'values', code: 'unknown_field' }`, which names no id (matrix.test.ts compares the whole answer), another tenant the same `NOT_FOUND`.

**Clause 6.18** at the end of section 6: own values are kept beside the record tables, answered after `getMany` and only to their owner, and unknown to every method of 6.1 to 6.17; `validateValues` goes on refusing their ids. No existing clause changes.

**Joins:** TUP1 and TUP3 make the group `personal`, `rules/personal.ts`, `isolation-inputs/personal.ts` and the ARCHITECTURE row at the same time. If one of them is in `main` when you start, add your lines there; else create them with single lines. Do not depend on their branches. If TUP1's `gone_since` repair of `markPersonal` is not there, that is not this step's.

Tests: own-procedures.test.ts, `own procedures <n>: ...` at least 20, over HTTP: each refusal word for word; attack 6: **five kinds of well-formed ids of one readable type** (deleted; hidden by a condition; of another tenant; never there; of another type): equal status, body and number of statements by class; for a type the caller cannot read, an unknown type and malformed ids equal status and body only, as the record store answers those without a statement; attack 2 and 1 with every procedure; a support session reads as the member and changes nothing; feature, setting and stop off; `config`, `version`, `permissionsVersion` and `configVersion` stay the same and `personal.fields` follows at the next call; a type taken away: gone from `config.resolved`, `usable: false` in `list`, back when it returns; `records.create`, `records.update` and an import refuse an own field's id as `unknown_field`; no sentinel in any log line.

## Done when

- `pnpm test packages/server/test/personal packages/api-contract/test packages/server/test/assistant packages/server/test/billing-stage packages/i18n/test/i18n.test.ts tools/checks/test` passes, `own procedures` with at least 20 cases
- `node autobuild/steps/tup2-checks.mjs cases packages/server/test/personal/matrix.test.ts 'matrix other tenant:=1' 'matrix colleague:=1' 'matrix support session:=2' 'matrix preview:=3' 'matrix part off:=4' 'matrix offFor:=2' 'matrix stop:=4' 'matrix coverage:=4'` passes
- `pnpm test:contract packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts` passes with the seven procedures
- `node tools/checks/assistant-actions.mjs --only-groups=personal` and `node tools/checks/personal-tables.mjs` pass; `node tools/checks/frozen.mjs` passes with the new CONTRACT line
- typecheck, then lint, then check pass; the report has the lines named in the gate note

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests. (2) Plant the faults below and one of your own in the code, one at a time; a named test or check must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what is small, with a case that was red before; a larger one goes back with its case. Run typecheck, lint, check only when you changed a file they cover: the gate runs them after you. (5) `autobuild/reports/TUP2S04.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: `personalCaller(context, 'read', …)` in `values.set`; a user id taken from the input; `usable` left out so that the type's name could be asked; `values.get` as `read` for the assistant; the old value on the card; `load` without the question whether the type is readable; the refusal of an unreadable type with another code; the id of the field in the path of `unknown_field`; `storeNow` that answers `context.store`; `storeNow` with the shared caches.
Read the seven rows of the matrix: would each still pass if the handler served everybody? Judge clause 6.18 against the code; the review is the one CLAUDE.md asks for a frozen clause.

## Out of scope

- The sweep, one person's export, the client, any screen, TAS6's behaviour.
