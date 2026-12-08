# Spec of track T09B: saved views and the query builder

Part 9 of `docs/plan/BUILD_ORDER.md`, the query builder and saved views of work group F8 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-09.md` (decisions 2.34 to 2.38, data 3.5,
server and client 4.5, isolation section 5, frozen clauses section 6, interfaces 10.3); it holds
the exact names and this spec points at its sections. Step ids `T09BS01` to `T09BS09`.
Requirement ids `Q9.80` to `Q9.89`. No migration, no online step. Branch
`claude/final-build-t09b`.

Words: a *view* is a configuration object that saves a query over one record type: type, filter,
sort, columns, grouping and measures. The *query builder* is the form in the builder that writes
it. A block that *names* a view reads its data through it.

## Where the track starts

Needs T04 (format 2 of the configuration, the kind table and feature rules of
`builder.draftApply`, `GRANT_KEYS` with `config.edit.pages`, the builder and its preview, the
settings form with `x-widget`). Read the merged code of T04 before planning: `packages/config`
(`OBJECT_KINDS`, the format schema, references, stack issues, `resolveConfig`), `packages/builder`,
`packages/server/src/procedures/builder.ts`. Blocks read data through `@erp/blocks` hooks
(`useRecords`, `useTotals`); `RecordsQuery` and `TotalsQuery` are in `packages/blocks/src/contract.ts`;
the runtime provider in `packages/runtime/src/data/`. Filters are expressions of version 1
(records.md §4). If T08C is on `main`, it has added the kind `workflow` to the same files: add
`view` beside it and take the next free clause number. From T00: `pnpm contract:record` and record
lines, `node tools/checks/frozen.mjs --reviewed`, KPI commands, `pnpm accept:run`.

## Requirements

- **Q9.80 The kind.** `view` in `OBJECT_KINDS`; `ViewBody` (design 4.5) with a strict schema;
  references (`typeId`, every field, `roles`); issues `missing_ref`, `invalid_condition`,
  `invalid_view` (`measure_needs_number`, `group_without_measure`, `field_of_other_type`); every
  format-2 document stays valid; the fixture `packages/config/fixtures/v2/tenant-views.json`
  opens.
- **Q9.81 Editing.** `builder.draftApply` needs `config.edit.pages` for an operation on a view and
  refuses it with `feature_off` without `views.core` (new key, off).
- **Q9.82 Views in the result.** `ResolvedConfig.views?` by the keep rule of design 2.36 (feature,
  roles, record type kept, every named field live, of the type and not hidden); absent when none
  is kept; ordered by key, then id. `resolve-cases.json` still passes unchanged.
- **Q9.83 Frozen clauses.** configuration.md §1.2, the new body clause, §4.2, §4.3 and the new §5
  clause (design section 6), each with its record line, the manifest updated, independent review.
- **Q9.84 Blocks read views.** `RecordsQuery` and `TotalsQuery` take `viewId`; `useView`;
  `expandView` in the runtime turns a view into the `records.list` or `records.totals` query with
  the block's own filter joined by `and`, or the error `view_unavailable`; `list`, `board`,
  `chart` and `figure` take `viewId` (version + 1, identity `migrate`) and show "This view is not
  available to you" when it is absent.
- **Q9.85 The query builder.** `packages/builder/src/views-editor/` (design 4.5, 2.38): type,
  columns, filter rows with "all" or "any" and the operators and operands of the design, sort,
  grouping and measures, roles, the `indexed` flag of each field, the live preview; `rowsToExpr`
  and `exprToRows` round trip, and an expression the rows cannot show opens in the JSON panel; the
  settings widget `view`; a "Views" entry in the builder. Catalog namespace `views`; keyboard and
  screen reader use; `start`/`end`.
- **Q9.86 Permissions.** `packages/config/test/views-resolve.test.ts` (the three cases of design
  section 5 for T09B, and a view on a type the user cannot see) is in `tools/kpi/k2.mjs`; KC7
  holds.
- **Q9.87 Release.** The four blocks raise their version, so the release raises
  `MIN_CLIENT_BUILD` (`docs/RUNBOOK.md`); the step that closes the track writes it in the release
  notes of `docs/BUILD_REPORT.md`.
- **Q9.88 Documents.** Added lines only: `docs/ARCHITECTURE.md` section 8 (the kind, the result
  member, the expansion in the runtime), `docs/HOWTO.md` ("Use a view in a block"),
  `docs/BLOCKS.md` (`viewId` on the four blocks), `docs/THREAT_MODEL.md` (a view as a way to learn a
  hidden field), `docs/DECISIONS.md` (record lines).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K2 permission matrix | 100 %, the views file included | `pnpm kpi:k2 --gate` |
| KC7 a view naming a hidden field given to that user | 0 | `pnpm test packages/config/test/views-resolve.test.ts` |
| K7 configuration fixtures | all open, the new one included | `pnpm kpi:k7` |
| K1 isolation | 0 leaks (no table, no procedure added) | `pnpm kpi:k1 --gate` |
| K3 list speed | not worse (a view is an ordinary query) | `pnpm kpi:k3` |
| K6 first load | not worse (the editor sits in the builder bundle) | `pnpm kpi:k6` |
| K5 | not worse | `pnpm kpi:k5` |
| KA browser suite | 100 % pass | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical | `pnpm test:a11y` |

## What changes for people using the app

Nothing until staff switch on `views.core`. Then people who build pages get Views in the builder:
a form to save "open deals over 10,000 in my region, by stage" once and use it in lists, boards,
charts and figures. Everyone sees only the views whose fields they may see. One refresh prompt
when the release ships.

## Frozen clauses changed

`docs/contracts/configuration.md`: §1.2, a new body clause, §4.2, §4.3, a new §5 clause (design
section 6). No frozen test file changes; `format.test.ts` keeps refusing an unknown kind.

## Out of scope

- Views as a source of the public API; server-side `records.list({ viewId })` (design 2.35).
- Nested condition groups in the form (the JSON panel covers them).
- Marking unindexed fields by the size of the type (needs T02B's counts; the preview shows the
  guard's refusal).
- Pre-computed totals for views (TS9).

## Decisions taken by default

Each is decided in the design with its reason.

- A view is a configuration object of kind `view`, edited with `config.edit.pages` (2.34).
- The browser expands a view into an ordinary query; the server gains no path (2.35).
- A view that names a hidden field is not given to that user (2.36).
- Four blocks take `viewId`, raising their version (2.37).
- The query builder is a form with one level of "all" or "any" (2.38).

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T09BS01 | The kind | build | `view` in `packages/config` (contract, schema, references, issues), the fixture; the kind row and feature rule in `builder.ts`; feature key `views.core`; `packages/config/test/view-kind.test.ts`; configuration.md §1.2, body clause, §4.2, §4.3 with record lines. Proven by `pnpm test packages/config`, `pnpm test:contract`, `pnpm kpi:k7`, `node tools/checks/frozen.mjs` | opus, high | opus, high | Q9.80, Q9.81, Q9.83 |
| T09BS02 | Views in the result | build | The keep rule in `resolveConfig`; the new §5 clause with its record line; `packages/config/test/views-resolve.test.ts` and its line in `tools/kpi/k2.mjs`. Proven by that test, `pnpm test:contract`, `pnpm kpi:k2 --gate` | opus, high | fable, high (permissions: what a user is given) | Q9.82, Q9.83, Q9.86 |
| T09BS03 | Blocks read views | build | `packages/blocks/src/contract.ts`, `hooks.ts` (`useView`), `packages/runtime/src/data/views.ts` (`expandView`) and its use in the provider; `viewId` on the four blocks with version and `migrate`; `packages/runtime/test/views.test.ts`, `packages/blocks/test/view-settings.test.ts`. Proven by those tests | opus, high | opus, high | Q9.84 |
| T09BS04 | The query builder | build | `packages/builder/src/views-editor/` (`ViewEditor.tsx`, `filter-rows.ts`), the `view` widget, the builder entry, namespace `views`; `packages/builder/test/views-editor/*.test.tsx`. Proven by those tests, `pnpm kpi:k6` | opus, high | opus, medium | Q9.85 |
| T09BS05 | Browser suites | test | `e2e/views.spec.ts` (build, publish, use in a list, a second user without the hidden field does not get it), `e2e/a11y/views.spec.ts`. Proven by `pnpm test:e2e`, `pnpm test:a11y` | sonnet, high | opus, medium | Q9.84, Q9.85 |
| T09BS06 | Harden | harden | Every case present and passing; repairs left by reviews; the review reads the keep rule and the expansion end to end. Proven by `pnpm kpi:k2 --gate`, KC7, `pnpm test:contract` | opus, high | fable, high | Q9.80 to Q9.86 |
| T09BS07 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k6,kpi:k7 --strict` with KC7 added to `tools/accept/suites.json`; K5 read once | sonnet, medium | none | all |
| T09BS08 | Release note | docs | `MIN_CLIENT_BUILD` named in the release lines of `docs/BUILD_REPORT.md` and `docs/RUNBOOK.md` | sonnet, medium | sonnet, medium | Q9.87 |
| T09BS09 | Documents | docs | The added lines of Q9.88 | sonnet, medium | sonnet, medium | Q9.88 |

Order: S01, S02, S03 (S03 needs S02's result member), S04 (after S01 and S03), S05, S06, then S07,
S08, S09.
