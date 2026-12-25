# TAS10S02b · checkScreen: a screen checked for the person who asks

## Outcome

`checkScreen(ctx, input)` takes anything (a model wrote it, or somebody hostile) and answers either a clean `ScreenDoc`
that this person may draw, or a list of issues. It is pure: it reads the person's resolved configuration, policy and
features, never the database. **An issue never tells whether a hidden thing exists**: a hidden record type, field, view or
block and one that never existed give the same code, the same path and the same number of issues.

## Read

- `packages/server/src/assistant/screen-refs.ts`, `packages/api-contract/src/schemas/screen.ts` (TAS10S01)
- `packages/server/src/ai/builder-help.ts` lines 165 to 250 (`settingsSchema` and `blockTypesOn`, exported since S01: use `settingsSchema(entry).safeParse(settings)` and map each `issue.path` onto the block's own path. `blockIssues` there answers paths and joined messages for the builder and does not fit; do not export or copy it)
- `packages/server/src/middleware/context.ts` lines 122 to 160 (`TenantContext`), `packages/records/src/contract.ts` lines 223 to 263 (`SchemaView`, `TypePolicy`)
- `packages/records/src/store/filter-check.ts` (`filterIssue` of `@erp/records`: whether the list would take a filter for a reader from whom fields are hidden; it treats a hidden field as unknown)
- `packages/config/src/contract.ts` lines 553 to 655 (`ResolvedConfig`; `ResolvedField.unpublished`), `LANGUAGE_PATTERN` there
- `packages/server/test/assistant/screens-support.ts` (the world, `SEEN`) and `fixtures/screens/*.json` (TAS10S02a); `packages/records/src/contract.ts` lines 85 to 118 (`FIELD_TYPES`: `sortable`, `groupable`, `periods`, `totalable`)

## Owns

- `packages/server/src/assistant/screens.ts` (new)
- `packages/server/test/assistant/screens.test.ts`: `describe('checkScreen')`; additions to `screens-support.ts` and to the two fixture files if a case is missing (never a changed `ok`)
- a repair in `screen-refs.ts` or `screen.ts` if one is needed, with its test, named in the report

## Do not change

- `packages/config/**`, `packages/records/**`, `packages/blocks/**`, the contract folder of `packages/api-contract`.

## Interfaces

```ts
export type ScreenContext = Pick<TenantContext, 'config' | 'policy' | 'schema' | 'features' | 'store'>;
export type ScreenIssueCode = 'shape' | 'too_many_blocks' | 'too_deep' | 'too_large' | 'block' | 'slots' | 'settings'
  | 'filter' | 'field_type' | 'not_available';           // TAS10S04 adds the codes of the dry run
export interface ScreenIssue { path: string; code: ScreenIssueCode }   // path like root.children.0.settings.columns.1.field
export function checkScreen(ctx: Omit<ScreenContext, 'store'>, input: unknown): { screen: ScreenDoc } | { issues: ScreenIssue[] };
```

The rules, in this order for each node; at most 20 issues, in document order:

1. **Shape** by `screenDraftSchema` (which also takes a stored screen). A refused member gives `shape` at the path of the object that holds it; the member's name and value are not repeated.
2. **Block**: the type is in `SCREEN_BLOCKS` and its catalogue feature is among `ctx.features`; else `block`, the same for an invented type, for `form`, `button`, `chat` and for a feature that is off. Nothing below the node's own settings is then said of it; its children are still checked.
3. **`v`**: missing becomes the catalogue's version; any other value than that version is `settings`. An older one is refused although the browser could migrate it: its settings would be checked in one form here and drawn in another nobody checked. All versions are 1 today; prove it with a catalogue entry raised to 2, given to the walk of rule 6.
4. **Children**: `children` only where the catalogue says `slots: "children"` (figure, text); `slots` only on `tabs`, each name one of its tab ids; else `slots`.
5. **Settings** by the catalogue (a missing `variable` of `tabs` is filled in before, by rule 7: the catalogue requires it and the writer may leave it out), plus what the catalogue's JSON Schema does not hold. It lets unknown members pass at every level (checked: `{ measure: { fn: 'sum', note: 'x' }, hack: 1 }` is accepted today), so a member that no path of `SCREEN_REFS` explains is `settings` at the object that holds it. It also loses the block's own cross-checks; repeat these five: `sum` or `avg` without a `field` (figure, chart); a field in two columns of a list; a field twice in `cardFieldIds`; a field in two places of a detail's sections; a tab id used twice. Keys of a language map must match `LANGUAGE_PATTERN`. A `refused` path is `settings`.
6. **References**, by `SCREEN_REFS`, per unit:
   - *type*: it is in `ctx.config.recordTypes` **and** `ctx.policy.types[id]?.read.allow === true` (a type the person may only create is in the configuration too); else one `not_available` at the `typeId` and nothing more about this unit;
   - *field*: a name of `SYSTEM_FIELDS`, or one of that type's `fields` in `ctx.config` without `unpublished`; else `not_available`. A field of another type is `not_available` as well. Only then `types` of the table, and what `FIELD_TYPES` of `@erp/records/model` says of the field's type (system fields too): a `sum` or `avg` (a measure, or a column's `total`) needs `totalable`, a sort `sortable` or the field `id`, a grouping `groupable`, or `periods` when a `period` is set; else `field_type`. The list block drops such a total without a word, so nobody else would tell the model;
   - *filter*: `parseExpr` refuses it: `filter`. A variable other than `user.id`, `now`, `today`: `filter` (a screen has no page parameters, and a variable's name can carry text). Each id of `conditionFields` as *field* above, one `not_available` for the filter whatever the number. Then `filterIssue(ctx.schema, <type of ctx.schema>, filter, <every field of the type that is not among the visible ones>)`: `unknown_field` is `not_available`, any other reason `filter`;
   - *view*: one of `ctx.config.views` with this unit's type; else `not_available`. No block has such a setting yet: write the walk so that it takes the table and the catalogue entry as arguments, and prove this kind with a made-up entry in the test;
   - *record*: a lower-case UUID, else `settings` (whether it can be read is asked by TAS10S03 and by the dry run, TAS10S04: this function reads nothing).
7. **Ids are the server's.** The result always has a new `newId()` for every node; each tab id becomes `tab1`, `tab2`, ... with its slot renamed, and `variable` becomes `t` followed by the node's new id without hyphens (a `variable` may be missing in the input). So nothing a writer put into an id reaches a stored screen. Put this into one function, TAS10S03 uses it too.
8. **Size again** on the result, so that `checkScreen` of a result is always clean.

The input is not changed. Two calls with the same arguments give the same answer apart from the made ids.

## Done when

- `pnpm test packages/server/test/assistant/screens.test.ts` passes with `describe('checkScreen')` of at least 30 tests: every rule above with a case that passes and one that is refused; **hidden equals unknown**, for the type and for every field path of the table and the filter: the same document once with a hidden id and once with `newId()` gives deep-equal issues; the create-only type; the computed field over a hidden one; a field marked `unpublished` in a made-up configuration (defence in depth: `ctx.config` never holds one today, a preview keeps them apart in `drawn`); each flag of `FIELD_TYPES`, for a field that has it and one that has not; `v` 0, 2 and missing; every case of `settings-rules.json`; the server-only refusals (unknown members at every level, a bad language key, `recordId.var`); a system field in every place that takes one; `page.x` and `vars.x` refused; a valid screen of all eight types for the role that sees everything; the same screen for each other role; `checkScreen(result)` clean; the input unchanged (deep-frozen); garbage input (`null`, a string, a list, a cyclic object, the 100,000-level document) gives issues, never a throw.
- `pnpm test packages/server/test/ai` still passes.
- `pnpm verify` exits 0 (last section).

## Out of scope

- Reading a record (S04), cutting a screen (S03), any procedure.

## Rules for this step

- **Existing code first** (rules 14 and 15 of `autobuild/RULES.md`). The check of a block's settings, the filter check and the policy code exist and are named above. Copy nothing from n8n or from the projects `docs/SPEC.md` section 4 names; allowed licences: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. Your report has a line `Rule 14:` (what was looked for and used, or why nothing had to be) and a line `Reuse:` (the existing functions you used).
- **No change of a frozen file** (`packages/*/test/contract/**`, `docs/contracts/**`), no migration, no table, no new dependency. No code may read an environment variable at start-up: nothing here may stop a hosted app from starting.
- **Other tracks run at the same time.** TAS8 owns `packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `packages/server/src/middleware/gate.ts` and `tools/checks/assistant-actions.mjs`; TAS9 owns everything named `assistant-files` or `assistantFiles`, `packages/runtime/src/assistant/files.ts` and the word `export` before `neutral` in `packages/server/src/knowledge/model.ts`. Touch none of them. New files, keys and test names of this track carry the word `screen`.
- Never weaken, skip or loosen a test, a check or a limit. Ids come from `newId()` of `@erp/db/id`. Never write a value, title, caption or filter of a screen into a log or an error text.
- Each choice this brief leaves to you becomes one line `- TAS10S02b: ...` in `docs/DECISIONS.md`, under the heading `## Final build, track TAS10` (TAS10S01 adds it as the last heading of the file; do not read the rest of that file). One of them is given: `- TAS10S02b: built on Opus at high although it is one package (COORDINATION.md section 13 would say Sonnet): it is the wall that decides what a person may see in a screen, and the approved step outline of the spec names it so.`
- Start PostgreSQL with `pg_ctlcluster 16 main start` before any test. Last of all run `pnpm verify` once to its end (10 to 27 minutes: in the background, output to a file) and write the line `Verify: exit 0 in <s> s` in your report. When it exits with another code, repair the cause and run it again; the gate refuses a report without that line.
- **For the reviewer of this step:** run the full `pnpm verify`, `pnpm kpi:k1` and `pnpm kpi:k2` only if you changed code; then run `pnpm verify` once and write your own line `Verify: exit 0 in <s> s`. If you changed nothing, say so and name the builder's run: the gate runs the step's checks after you.
