# TUI02S02a · Conditions: types, stored and unfinished cases, and the tests (tests only)

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). This step runs no full verify (its tests are red by plan); its proof is under "Done when".

## Outcome

The specification of the condition functions exists as types and tests before the functions do: which stored conditions the lines can show, which are kept, which edits are unfinished, what the engine refuses, and which words come out. TUI02S02b makes them pass and may not edit them. KU2a and KU2b of the track are counted on these cases.

## Read

- autobuild/steps/TUI02-CONDITION.md (binding, whole); autobuild/steps/TUI02-DESIGN.md (sections 2, 7, 8)
- packages/permissions/src/vars.ts lines 60 to 300 (what `expandRoleVars` refuses and what an empty list does); docs/contracts/permissions.md 1.3 to 1.5; packages/permissions/test/vars.test.ts (shapes to borrow)
- packages/builder/src/forms/expr-rules.ts; packages/builder/test/forms/{expr-editor.test.tsx,helpers.tsx}; packages/builder/test/roles-editor/scoped-roles.test.ts
- packages/server/test/procedures/access-explain.test.ts lines 380 to 545 (real answers with their `path`)

## Owns

- packages/builder/src/condition/types.ts (new, exactly the block "Types"); packages/builder/src/condition/{model.ts,words.ts,words-entry.ts} (new) as signatures only: each function throws `new Error('built by TUI02S02b')`, so that types, lint and collection work; packages/builder/test/condition/{cases.ts,cases.test.ts,model.test.ts,words.test.ts,entries.test.ts} (new)
- packages/config/src/index.ts (re-export of `ROLE_VARIABLES` and `parseRoleCondition`; the builder may not import `@erp/permissions`, `.dependency-cruiser.cjs`)

## What the tests fix

- `cases.ts` as the section "Cases" of TUI02-CONDITION.md says: `KEPT_CASES` (every operator and field type once, each role variable where it may stand, `user.groups`, lists that mix ids and variables, `not`, groups three deep, a field compared with a field, an unknown field, a value of the wrong type, members in another order, an empty `or` and `and`, 200 entries in one list,
  `ne` with `user.primaryOrgUnit`, a negated group over `user.orgUnits`), `KEPT_RULES`, `OPEN_CASES`, `REFUSED_CASES`.
- `cases.test.ts` checks the cases against the engine and passes in this step: `parseRoleCondition` accepts every `KEPT_CASES` entry marked as readable and refuses every `REFUSED_CASES` entry; the counts of the design file hold; names are unique.
- `model.test.ts`, `words.test.ts`: `toLines`, `fromLines`, `treeOf`, `treeOfLines`, `idsIn`, `mayReachAll`, `sentenceOf` as TUI02-CONDITION.md defines them, both ways for every case; no sentence holds a UUID, with full names, with no names and with `null` values; what `fromLines` builds is never refused by `parseRoleCondition`.
- `entries.test.ts`: `model.ts` and `words.ts` reach no React; `words-entry.ts` reaches no `react-querybuilder`, Puck, store or API client (over the module graph, as `packages/formula/test/imports.test.ts` does).

## Done when

- `pnpm test packages/builder/test/condition/cases.test.ts packages/config/test/access-rules.test.ts` passes
- `pnpm exec vitest list packages/builder/test/condition` lists the tests of all four files, at least 150 together; those of `model.test.ts` and `words.test.ts` fail only with "built by TUI02S02b"; typecheck, lint and check are green
- each expectation can be traced to a sentence of TUI02-CONDITION.md or a line of `vars.ts`; what the interface left open is settled in the test and said under `Settled:`
- this step runs no full verify: its own tests are red by plan until TUI02S02b, which is the very next step

## Out of scope

- The functions, components, texts.

## Working

Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. Today's shell has no registry yet (TUI01 builds it): each entry and route stays one line marked `TUI01:`.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and one full verify (section 8, "For the reviewer").
