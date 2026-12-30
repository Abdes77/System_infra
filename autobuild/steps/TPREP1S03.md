# TPREP1S03 · Templates

## Outcome

An admin's checklists can be written as drafts, published as versions that never change, archived, and taken anew from the industry's version. Code of a module can make sure a template of its own exists, once, also when eight ask at the same time.

## Begin here: a draft exists, nothing of it was ever run

Another agent wrote this step ahead in a second work copy, by reading only, on the drafts of the steps before it: `git apply --3way --exclude='autobuild/*' autobuild/failed/TPREP1S03-ahead.patch`. It is a draft, not a finished step. Where an earlier step was changed since, the code in the tree wins. Read the draft against this brief, repair it, run everything the brief and the notes name, and judge its decisions: those you keep become `Decision:` lines.
- From the review of S02: `type_ids` and `class_keys` have no limit in the database, and a `name` over 64 kB is refused there with `23514`. The procedure limits all three, with a test each.

Its notes, as written then ("System_infra", "scratchpad" and "uncommitted" there mean the second work copy):

> TPREP1S03 is fully written in /home/user/tprep1-next (31 paths changed, nothing committed). **Nothing was tested**: no test, check, build, server or database command ran. I ran only Biome on most changed files (clean), tsc twice on server src plus the new tests (no error in the step's files; those left are in lines I did not write), and the ar-XB text generator. `plan.tsx` was not type-checked.
> **New files:** packages/server/src/checklists/{templates,origins,index}.ts; `checklists.ts` in packages/server/src/procedures, packages/server/src/assistant/rules, packages/api-contract/src/contract and packages/server/test/isolation-inputs; packages/server/test/checklists/{support,templates.test,origins.test}.ts; packages/permissions/test/matrix/{part-50.test,part-50-oracle}.ts.
> **Changed as the brief names:** config keys, features, limits and index; admin plan.tsx; both procedure and contract `index.ts`; assistant names, rules/index and rules/types; isolation world.ts and types.ts.
> **Changed outside "Owns", because existing tests or wiring need it:** docs/ARCHITECTURE.md section 10 (2 rows); api-contract/test/contract.test.ts; billing-stage/matrix.test.ts (2 reads); config/test/limits.test.ts; server/src/testing.ts (key left out of test plans); server package.json, pnpm-lock.yaml (by hand) and .dependency-cruiser.cjs; both en.json and ar-XB.json.
> **Local only:** an untracked symlink packages/server/node_modules/@erp/preparation. Run `pnpm install --frozen-lockfile` to prove the lockfile.
> **The builder must run:** `pnpm test packages/server/test/checklists packages/server/test/isolation packages/permissions/test/matrix/part-50.test.ts packages/server/test/assistant packages/server/test/billing-stage packages/config packages/api-contract packages/i18n/test/i18n.test.ts apps/admin/test`; then verify `--only typecheck`, `--only lint`, `--only check`; then the full gate and the count baseline.
> **Most likely to go red:** assistant find.test (new search words), card.test and parity.test, the 60 s setup hook of part-50, and the eight-at-once cases.
> Decision: name, types and classes hold at once on save; only the document waits for publish. A draft equal to the live version is dropped.
> Decision: publish checks the version first, so a second publish at the same moment is a conflict. An already published document goes live again without a new version. The origin's document published unchanged counts as "not changed".
> Decision: `.archive` takes `archived: boolean`, so it can be undone. The limit counts templates not archived; ensure and starting never ask it.
> Decision: `registerChecklistModule(name)` gives a module its own bound `ensureChecklistTemplate`; the plain export takes only `pack.` and `neutral.` keys.
> Decision: when a pack reuses a key with another meaning, starting keeps the old version instead of failing.
> **Brief against code:** `conflict` "with the present version" does not fit the API error schema without changing the exported v1.json. The store error carries the version; the API answers only `reason: 'version'`, and the client reads again with `.get`.
> **Brief against code:** `templateOf(tx, ref)` became `templateOf({ tx, actor }, ref)`, because writing an origin needs an actor for the audit row. It also returns `typeIds`, `classKeys` and `archived` for `offeredFor`. S04 must call it that way.
> **Brief against code:** `ConfigLimits` is fixed at four members by its test, so the limit is a separate export, `CHECKLIST_TEMPLATES_LIMIT`.
> **Faults of S02:** none seen by reading the template tables (5000, 5001).
> **Scratchpad:** I wrote e1.py, e2.py, e3.py, tsc.log and tsconfig.check.json into /tmp/claude-0/s/801118519457/scratchpad without checking whether files of those names were there. If you had any, they are overwritten.

## Read

- `autobuild/steps/TPREP1-common.md`; `docs/design/part-50.md` 5.1 (code block and "A module with points of its own"), 6.1 (rows `checklists.templates.*`), 10 ("Read, not copied"), attack 10c in 13; `autobuild/SPEC.md` Q50.103
- `packages/server/src/procedures/comments.ts` and `packages/api-contract/src/contract/comments.ts` for the form; a procedure with the grant `customize` (`grep -rn "grant: 'customize'" packages/api-contract/src/contract`)
- HOWTO "Add a feature key", "Add a limit key", "Tell the assistant about a new procedure"

## Owns

- `packages/server/src/checklists/{templates.ts,origins.ts,index.ts}` (new), `packages/server/src/procedures/checklists.ts` and its line in `index.ts`, `packages/api-contract/src/contract/checklists.ts` and its line in `index.ts`
- the feature key `checklists.core` at the end of `KEYS` and of `FEATURES`, off; the limit key `checklists.templates` (200) in `packages/config/src/limits.ts` and `apps/admin/src/views/tenants/plan.tsx`
- `packages/server/src/assistant/rules/checklists.ts` with its line in `rules/index.ts`; a new `IdKind` `checklistTemplate` with its names in `assistant/names.ts`
- tests: `packages/server/test/checklists/{support.ts,templates.test.ts,origins.test.ts}`, `packages/server/test/isolation-inputs/checklists.ts` with its ids in `isolation/world.ts`, `packages/permissions/test/matrix/{part-50.test.ts,part-50-oracle.ts}`

## Do not change

- `packages/preparation` (report a fault there, do not work round it); tables of S02.

## Interfaces

- `checklists.templates.list` (own templates and those of every registered source not written yet, each with `from: 'company' | 'origin'`, `changed`, `newerOrigin`), `.get`, `.save` `{ commandId, id, expectedVersion, name, typeIds, classKeys, doc }` (a draft: an unpublished row of `checklist_template_versions`, one per template), `.publish`, `.archive`, `.takeOrigin`. Reading: any member; the others: grant `customize`.
- `.publish` runs `sameKeys` against every published version (`keys_changed` with the items) and writes number, SHA-256, who and when; publishing the same document again answers the version that is there.
- `registerChecklistSource(key, { list(ctx): OriginTemplate[] })`; this step registers `NEUTRAL_CHECKLISTS`. TPREP2 registers the pack.
- `ensureChecklistTemplate(c, { originKey, name, doc })` as design 5.1: `originKey` begins with the module's own name (given by the caller's registration, not by the call), `pack.` or `neutral.`; else `foreign_key`. Unique per tenant decides between eight at once: all answer one id, one version is written.
- `templateOf(tx, ref: TemplateRef): { templateId, versionId, doc, name } | null` for S04: a template by id (live version), one published version (also older, also archived since), or an origin nobody used yet, which it writes.
- `offeredFor(template, typeId, classKey | null)` (empty `type_ids`: everywhere; an archived one nowhere): a template with `classKeys` is offered only where a registered class reader (`registerSubjectClass`, nobody registers one in this track) names one of them.

## Done when

- `pnpm test packages/server/test/checklists packages/server/test/isolation/procedures.test.ts packages/permissions/test/matrix/part-50.test.ts packages/server/test/assistant packages/config packages/i18n/test/i18n.test.ts` passes
- two editors save at once: one gets `conflict` with the present version; publishing twice writes one version; a reused key is refused with the item named
- eight calls of `ensureChecklistTemplate` at once make one template and one version; a new document makes a second version only while `changed_at` is empty; a key of another module is refused
- the 201st template is refused with `too_large`; a raised override lets it through; an archived template is not offered and stays readable
- without `customize` every changing procedure is refused; with the key off every procedure is refused
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- Starting (S04), the settings page (S14), a pack's templates (TPREP2), the stop for all companies (TBUY6 is not in main).
