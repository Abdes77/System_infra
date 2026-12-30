STATUS: DONE

Merge of main into `claude/final-build-tui02-e-a`, 30 December 2026, in two phases: main 287ac68c80 (TUI05 and others; text work, commit 91bf686ec2, independently reviewed), then main e7da8fba17 (TUI08; commit 0317133e72) and main b7b7de539b (pull request 304, bundle 12; commit 2d1e280586), with everything run that phase 1 left open. The full verify was not run here: the session has it run.

## Phase 2

**The merge of e7da8fba17.** Only the four files of the build's own run conflicted (`PLAN_REVIEW.md`, `SPEC.md`, `plan.json`, `state.json`): this track's versions stay. Eight more files were changed on both sides (three documents, `FINDINGS.md`, the two catalogs, `config/src/index.ts`, `server/test/billing/support.ts`); git joined them and the joins were read; the catalog was compared key by key, no key lost. No frozen contract was joined. The lockfile did not change; ten migrations ran.

**The merge of b7b7de539b**, which came into main during the tests. Seven files conflicted: `feature-keys.ts`, `features.ts` and the list and title of `contract.test.ts` (main's two `automations.*` keys, then `access.tags` last), the comments in `testing.ts` and `billing/support.ts`, `DECISIONS.md` and `FINDINGS.md` (both sides, main's first). Three migrations ran. No frozen contract was joined.

**Code changed since phase 1, for a reviewer to read:**

1. `packages/builder/src/schema-editor/model.ts`, `TagsEditor.tsx`, `FieldForm.tsx`: the tags of two people joined can be more than 20. `fieldIssues` names it (`tags`), the form says it at the tags and does not save.
2. `packages/i18n/locales/en.json`: `builder:draftMoved`, `builder:data.field.refused` (the page no longer says that what stands in the form is gone), `builder:data.issue.tags`.
3. `packages/runtime/src/data/org-units.ts`, `packages/blocks/package.json` (one more export, `./fields/units`): what orders the units is loaded beside the first answer.

4. `packages/server/test/billing/advance-support.ts` and the three files that sweep (`advance-notices`, `advance-notices.slow`, `ended-debt`): they take turns.

`Changed tests:` none lost an assertion. `field-tags.test.tsx`: one title ("in the row below it") and two new cases; `model.test.ts`: one new; `runtime/test/data/org-units.test.tsx`: one new, on code that cannot be loaded. Each new case of the tags and texts failed before the change.

**Results** on the tree with b7b7de539b, and in brackets what ran before on e7da8fba17:

