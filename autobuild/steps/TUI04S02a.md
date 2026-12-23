# TUI04S02a · The section Workflows: list, new, duplicate, remove, on and off

Read `autobuild/SPEC.md` section 6 first: how the gate, the one full verify, the report and the reviewer work. This step builds its screens in the design of `autobuild/designs/vanyre/`; the measures are in the spec's section 4, no builder opens the mock-ups.
Paths: `B/` is `packages/builder/src/`, `W/` is `packages/builder/src/workflow-editor/`.
Depends on: TUI04S01. Requirements: QU04.1.

## Outcome

The builder has a section "Workflows": the draft's workflows in a list, a new one from five starting points, duplicate, on and off, remove. A change the server refuses is said in our words. The draft store remembers what was refused, under the name TUI02 uses too.

## Read

- autobuild/SPEC.md sections 2.3, 2.5, 4 (general, measures), 4.1 ("List", "A feature that is off", "Staff"), 5 (rows "TUI02", "Builder files")
- packages/builder/src/{sections.ts,source.ts,store.ts,Builder.tsx,context.tsx}, schema-editor/SchemaEditor.tsx (style), forms/{index.ts,parts.tsx}; W/{list,ops}.ts
- packages/workflow/src/editor/{starters,offers}.ts; packages/builder/test/schema-editor/helpers.tsx (`memorySource`, its `refuse`), test/access/access.test.tsx
- packages/i18n/src/init.ts, packages/i18n/test/i18n.test.ts (the list of namespaces); `git show origin/claude/final-build-tui02:autobuild/steps/TUI02S08b.md`, only its paragraph "Builder"

## Owns

- W/{Section,Workflows,WorkflowList,NewWorkflow,RefusedNote}.tsx, W/trigger-words.ts (new); one line in B/sections.ts
- B/source.ts: `BuilderApi` gains `Partial<Pick<TenantApi, 'workflows' | 'people' | 'connections'>>`; B/store.ts: the two members below; B/Builder.tsx: one condition (below)
- packages/i18n/src/init.ts and its test (namespace `workflowEditor`), test/access/access.test.tsx (one section more), packages/builder/test/workflow-editor/{helpers.tsx,section.test.tsx,refused.test.tsx} (new)
- `packages/i18n/locales/en.json` (`workflowEditor:list.*`, `workflowEditor:new.*`, `workflowEditor:refused.*`, `builder:sections.workflows`) and the generated `ar-XB.json` (`pnpm i18n:test-language`); lines at the end of `docs/DECISIONS.md`

## Do not change

- What the step's `protect` list holds: the frozen contract tests, `docs/contracts`, migrations, `docs/design`, `docs/plan`, `docs/REQUIREMENTS.md`, feature keys, plans and templates, `tools/checks`, the configurations of the test runners, the shell and its tokens (TUI01), the blocks `form` and `detail` (TUI09), `autobuild/` except your report.
- The logic of the spec's 2.3 (`packages/workflow/src`, `W/{list,ops,issues,button}.ts`): use it; a second copy is refused at the review. Proven wrong there: repair it with a test that shows it, and say so.

## Interfaces

- `DraftStore.refused: readonly DraftIssue[]`: **exactly TUI02's member**: the issues of the last publish or change the server refused, kept after the reload, emptied by the next success. When it is in the tree already it is used, not written again. Beside it our own `refusedCode: string | null`: the error's code, for `CONFLICT` its `reason` (`draft_rev`, `stale_base`), set and emptied with it; TUI02 needs none and nobody else may read more into it.
- `RefusedNote` says the refusal in the section: `feature_off`, `draft_rev` ("Somebody changed the draft; this is how it is now"), `FORBIDDEN`, a read-only workspace, a lost connection, a body the format refuses, else a general sentence. While our section is open `Builder.tsx` leaves out its own line `builder-error` (English and codes): that one condition, nothing else there.
- `Section.tsx` is all that `sections.ts` imports: it loads the rest with `lazy` inside its own `Suspense`.
- `triggerWords(t, trigger, lookups, lang)`: the sentence of the list and of S02b's card; times with `Intl`, the zone named.
- Keys from `workflowAddOps(…, prefix)` with `useKeyPrefix()` (a template's keys do not start with `x_`). Ids from `newId()` of `@erp/db/id`. Every change goes through `store.applyOps`.
- `Workflows.tsx` holds which workflow is open; S02b draws it. Until then "Open" marks the row.

## Done when

- `pnpm test packages/builder/test packages/i18n` passes, with: the list's facts for the four trigger kinds, problems counted, empty, read-only; each of the five starting points (offered by feature, what it asks for, off and without steps, the operation sent); duplicate (fresh ids, off, name marked as a copy); remove asks; switch
- a refused change: `feature_off`, `draft_rev`, `FORBIDDEN` and an unknown code each have a text from the catalog, no English of the server and no path or code on screen, the list shows the draft as it is; `refused` is kept by the reload and emptied by the next success
- the section shows only with the grant and the feature; a store without our section open behaves as before (existing tests unchanged)
- with the keyboard alone: new, duplicate, remove; the focus after a removal is on the next row or on "New workflow"
- at 390 px the list is cards and nothing scrolls sideways
- `pnpm bundle:report` exits 0; its shell size is in the report
- the full verify, proven as section 6 says (`verified`)

## Out of scope

- The page of one workflow and the check (S02b). A refused publish as cards (S09b). Browser tests (S10).
