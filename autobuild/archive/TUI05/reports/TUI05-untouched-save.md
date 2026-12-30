# TUI05: what a form sends when nobody touched it

Reviewer Q1, worktree wt-Q at 20b7b66b9. Nothing committed.
Verify: shared run, not run yet

Three questions per form: (1) new and untouched = what the server does by itself? (2) edit and untouched = nothing changed? (3) does the procedure read a missing member as none?

## Answers

**Form block, live parts (S05)** (`useFormLogic`; the block on screen calls it from S30 on)
1. Yes, for the fields measured: only the formula defaults the person saw are sent, no `null`, nothing for locked, numbered, computed, empty, unit, company and hidden fields; the store's own functions make the same values and computed fields from it as from `{}`. One exception, see Open 1.
2. Yes: the patch is `{}` with stored values beside the form, a hidden field with a value, `0`, `false` and spaces; after one change only that field is sent.
3. No. Create: missing = the store's default; `null` = cleared. Update: missing = unchanged.
Proof: `form-formula.test.tsx`, "a save that touches nothing" (2 new tests). The block on screen today (`Component.tsx`, older): `form/component.test.tsx`. The list has no in-line edit.

**Field form (S08)**
1. Yes: with only the minimum filled in, the 14 types the form offers send `typeId, type, name, order` and the options or target chosen, with and without the formula tools (probe).
2. It was not, in three cases, now mended (below). After that 160 stored bodies x 2 (with tools, without) go back strictly equal: all types; tags, order, unique, index, `false` members, onDelete, orgUnitDefault, three languages, showWhen, `stored: false`, 8 shapes of autoNumber. See Open 2 for the operation itself.
3. Yes: `update` replaces the whole body, so a missing member is removed. That is why every member must go back.
Proof: `formula-section.test.tsx`, "a save that touches nothing" (3 new tests; the kept set is 7 special bodies and two per type).

**Rules editor (S09)**
1. A new rule needs a formula and a text; it sends no `fieldId` for "whole record".
2. Yes when nobody else changed the rule: the whole record type goes back strictly equal, with a message in one and in three languages and a removed `fieldId`. No when somebody did: mended.
3. Yes: the whole `rules` list and the type's body are replaced.
Proof: `rules-editor.test.tsx`, 2 new tests.
A message without English cannot be saved here (the button stays disabled); nothing is lost by it.

**Settings form and condition editor (S10)**
1. Opening sends nothing. An edit writes no default beside it. (A new block gets the schema's defaults written out by `emptySettings`, older; for the list they equal the missing ones.)
2. Yes: 99 stored settings of 11 block types x 2 lookups (full, empty): 0 calls on opening; 190 single edits changed that one member only (unknown members, removed fields, viewId, 13 shapes of conditions, page variables, other languages). The condition editor with its formula tab: 13 of 13 silent.
3. The settings are replaced as a whole; a missing setting is read as the schema's default, a missing filter as no filter.
Proof: `settings-form.test.tsx` (one new test per block, one for the list); the counts are from the probe.
`lookups.ts` only builds what the pickers offer; it sends nothing.

**List with a saved view (S12)**
1./2. `columns: []`, `sort: []` written out and the same members missing parse to the same settings and give the same columns with a view (probe). An edit keeps `viewId` and adds no `columns` (new test).
3. Empty columns mean "those of the view, else the first six", never "none".

## Changes per step (each red before, or red with the line taken out)

S08
- `schema-editor/model.ts` `rebased`, `FieldForm.tsx`: after somebody else changed the field under an open form, the second Save put the old name, default, condition and required back over theirs, and dropped `dateFieldId` of an untouched numbering. Now only what was changed in the form is saved, over the newest field, and the form shows it.
- `model.ts` `fieldBody`: a stored `indexed: false` was removed from a field calculated when shown. (Removing `indexed: true` there is right: the server refuses it, `formula/plans.ts:597`.)
- `FormulaSection.tsx`: a section that gets a setting this way opens; closed, its formula was never checked and Save stayed disabled.
- Tests: `formula-section.test.tsx`. Line in `docs/DECISIONS.md` (TUI05S08).

S09
- `RulesEditor.tsx` `RuleForm`: the same fault for formula, message and field of a rule. Tests: `rules-editor.test.tsx`. Line in `docs/DECISIONS.md` (TUI05S09).

S05: tests only (`form-formula.test.tsx`). S10 and S12: tests only (`settings-form.test.tsx`). S07, S07b: no change; no form of their own was tested.
No frozen contract test changed, no expectation weakened, nothing copied from elsewhere.

## Open (not mended)

1. S05/S30, a decision: a default the form shows is sent, and the store then works out the defaults of fields NOT on the form from it. With `discount = q / 4` shown and `fee = discount * 10 + 1` not shown, q = 4: without the form `fee` is empty, with the untouched form it is 11. `form-formula.test.tsx:369` expects this. It follows QU05.8 (what is shown is what is saved), so I left it.
2. Older: an untouched Save of a field still sends an `update` with an equal body. On a tenant's own field that raises its `rev` (1 to 2, measured with `applyOps`); on a template's field nothing is stored. `updateFieldOps` had this before the track, and `field-settings.test.ts:69` and QU05.28 expect the operation.
3. Older: a required yes/no field nobody touched on a new record is not sent; the form calls it filled (`missingRequired`, `form/model.ts`), the store refuses with `required` (both measured).

## What I ran (all through `heavy` and `tui05-iso.sh Q1`)

- New tests on the old code: exit 1; 3 builder tests red for the faults above (a fourth red was my own wrong expectation of the untrimmed default).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final tree.
- `pnpm test packages/builder/test packages/blocks/test/form-formula.test.tsx packages/blocks/test/{form,list,view}`: exit 0, 61 files, 837 tests, on the final tree.
- Guards out one at a time: no rebase, numbering always taken from the form, `indexed: false` dropped, section stays closed, rule not followed: 1 red each; settings form that drops what it does not show: 26 red.
- Three probe files (the counts named "probe"), removed from the tree. No server, browser or real database create was run: the store side is its own functions.

## What I read

`blocks/form/{live,Component}.tsx`, `form/{model,formula}.ts`, `fields/{FieldInput,UserPicker}.tsx`, `blocks/view.ts`, `list/{settings,definition}.ts`; `records/src/store/{write,computed}.ts`, `model/{values,schema}.ts`, `formula/{plans,issues}.ts`, `expr/schema.ts` (part); `config/src/ops.ts`; `builder/src/{store.ts,schema-editor/*,forms/*,formulas/*,page-editor/lookups.ts,puck/convert.ts,puck/save.ts}`; the tests of these.
