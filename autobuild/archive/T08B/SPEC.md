# Spec of track T08B: the workflow format

Part 8 of `docs/plan/BUILD_ORDER.md`, work group F5 of `docs/plan/ROADMAP.md`: the format of a
workflow and its pure interpreter, as a package of its own. The design is
`docs/design/part-08.md` (sections 2.18 to 2.21 and 4.2a). Step ids `T08BS01` to `T08BS08`.
Requirement ids `Q8.20` to `Q8.27`. No migration, no online step. Branch
`claude/final-build-t08b`.

Words: a *workflow body* is the JSON a workflow configuration object holds: name, trigger,
run-as, steps. A *step tree* is the steps linked by `next` and branch members. A *scope* is what a
formula at one place may name. A *template* is text with `{{ formula }}` placeholders; *author
text* allows only `{record}`, `{actor}`, `{count}`.

## Where the track starts

Needs no other track. The package imports no workspace package, so it is built today beside
everything else. Nothing uses it yet: T08C puts it into the configuration, T08D builds the
editor on it, T08E runs it. Formulas are not parsed here (the formula language, T07B, may not be
merged): every formula check goes through a checker the caller passes in. The package's shared
lines are in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs` (also changed by T07B,
T02A and T08A: add a line, keep theirs).

## Requirements

- **Q8.20 The package.** `packages/workflow`, name `@erp/workflow`, browser-safe, imports no
  workspace package, depends on `zod` from the catalog; listed in `tools/checks/layout.mjs` and
  `.dependency-cruiser.cjs` (allowed importers: `packages/config`, `packages/builder`,
  `packages/server`). It exports exactly the names of design 4.2a.
- **Q8.21 The shape.** `workflowBodySchema` accepts the body of design 4.2a with strict objects
  and refuses any other member; ids are lower-case UUIDs; keys and `saveAs` names match
  `^[a-z][a-z0-9_]{0,39}$`; every limit of `WORKFLOW_LIMITS` is enforced where it applies.
- **Q8.22 The step registry.** `defineStepType` and `stepTypes()` exist; the eight step types of
  design 2.18 to 2.21 (`condition`, `createRecord`, `updateRecord`, `email`, `notify`,
  `approval`, `wait`, `callConnector`) are registered from `src/steps/<type>.ts` through
  `src/steps/index.ts`, each with its schema, branches, references, formulas (with purpose and
  expected type), templates (template or author text), declaration and feature key.
- **Q8.23 The tree.** `treeIssues` returns every code of design 4.2a with its path, and nothing
  for a valid body: unknown and duplicate steps, a step reached twice, unreachable steps, a
  missing `start`, too many steps, bad names, `deleted` with another event, bad schedules,
  bad templates, formulas in author text. `workflowRefs` lists every reference with its path.
  `workflowFeatureUnits` returns the keys of design 2.29.
- **Q8.24 Scope and templates.** `scopeAt` returns, for any step, the trigger's variables
  (`old` only when the trigger has `updated`, `trigger_user` except for schedules and incoming
  calls, `input` for incoming calls) and the declarations of the steps above it only, never of
  another branch. `parseTemplate` splits text and placeholders with character positions;
  `{{"{{"}}` is a literal. `workflowIssues` runs `treeIssues` and passes every formula and
  placeholder to the checker with its path, purpose, expected type and scope.
- **Q8.25 Running the tree.** `nextStep` follows `next` and branch members; `simulate` walks a
  body under given outcomes. On 1,000 generated trees of up to 100 steps, every walk ends, none
  passes a step twice, and none is longer than the step count.
- **Q8.26 Schedules.** `nextRunAt` gives the next local wall time of a schedule in its time
  zone as a UTC instant, strictly after the given time; a skipped local time (spring forward)
  moves to the next valid minute, a repeated one (fall back) fires once; tested over two years
  in `Europe/Stockholm`, `America/New_York` and `Asia/Tokyo`, for every `every`.
  `canonicalJson` sorts keys at every depth and is stable.
- **Q8.27 The format document.** `docs/WORKFLOWS.md` describes every member with an example, the
  scope rules, the template syntax, the limits and the codes; its examples are files of
  `packages/workflow/test/corpus/*.json` run as tests; `docs/ARCHITECTURE.md` and
  `docs/HOWTO.md` ("Add a workflow step type": the definition half here, the form in the
  editor, the runner in the engine) gain lines.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| Format tests | 100 % pass, the corpus and the 1,000 generated trees included | `pnpm test packages/workflow` |
| K1, K2 | unchanged (no table, no procedure) | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K6 shell size | not worse (nothing imports the package in the client yet) | `pnpm kpi:k6` |
| KA browser suite | 100 % pass | `pnpm test:e2e` |

## What changes for people using the app

Nothing. The package is not used until T08C.

## Frozen clauses changed

None.

## Out of scope

- Checking formulas themselves (T08C passes the checker built on T07B).
- The configuration kind, the editor, the engine (T08C, T08D, T08E).
- Loops, joining branches, sub-workflows.

## Decisions taken by default

- The steps form a tree; branches never join (design 2.18).
- At most 100 steps; a run executes at most 200; chain depth 5 (2.19).
- Formulas are `{ formula: string }`; templates use `{{ }}`; author text uses part 7's three
  placeholders only (2.20).
- What a formula can name (2.21): the trigger record's own fields, `old`, `trigger_user`,
  `input`, and the declarations above the step; a `deleted` trigger stands alone and names no
  field.
- Schedules are plain choices (hour, day, week, month) with a time zone, never a cron text.

## Step outline

Tier and effort are suggestions. No step builds on Fable; nothing here touches isolation,
sign-in or permissions. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T08BS01 | Package, types, shape and step registry | build | `packages/workflow` (package, `src/types.ts`, `src/schema.ts`, `src/limits.ts`, `src/steps/*.ts`, `src/steps/index.ts`, `src/registry.ts`); layout and dependency lines; `test/schema.test.ts`. Proven by `pnpm test packages/workflow`, `pnpm check` | opus, high | opus, high | Q8.20, Q8.21, Q8.22 |
| T08BS02 | Tree checks and references | build | `src/tree.ts` (`treeIssues`), `src/refs.ts` (`workflowRefs`, `workflowFeatureUnits`); `test/tree.test.ts` with one case per code. Proven by that test | opus, high | opus, medium | Q8.23 |
| T08BS03 | Scope, templates and the checker | build | `src/scope.ts` (`scopeAt`), `src/template.ts` (`parseTemplate`), `src/issues.ts` (`workflowIssues`, `FormulaChecker`); `test/scope.test.ts`, `test/template.test.ts`, `test/issues.test.ts` (a recording checker proves every formula and placeholder is passed with the right path, purpose, expected type and scope). Proven by those tests | opus, high | opus, high | Q8.24 |
| T08BS04 | Walking the tree | build | `src/next.ts` (`nextStep`), `src/simulate.ts`; `test/simulate.test.ts` with a seeded generator in `test/gen.ts` (no new dependency). Proven by that test | opus, medium | opus, medium | Q8.25 |
| T08BS05 | Schedules and canonical JSON | build | `src/schedule.ts` (`nextRunAt`), `src/canonical.ts`; `test/schedule.test.ts`, `test/canonical.test.ts`. Proven by those tests | opus, high | opus, high | Q8.26 |
| T08BS06 | Corpus and the format document | build | `test/corpus/*.json` (at least one valid and one refused body per trigger kind and per step type), `test/corpus.test.ts`, `docs/WORKFLOWS.md`. Proven by `pnpm test packages/workflow` | sonnet, high | opus, medium | Q8.27 |
| T08BS07 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,kpi:k1,kpi:k2,kpi:k6 --strict` with the suite `workflow-format` (`pnpm test packages/workflow`) added to `tools/accept/suites.json` | sonnet, medium | none | all |
| T08BS08 | Documents | docs | The lines of Q8.27 in `docs/ARCHITECTURE.md` and `docs/HOWTO.md` | sonnet, medium | sonnet, medium | Q8.27 |

Order: S01, then S02 and S05 (independent), S03 after S02, S04 after S02, S06 after S03 to S05,
then S07, S08.
