STATUS: BLOCKED

Merge of main 287ac68c80 into `claude/final-build-tui02-e-a`, 30 December 2026. **This is the state at the end of phase 1: text work only. Nothing was type-checked, tested, built or run.** Merge commit 91bf686ec2 (parents 351a4a24c5 and 287ac68c80), then the commit of the briefs, the finding and this report. Neither is pushed. Phase 2 (below) has to pass before this report can say DONE.

Main brought TUI05 (formulas, rules, saved views, "Describe it"), TIMPVG, TIMPVM and keeper repairs 16. TUI05 was built on this track's steps S01 to S04b, so git had two merge bases (13d894911 and 162a21b79). 26 files conflicted, two of them only because main deleted `plan.json` and `state.json`.

## Decisions per conflict

- `feature-keys.ts`, `features.ts`, `api-contract/test/contract.test.ts`: main's three `intake.*` keys, then `access.tags` as the last key; the title of the test names them in that order.
- `en.json`: both sides. No key lost on either side (compared key by key); the only text both had and one changed is "Own records" (the track's). `ar-XB.json` was made by the generator.
- `FieldValue.tsx`, `FilterEditor.tsx`: main's files, which hold the track's unit value and unit filter. `packages/blocks` and `packages/runtime` are now main's without a difference.
- `ExprEditor.tsx`: main's file. The track had only added the language, which main has too.
- `condition/ConditionLines.tsx`, `words.ts`: the same code on both sides; the track's comments.
- `source.ts`: `config` (main) and `org`, `people` (track) in `BuilderApi`.
- `store.ts`: main's file with the track's `discards`. The track's own counter of refused page saves is gone: main's `refusals` is compared in the same place of `publish` and covers more. `discards` rises only after a discard that worked.
- `RolesEditor.tsx`: the track's file. Main's change (no field calculated when shown in a condition) is built into `typeViews`; `wordFields` keeps the names of such fields for the words of a stored rule.
- `schema-editor/model.ts`, `FieldForm.tsx`, `SchemaEditor.tsx`: main's formulas, numbering, "Show when" and merging of others' changes, with the track's unit type and default, tags, what a tag touches, focus and refusal. **The form of a field stands where main has it, in a row under its field**, not below the table; main's test asserts that place and the phone width.
- `e2e/org-units.spec.ts`, `e2e/a11y/org-units.spec.ts`: main's. `e2e/access-rules.spec.ts`, `e2e/README.md`: the track's.
- `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`: both sides, main's first. What main already held of this track's sections was not written twice. Five new lines on this merge.
- `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`: as in the track.

## Silent joins

Repaired:

1. `ConditionEditor.tsx` came out of git with **two** effects for a change of language, one from each side. The track's is taken out; main's does the same and also writes the readable amounts of unfinished lines anew.
2. `rebased` (main) treated tags as one piece: saving a form could have dropped a tag that somebody else had just set. Tags are merged one by one now (`rebasedTags`, new test).
3. An amount without a currency is no longer read as euro (main). In the role editor it is therefore an unfinished line, held like the others; one sentence says to write the currency.
4. What a tag touches: a field that is or was calculated is judged by the stricter effects only, also while the formula is being added or taken out in the form.
5. `fieldBody`: the members of the track beside main's rule for calculated fields and for types this build does not know.

Read and found right without a change: the AI help asks for no proposal while a condition is unfinished (`store.invalid`); `ProposalView` names a change of tags and calls the unit default "other"; the lists of keys in `testing.ts` and `billing/support.ts`; the seed; the check of the seed's keys.

Seen and left, both main's own decisions, for the later steps: the filter of a saved view shows no names of units or people (TUI05S13), and a chart grouped by a unit says "unnamed" (`chart/names.ts`), although the unit lookup exists.

`Changed tests:`
- `builder/test/roles-editor/amount-currency.test.tsx` (main's): asks the condition editor in place of the expression editor. Every assertion on what is stored is the same; that publishing waits is new.
- `builder/test/roles-editor/read-fields.test.tsx` (main's): the stored rule is shown in words that name the field, not as text; one title says so. That it is stored unchanged is still asserted.
- `builder/test/schema-editor/field-unit.test.tsx` (track's): the calculated field is a body of its own, since main lets it have no default, numbering or unique values. All members of the schema are still covered.
- `builder/test/schema-editor/formula-section.test.tsx` (main's): `onSubmit` answers a promise. `model.test.ts`: one case added.
- `builder/test/forms/expr-editor.test.tsx`: main's form of a case both sides had changed the same way.

## Phase 2 must run

1. `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`; `pnpm typecheck`, `pnpm lint`, `pnpm check`.
2. `node tools/checks/frozen.mjs --reviewed`; `pnpm i18n:test-language` and `pnpm api:openapi` must change nothing. (`node tools/contract/record.mjs` said "nothing to record".)
3. `pnpm test` over packages builder, blocks, runtime, config, i18n, api-contract, ui, tools/seed, apps/client, apps/admin; of server: procedures, permissions, isolation, billing, assistant, ai, shell, print; of server-admin: overrides, plans, templates. First of all `packages/builder/test/{roles-editor,schema-editor,condition,forms,store,views-editor,assist}`.
4. Browser: `access-rules`, `builder-roles`, `builder-many-roles`, `builder-schema`, `builder-flow`, `org-units`, `admin/templates`, and `a11y/{access,org-units,formulas,views,ai-builder,template-assist}`. Look at the pictures `field-editor-unit` and `field-editor-tags`: the form stands in another place now.
5. `node autobuild/steps/tui02-checks.mjs moved`; `pnpm bundle:report` here and in a clean worktree of 287ac68c80; the number into `MEASURED` when it differs from 348.26 kB by more than 0.05; then `shell 1.5`.

Most likely to be red: tests that read the whole text of a role's action (the sentence on the currency is new there), and tests of the form's focus.

## First load

Measured by others, not here: main 287ac68c80 says 348.26 kB in its `kpi.json`; bundle 11 reads 348.31 kB. The limit is 350 kB and stays. **1.69 to 1.74 kB are left for all open steps and for main together**, where the plan had 3 kB. Main holds S01 to S04b, so the track's own part over main should now be small (the key and some classes); phase 2 has to show it.

| Step | What it means |
| --- | --- |
| S08a, S08b | allowance 1.5 ends at 349.76 to 349.81 kB; if they used it, 0.2 kB would be left for nine steps. Only classes and the `printPage` check; aim 0.1 kB each |
| S09, S10, S15, S19 | bring nothing |
| S11, S12a | the name of a namespace; the page is a chunk |
| S12b | the largest: a hook and a prop, about 0.2 kB; put nothing else beside them |
| S13, S14 | a sentence of the error page; the pages are chunks |
| S15a, S16, S17 | repairs only: nothing into the first load |
| S18 | over 350 kB is `Not met: K6`, whoever brought it |

What can move out, by reading; no gain was measured:

1. `packages/runtime/src/data/RuntimeDataProvider.tsx` imports the access of history, time line, inbox, meetings, reports, data sources and printing at once. Each serves blocks that are loaded on demand, so it can come with them. Probably the largest gain, but the file is shared and main's: it needs a step of its own and the board.
2. The classes only the builder uses can stand in a stylesheet of the builder's chunk.
3. `expandView` and the hook of the unit lookup are needed only once a block asks for them.

## Corrected briefs

`TUI02-DESIGN.md` (first load; a list of what main 287ac68c80 changed; taken names), S08a (`draftModes`, `tagsInUse`), S08b (where the store records a refusal), S09, S11, S13, S14, S16, S18 (numbers), S12b (the buttons stand in `detail/Actions.tsx`, which wraps), S17 (what to read; the new ways to change a tag), S19 (the example of the condition editor), two places of `plan.json`. Not changed: S10, S12a, S15, S15a. S10, S12a, S13, S14, S15 and S15a were searched for names and numbers, not read whole against the new code.

`autobuild/FINDINGS.md`: TUI02-M3-1, the test of the monday connector. `packages/ads-wire-google/test/fields.ts` still has the old `jsonBody`; left for bundle 11.

## For the independent reviewer

- **Isolation and sign-in: nothing was joined. Permission code of the server: nothing was joined**; `config-edit-rules.ts`, `procedures/builder.ts` and `config/src/access-rules.ts` are the track's, `publishing.ts`, `resolve.ts`, `packages/permissions`, `records` and `db` are main's. **The screens that write rights were joined by hand**: `RolesEditor.tsx`, `ReachPicker.tsx`, `ConditionEditor.tsx`, `store.ts`, `schema-editor/{model.ts,FieldForm.tsx}`. That needs a review by someone who did not see this work.
- Questions for it: does an unfinished or unreadable condition ever reach the draft or a publish? Does `refusals` cover every case of the counter that is gone? Is `rebasedTags` right in every order of two people's changes? Is a stored rule on a field calculated when shown kept whole?
- **No frozen contract was joined.** `configuration.md` is the track's, the others are main's; there is no `merge of` line. The change in `contract.test.ts` is its list and title.
- The review that the merge of 5067f0a71 owes is not given by this report.
