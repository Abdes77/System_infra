# TPREP1S03 · Templates

## Outcome

An admin's checklists can be written as drafts, published as versions that never change, archived, and taken anew from the industry's version. Code of a module can make sure a template of its own exists, once, also when eight ask at the same time.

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
