# Review of TUI05S27a (TUI05-F4 and TUI05-F5)

Verdict: both repairs hold after five small repairs of mine. Two gaps stay open and need a decision (O1, O2). Judged together with the Views tab (`views-editor/ViewEditor.tsx`, read only).
Verify: shared run, not run yet

## Found and mended

| No. | Weight | What was wrong (run) | Repair |
| --- | --- | --- | --- |
| 1 | medium | On a phone whose shell has the bottom navigation bar, the chosen suggestion was scrolled to the lower edge of the page and lay behind that bar (Chromium, real `AppShell`, 390x560: the option was not what stands at its own place). F5 was not mended there. | `FormulaEditor.tsx`: a scroll margin on the options, with the same room as the inbox conversation block leaves. Same run after it: in front, at 455 to 483 of 560. |
| 2 | medium | One failed `config.resolved` without the formula tools: the view filter silently offered the system fields alone and called a stored filter "made elsewhere"; nothing asked again. | The filter says the service is unavailable, with "Try again" (existing texts). A later question without an answer keeps the list that was there. |
| 3 | medium-low | `formulas.check` failing took every published calculated field out of the lists. | They stay: their names are no secret from that person. |
| 4 | low | A calculated field whose key is a system name (possible in a template) was left out though never asked about. | Only what was asked about can be taken out. |
| 5 | low | The list changing while a filter line is unfinished (somebody publishes) dropped the line without telling the view editor; by reading, its Save then stays off until Cancel. | `ViewFilter` takes the new list once no line is unfinished. |
| 6 | low | After a list was closed, or the draft changed, the old round of questions ran on (18 more in the test). | It stops after the one on its way. |

Files: `packages/builder/src/formulas/shown.ts`, `packages/builder/src/views-editor/ViewFilter.tsx`, `packages/ui/src/formula-editor/FormulaEditor.tsx`, their tests, two lines in `docs/DECISIONS.md`. No frozen file changed.

## Open, not mended here

- **O1, medium, common person.** Without `records.formulas` (off unless granted), a record type that stands only in the draft gives the view filter no field of its own, also for a builder with every right (run on the real server: the type is left out for the person from whom nothing is hidden). Nothing on the screen says why, while the columns and the sort beside it do offer those fields. The client has no answer that tells such a type from a published one it may not read; it needs one from the server, for example the ids that are only in the draft. The builder's report names it; I rate it higher than the report does.
- **O2, medium-low, this is TUI05-F2.** With `builder` on, a hidden field removed and made again under a new id with the same key is offered to a person it is hidden from (run on the real server, `x_rewritten`, `model`). The list follows the server's check, so it is mended when F2 is.
- **O3, for the agent of `ViewEditor.tsx`.** The columns, sort, grouping and measures of the Views tab still offer hidden fields, through `FieldPicker` and `FieldListPicker` (read, not run). One place would do: the lookups `ViewsSection.tsx` hands to `FormLookupsProvider`, with stored fields kept by name.
- **O4, low.** In a drawer with a footer that sticks to the lower edge, the footer would cover the suggestion (seen in a trial drawer). No drawer of this tree holds the formula editor or has such a footer; TUI04 should look before it drops its own code.
- **O5, low.** After "Try again" succeeds in the view filter, the focus is not moved to the editor.

## Asked and answered

- **Hidden names.** On the real server, three persons: hidden, moved, recalculated and draft-calculated fields and unreadable types are left out with the tools, one level down as well; all 18 field types made in the draft are offered, files included. Exceptions: O2, and a draft field calculated from a hidden one, which without the tools the server's own preview shows to a publisher.
- **Calls when a rule editor opens** (type with 100 new fields, open draft, one `config.resolved` each): 7 checks with none hidden, 17 with 10 hidden, 104 with 100 hidden. On the real server about 55 to 90 ms each, one after the other, so 100 hidden fields take some 6 to 9 s (worked out, not timed). No draft open: none.
- **While typing:** no question for the list; the editor's own check once per pause.
- **Older draft:** an answer for an older draft is dropped.
- **Another person:** nothing is kept outside the open component (read). Run in one page: a person mounted after one who sees the new field is not offered it.
- **Forms.** A rule saved without a touch is stored unchanged, its hidden field included. A view with a stored filter on a hidden field keeps it, in words, when its name is saved. A number pattern keeps its field by name (drawn, not saved). A filter that is absent means none, as before.
- **Scrolling drawer** (real `Sheet`, 1280x500, 390x560, 390x330): the option is in sight after typing, arrows and PageDown; no sideways scroll; the pointer and the person's own scrolling are left alone.

## Tests and planted faults

8 tests new in `shown.test.tsx`, 1 assertion added there, 1 test new in `formula-editor.test.tsx`. On the code as given, 5 were red before the repairs: nothing more asked once closed, nothing answered, the line only begun, the failing check, the system key. The margin test went red when the margin was taken out.

Guards taken out one at a time in a throw-away copy; each turned at least one test red: published kept when the check fails, only asked ones taken out, stop when old, failure told, earlier list kept, wait while begun, margin, calculated fields asked, hidden fields, unreadable types, "Show the message at", scrolling. Three were green at first (the name of a stored rule field, of a stored pattern field, of a field in a stored filter): their tests now look at the name and go red.

## What I ran (through `heavy` and `tui05-iso.sh r27a`)

| Command | Exit |
| --- | --- |
| `npx vitest run packages/builder packages/ui` (88 files, 2808 tests), final code | 0 |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, final code | 0, 0, 0 |
| Temporary probe of `shownIn` on the real server, before and after the repairs | 0, 0 |
| The same with a field made again under a new id: its test passed, then my time limit cut the command off | 124 |
| Chromium with a trial page: drawer; real shell before and after | 0 |
| Planted faults, probe of the number of calls | as above |

Not run: `pnpm test:e2e`, `pnpm test:a11y`, the full verify. All temporary files lived in throw-away copies.

## What I read

`formulas/{shown,names,tools}`, `FormulaSection`, `RulesEditor`, `ExprWithFormula`, `ViewFilter`, `ViewEditor`, `ViewsSection`, `GroupingEditor`, `views-editor/condition.ts`, `ConditionEditor`, `lookups`, `Builder`, `store`, `source` (builder); `FormulaEditor`, `suggest`, `app-shell`, `sheet` (ui); `procedures/formulas.ts`, `draft-policy.ts`, part of `procedures/builder.ts` (server); `resolve.ts` in parts (config); `formula/env.ts` (records); part of `check/resolve.ts` (formula); the builder contract; the tests of the step.
