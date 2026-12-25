# TIMPCBS01 · What exists; the shapes; the test helpers

## Outcome

Someone switching to this product brings record types, fields, choices and stages of an old system. This track
turns that wished set-up into operations of the builder's draft: pure functions in
`packages/server/src/intake-setup`, used later by track TIMPC. This step gives the later ones three things: a
report that names, for each thing the track needs, the code that already does it; the types; and the helpers
with which every later test applies operations to a workspace.

## Read

- autobuild/SPEC.md (whole)
- docs/design/part-40-settings.md: P6 to P11 in section 2, the block "packages/server/src/intake-setup (TIMPCB),
  pure" and the paragraph on `setupOps` in 4.2, section 5.1
- docs/design/part-40.md: 13.1 and 13.2 (what exists, which packages)
- packages/builder/src/schema-editor/model.ts and its test packages/builder/test/schema-editor/model.test.ts
- packages/config/src/index.ts; of packages/config/src/contract.ts the parts `ObjectBodies`, `LiveObject`, `DraftOp`,
  `DraftTarget`, `ConfigStack`; packages/config/src/limits.ts
- tools/seed/templates.mjs (`readTemplate`, `templatesDir`) and lines 1 to 70 of packages/server/test/crm-template.test.ts
- packages/config/test/gen.ts, class `Rng`

## Owns

- packages/server/src/intake-setup/types.ts
- packages/server/test/intake-setup/support.ts, support.test.ts
- docs/DECISIONS.md: lines `- TIMPCBS01: ...` at the very end, under `## Final build, track TIMPCB` (add the heading if it is missing)

## Do not change

- Everything outside "Owns", above all `packages/builder/src`, `packages/config`, `templates/crm/objects`, `tools`,
  `packages/server/test/limits` and every frozen contract. The checks passed on 21 December 2026 with this folder
  added, so no shared list needs a line; if one turns out to, stop and report it.
- Do not create or import `packages/intake`, `packages/intake-files`, `packages/intake-docs` or
  `packages/server/src/intake`: other tracks build them now. `autobuild/steps/timpcb-checks.mjs`: read it, never edit it.

## Interfaces

**`types.ts`** (no function, no import but types):
- the block of design 4.2 from `WishOption` to `SetupNote`, exported, member for member as written there
  (`FieldTypeKey` is a type of `@erp/records/model`). Biome may break the lines; the check ignores that.
- `export interface StageHint { field: string; won: string; lost: string }` (a field key and two option ids);
  `export interface TypeHints { stage?: StageHint; tags?: string; owner?: string }` (field keys);
  `export interface TemplateHints { types: Record<string, TypeHints> }` (by the key of a record type).
- `export const SETUP_PROBLEMS = ['unknown_item', 'unknown_type', 'parent_left', 'target_left', 'not_fitting',
  'too_many_options', 'stale', 'id_taken', 'too_large'] as const` and `SetupProblemCode`.
