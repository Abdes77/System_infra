STATUS: DONE

Two owed repairs ahead of TUI05S27: TUI05-F4 (hidden fields in the suggestion list) and TUI05-F5 (the chosen suggestion out of sight).
Verify: shared run, not run yet

## TUI05-F4: what changed

- New `packages/builder/src/formulas/shown.ts`: `useShownTypes(typeId, cross)` gives the draft's record types with only what the person may be offered. The three callers of `formulaNames` use it in place of the whole draft.
- How hidden is told from new, without a new procedure:
  1. What `config.resolved` gives the person is offered. With no open draft nothing else is asked.
  2. With an open draft, every field it does not give, and every calculated field, is named in a question to the existing `formulas.check` (`ISBLANK(id) OR ISBLANK(x_a) OR ...`, at most 50 fields). The server answers by `draftPolicy`: a new field is known; a hidden one is not, also when the draft moved it; a shown field now calculated from a hidden one is not either.
  3. Without the formula tools (the view filter only) the preview's mark `unpublished` proves a new field, for a holder of `config.publish`.
  4. What nothing proves is left out.
- Cost when an editor opens: one `config.resolved`; with an open draft also one check per record type in reach that has something unsure, plus one for each hidden field, one after the other. A save of a page asks nothing.
- Nothing is kept on the client beyond the open editor (component state, names and ids only, no record values).

**What the client cannot tell** (left out, as the task says; no text on the screen says so): in the view filter, without `records.formulas` or `config.edit.data`, a new field is not offered to a person without `config.publish`, and a field of a record type that stands only in the draft is offered to nobody until it is published. `ViewFilter` has no caller yet; whoever wires it in should know this.

## Every list of field names from the draft

| List | Showed a hidden field | Now |
| --- | --- | --- |
| Suggestions: computed, default, show when (`FormulaSection`), rule (`RulesEditor`), condition (`ExprWithFormula`) | yes | mended |
| "Show the message at" of a rule (`RulesEditor`) | yes | mended |
| Date field and "count per" of a number pattern (`FormulaSection`) | yes | mended |
| Filter of a view (`ViewFilter`) | yes | mended |
| "Rules" tab of a block's condition (`ExprEditor`), beside our mended formula tab | yes | older, not touched |
| `FieldPicker` and the other pickers of `forms/pickers.tsx`, `ActionEditor` | yes | older, not touched |
| Fields and conditions of a role (`RolesEditor`), field list of a type (`SchemaEditor`) | yes | older, not touched |
| `workflowNameSchema` (TUI04) | yes, by the finding; it is not in this tree | TUI04's |

A field that a stored rule, pattern or filter already names keeps its name there. `builder.draftGet` still sends the whole draft (recorded residual, `docs/THREAT_MODEL.md`).

## TUI05-F5: what changed

`FormulaEditor.tsx` calls `scrollIntoView({ block: 'nearest' })` on the chosen option when the list opens, after a key and after typing. The pointer chooses nothing in this editor, so it scrolls nothing. TUI04's own code for this can go once it has this version.

Looked at in Chromium with a temporary spec (deleted), all three callers at 1280x500 and 390x560, the text area at the lower edge: the chosen option was visible after typing, ArrowDown and PageDown; no sideways scroll; moving the mouse over the list scrolled nothing. All three stand in the page, none in a drawer, so a drawer was not tried. On the real server the same run offered the new field and not a hidden one.

## Tests

- `packages/builder/test/formulas/shown.test.tsx` (new, 12 tests): the lists above, moved, recalculated and new fields, a type the person may not read, `config.resolved` or the check failing, 120 fields at once.
- `packages/ui/test/formula-editor/formula-editor.test.tsx`: 2 tests more.
- `packages/builder/test/views-editor/view-filter.test.tsx`: its context has an empty `api` now; no expectation changed.
- Failed before: with the four callers and the editor as in HEAD, 7 of these tests are red (6 for F4, 1 for F5).
- Guards taken out one at a time in a throw-away copy (no open draft, calculated fields asked, readable types, fields before the unknown one, hidden types, files known): each turned at least one test red.

## Commands (through `heavy` and `tui05-iso.sh`)

| Command | Exit |
| --- | --- |
| `npx vitest run packages/builder packages/ui` (84 files, 2727 tests) | 0 |
| `node tools/verify.mjs --only typecheck` | 0 |
| `node tools/verify.mjs --only lint` | 0 |
| `node tools/verify.mjs --only check` | 0 |
| `pnpm test:e2e e2e/zz-s27a-look.spec.ts` (temporary, deleted) | 0 |
| `pnpm test:a11y` (the file argument was ignored, so the whole suite ran: 38 passed) | 0 |

The first four ran on the final tree. The two browser runs came before the last changes to `shown.ts`: after the temporary spec, files became known to the check; after both, the types are asked one after the other instead of together.

## Deviations

- `packages/builder/src/source.ts`: `BuilderApi` has an optional `config`. The client app passes its whole API client already, so no caller changes.
- Rule 14: nothing generic was built, so nothing was searched.

Skipped: none.