| What | Result |
| --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm check`, `frozen.mjs --reviewed` | exit 0 (exit 0) |
| `pnpm i18n:test-language`, `pnpm api:openapi` | change nothing |
| builder, blocks, runtime, config, i18n, api-contract, ui, seed, `apps/client`, `apps/admin`; now also industry-packs, automations, `tools/checks`, `tools/bundle` | 16,199 tests passed (13,598) |
| server (procedures, permissions, isolation, billing, assistant, ai, shell, print, automations), server-admin (overrides, plans, templates), permissions, records | 34,912 passed, 5 skipped, 1 red, see below (34,658 passed, 5 skipped) |
| after the repair of that one: server billing and regions | 1,208 passed |
| browser, 16 files (access-rules, builder-roles, builder-many-roles, builder-schema, builder-flow, org-units, members, calendar-phone, plan-and-settings, admin/templates, a11y: access, org-units, formulas, views, ai-builder, template-assist) | all passed in one run (33 passed, one red, see below) |
| `tui02-checks.mjs moved`, `shell 1.5`, and its own 41 tests | pass |

Red before green: `packages/server/test/billing/advance-notices.test.ts`, once in the whole server run. The cause is main's: since TUI08 a second file, `ended-debt.test.ts`, runs the same sweep, and a notice is claimed once, by whichever file comes first. The two files alone side by side were red 8 times of 8; with the turn (`sweepTurn`) they are green 10 times of 10, and the slow file is green too. No assertion changed.

Red before green: `a11y/template-assist.spec.ts`, once, in the first browser run after the merge. The cause is proven and lies in this machine, not in the code: an old cache of the development server for the staff app. With that state made again the spec is red, with a new cache 8 of 8 are green, with none (as on GitHub) it is green. It is finding TUI02-M3-3.

The pictures in `TUI02-screens/` were taken again. The editor of a field stands in the table under its field, whole on a phone too.

**Documents and briefs:** the currency in the condition editor (`TUI02-DESIGN.md`, S19), the item on a formula taken out of a field (S17), the numbers of the first load (`TUI02-DESIGN.md`, S08b, S09, S16, S18, `plan.json`), findings TUI02-M3-2 and M3-3, six lines in `docs/DECISIONS.md`.

## First load

| Tree | kB |
| --- | --- |
| main e7da8fba17, five builds in a clean worktree | 349.97 to 350.00, median 349.99 |
| **main b7b7de539b**, the same | 350.02 to 350.03, median **350.02** |
| the joined tree on e7da8fba17, before and after the units moved | 350.01 and 349.83 |
| **the joined tree now**, three builds | 349.85 to 349.87, median **349.86** |

`For the chain session:` **main alone is over the limit of K6 by 0.02 kB**; its `kpi.json` still says 348.26 kB. This branch brings it back under.

The limit is 350 kB and stays, so **0.14 kB are left**, for this track and for main together. What the track itself has in the first load is small: the lookup of the units, of which 0.18 kB could go without a visible change, and the name of one key. The rest must come from code that is main's. Each option was built and measured on e7da8fba17, none is in this branch:

| Option | Less by |
| --- | --- |
| **`printPage` in `runtime/src/render/OpenPageProvider.tsx` loads `print/printPage.ts` at the press of the button** | **1.71 kB** |
| the page `/settings/device` as a chunk (`pageChunk`), like the settings pages beside it | 0.60 kB |
| the page `/accept-invitation` as a chunk (part of sign-in: needs the independent review) | 0.28 kB |
| the picker of workspaces as a chunk | 0.22 kB |
| all four | 2.88 kB |

The first is the best: one function, which TUI02S08b owns anyway. It stands in that brief now. Since S08a comes before it with 0.14 kB, **S08b, or that one change, should come first if S08a needs more**.

# Phase 1, as it was reported

What follows is the state of phase 1; its first load and its list "Phase 2 must run" are settled above.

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

## Corrected briefs

`TUI02-DESIGN.md` (first load; a list of what main 287ac68c80 changed; taken names), S08a (`draftModes`, `tagsInUse`), S08b (where the store records a refusal), S09, S11, S13, S14, S16, S18 (numbers), S12b (the buttons stand in `detail/Actions.tsx`, which wraps), S17 (what to read; the new ways to change a tag), S19 (the example of the condition editor), two places of `plan.json`. Not changed: S10, S12a, S15, S15a. S10, S12a, S13, S14, S15 and S15a were searched for names and numbers, not read whole against the new code.

`autobuild/FINDINGS.md`: TUI02-M3-1, the test of the monday connector. `packages/ads-wire-google/test/fields.ts` still has the old `jsonBody`; left for bundle 11.

## For the independent reviewer

- **Isolation and sign-in: nothing was joined. Permission code of the server: nothing was joined**; `config-edit-rules.ts`, `procedures/builder.ts` and `config/src/access-rules.ts` are the track's, `publishing.ts`, `resolve.ts`, `packages/permissions`, `records` and `db` are main's. **The screens that write rights were joined by hand**: `RolesEditor.tsx`, `ReachPicker.tsx`, `ConditionEditor.tsx`, `store.ts`, `schema-editor/{model.ts,FieldForm.tsx}`. That needs a review by someone who did not see this work.
- Questions for it: does an unfinished or unreadable condition ever reach the draft or a publish? Does `refusals` cover every case of the counter that is gone? Is `rebasedTags` right in every order of two people's changes? Is a stored rule on a field calculated when shown kept whole?
- **No frozen contract was joined.** `configuration.md` is the track's, the others are main's; there is no `merge of` line. The change in `contract.test.ts` is its list and title.
- The review that the merge of 5067f0a71 owes is not given by this report.