- `export interface SetupProblem { key: string; code: SetupProblemCode }` and
  `export interface SetupOps { batches: DraftOp[][]; grants: GrantKey[]; features: FeatureKey[]; problems: SetupProblem[] }`
  (`features` comes from the review of the design, line 4). A comment says that the note `needs_roles_grant`
  means the grant `customize` (review line 3; the word is the design's).

**`support.ts`** (test helper, reused by every later step; no database):
- `ids(start = 1): () => string`: valid lower-case UUIDs, each different in its last five digits, the same
  sequence every time.
- `CRM`: `{ id, doc }`, the CRM template read with `readTemplate` and `parseConfigDoc`; `SMALL`: a layer of your own
  with a record type `thing` (text `name`, choice `state` with two options, label field `name`), a role `admin`
  with `grants.customize`, a role `editor` with `grants['config.edit.roles']` and not `customize`, a role `plain`
  without grants.
- `EMPTY`: the empty tenant document. `liveOf(layer, doc)`: `LiveObject[]` of `effectiveConfig`.
- `applyBatches(layer, doc, batches, limits?: Partial<ConfigLimits>)`: applies the batches one after the other with the real
  `applyOps` (`owner: 'tenant'`, `patches: true`, `base: doc`, `limits` over `DEFAULT_CONFIG_LIMITS`) and gives the new document; it throws on an empty batch or one
  of more than 200.
- `unsound(layer, before, after)`: the issues of `stackIssues` on `after` plus `changeIssues` from `before`.
- `wishes(part: Partial<Wishes>): Wishes`: the rest empty, `language: 'en'`.

**The report** has a part `Existing code:` with one line for each need, giving the file and function used or
"new, because ...": key from a label; free key; type, field and theme operations; the operation types;
applying and checking a draft; the body schemas; limits of options and texts; ids; reading a template; a seeded
generator; cleaning text of control characters; grants and features of an operation
(`packages/server/src/procedures/builder.ts`, `grantOfKind`, `featureIssue`). `packages/server` may not import
`packages/builder`, which is browser code. A part `Packages:` says for each package of design 13.2 whether this
track needs it (expected: none, as nothing is parsed here).

## Working on this machine

- `pg_ctlcluster 16 main start` first (safe to repeat; the test run needs the database although this code does not).
- While you work: `pnpm test packages/server/test/intake-setup` (about 20 s). `pnpm typecheck`, `pnpm lint` and
  `pnpm check` (about 1 minute each) may run side by side. `node tools/verify.mjs --only ...`, which the gate uses, may not:
  each start empties `.tmp/verify`, and it takes one phase a call. Formatting: `pnpm exec biome check --write <paths>`.
- When all is done, one full `pnpm verify` to its end, and nothing beside it. It takes 1,000 to 1,400 s here, more than one
  call may last: start `pnpm verify > /tmp/TIMPCBS01-verify.log 2>&1; echo "exit $?" >> /tmp/TIMPCBS01-verify.log` in the
  background (limit at least 1,800,000 ms) and wait with repeated calls of
  `timeout 580 sh -c 'until grep -q "^exit " /tmp/TIMPCBS01-verify.log; do sleep 10; done'; tail -3 /tmp/TIMPCBS01-verify.log`.
  Which files failed: `node -e "const j=require('./.tmp/verify/vitest.json');console.log(j.testResults.filter(f=>f.status!=='passed').map(f=>f.name))"`.
- **The `Verify:` line.** The gate wants this in your report, alone on its line, exactly: `Verify: exit 0`. Only a run
  that ended with 0 gives it. A failure is yours to look at: repair it if this step caused it; if it is a time
  limit outside the step, run that file alone, run the full verify again, and say so.
- **Reviewer:** the gate looks at what you changed in the working tree. A file outside `autobuild/` and `docs/`: run the full
  verify again the same way and put `Verify: exit 0` in your review. Only files under `docs/`: run
  `node tools/verify.mjs --only check` and put `Verify: documents only, check exit 0`. Nothing: no such line. Never write a
  line for a run you did not make.

## Done when

- `node autobuild/steps/timpcb-checks.mjs types` and `... pure` exit 0
- `node autobuild/steps/timpcb-checks.mjs tests 7 'support:>=7'` exits 0: a `describe('support: ...')` with at least seven
  tests: ids are valid, different and repeatable; both layers are sound; `applyBatches` adds a field to `thing`
  and `unsound` is empty; a field with an unknown target is reported by `unsound`; 201 operations throw; a raised `objects` lets
  a type with 5,000 fields through, which the default refuses (`too_large`); `liveOf`
  shows an override of a template object
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the report has `Existing code:`, `Packages:`, `Rule 14:` and the `Verify:` line

## Out of scope

- Any function of the track (TIMPCBS02 to TIMPCBS04); `setup.json` (TIMPCBS03); documents (TIMPCBS06).
