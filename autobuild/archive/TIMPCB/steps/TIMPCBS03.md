# TIMPCBS03 · Stages, tags, pipelines and the template hints

## Outcome

The stages of the old system land in the one field that holds the stage, whatever that field is called there: equal
labels meet, won goes to won, lost to lost, and the rest is added. Tags land in the tag field. Several pipelines
become one more choice field. Which fields those are is data of the template, so no word of the CRM enters `packages/`.

## Read

- autobuild/SPEC.md: Q40.510, Q40.511, "Corrections of the review" 7, "Settled by the plan review"
- docs/design/part-40-settings.md: P8, P9; docs/design/part-40.md: M15
- packages/server/src/intake-setup/ (all files), packages/server/test/intake-setup/support.ts and match.test.ts
- templates/crm/objects/deal.json, contact.json, company.json, lead.json, task.json (keys, option ids)
- tools/checks/no-crm-code.mjs (what the check refuses in `packages/*/src`; tests may name the template's types)

## Owns

- packages/server/src/intake-setup/stages.ts, template.ts; the calls to them in match.ts, exports in index.ts
- templates/crm/intake/setup.json (nothing else in that folder: other tracks add their own files)
- packages/server/test/intake-setup/{stages,template}.test.ts
- docs/DECISIONS.md: lines `- TIMPCBS03: ...` at the very end, under `## Final build, track TIMPCB` (add the heading if it is missing)

## Do not change

- Everything outside "Owns", above all `packages/builder/src`, `packages/config`, `templates/crm/objects`, `tools`,
  `packages/server/test/limits` and every frozen contract. The checks passed on 21 December 2026 with this folder
  added, so no shared list needs a line; if one turns out to, stop and report it.
- Do not create or import `packages/intake`, `packages/intake-files`, `packages/intake-docs` or
  `packages/server/src/intake`: other tracks build them now. `autobuild/steps/timpcb-checks.mjs`: read it, never edit it.

## Interfaces

**templates/crm/intake/setup.json**: `{ "version": 1, "types": { "<type key>": { "stage": { "field", "won", "lost" },
"tags": "<field key>", "owner": "<field key>" } } }` with exactly: `deal.stage` (options `won`, `lost`), `contact.tags`,
and the owner's field `deal.owner`, `contact.owner`, `company.owner`, `lead.assignee`, `task.assignee`.

**template.ts**: `parseTemplateHints(data: unknown): { ok: true; hints: TemplateHints } | { ok: false; issues: string[] }`.
It is a shape check with zod (strict: an unknown member is an issue; keys match `KEY_PATTERN`; at most 200 types)
of data the caller hands in; it never throws. It loads no file: the review of the design (line 7) wants the file
handed in as track TIMPP hands in `concepts.json`, by the code beside the template's own reading, and no second
loader. TIMPP is not built, so its loader does not exist yet; say in the report under `For TIMPC:` that TIMPC takes the
parsed file from there. The tests read the file with `readFileSync` below `templatesDir` of tools/seed/templates.mjs.

**stages.ts** and the changes in `proposeSetup`:
- A wish with `role: 'stage'` whose owner is an existing type (also one a type item maps to) with a stage hint, and
  whose hint's field is in `live` as a `choice` or `multiChoice`: `map` to that field, whatever name and type the wish
  has, before any other matching; that field is then taken for ordinary wishes.
- **All stage wishes of one owner share one field**, with a hint or without (P8: never one stage field per pipeline). Without a
  hint, or on a new type, the first takes the ordinary way (`create`, or `map` by the rounds) and the others are `map` with `mapTo` its
  `objectId` or its field, and `order: 'last'`. All share one plan of options.
- `reviseSetup` follows the same rules: a type switched to `map` moves its stages to the hint's field; the first stage wish set to `leave`
  makes the next one the first.
- Options: by label first; then `outcome: 'won'` to the hint's won option and `'lost'` to its lost option, if the field
  has them (`pick` of `planOptions`); the rest is added in order. Note `shared_stage` when two wished stages met by
  label, not when won met won. `order: 'last'` when something is added. `proposeSetup` cannot know whether the person
  can read a record of the type (P8 "first"), because its signature is fixed; TIMPC sets `order: 'first'`. Record this.
- A stage wish whose options would bring the shared field above 200 is an ordinary field of its own, with `too_many_options`. A hint
  whose field is not visible counts as no hint. Nothing is ever removed or renamed.
- `role: 'tags'`: the same with the hint's tag field, wanted type `multiChoice`, no won and lost.
- `role: 'pipeline'`: an ordinary choice field that is matched by its label or by the key `pipeline`; fewer than two
  different options: `leave`, since one pipeline needs no field. When new, its key is to be `x_pipeline`:
  export `baseName(wish, label)` for TIMPCBS04, which gives `pipeline` for this role and else the label.
- An `owner` hint is only data for track TIMPCP; nothing here reads it.

**Existing code first** (builder rule 14): before writing a piece that is not specific to this product, look at
this repository, then at the installed packages, then once at the npm registry; the report's `Rule 14:` line
says what was looked for and used. (zod is installed and does the shape check.)

## Working on this machine

- `pg_ctlcluster 16 main start` first (safe to repeat; the test run needs the database although this code does not).
- While you work: `pnpm test packages/server/test/intake-setup` (about 20 s). `pnpm typecheck`, `pnpm lint` and
  `pnpm check` (about 1 minute each) may run side by side. `node tools/verify.mjs --only ...`, which the gate uses, may not:
  each start empties `.tmp/verify`, and it takes one phase a call. Formatting: `pnpm exec biome check --write <paths>`.
- When all is done, one full `pnpm verify` to its end, and nothing beside it. It takes 1,000 to 1,400 s here, more than one
  call may last: start `pnpm verify > /tmp/TIMPCBS03-verify.log 2>&1; echo "exit $?" >> /tmp/TIMPCBS03-verify.log` in the
  background (limit at least 1,800,000 ms) and wait with repeated calls of
  `timeout 580 sh -c 'until grep -q "^exit " /tmp/TIMPCBS03-verify.log; do sleep 10; done'; tail -3 /tmp/TIMPCBS03-verify.log`.
  Which files failed: `node -e "const j=require('./.tmp/verify/vitest.json');console.log(j.testResults.filter(f=>f.status!=='passed').map(f=>f.name))"`.
- **The `Verify:` line.** The gate wants this in your report, alone on its line, exactly: `Verify: exit 0`. Only a run
  that ended with 0 gives it. A failure is yours to look at: repair it if this step caused it; if it is a time
  limit outside the step, run that file alone, run the full verify again, and say so.
- **Reviewer:** the gate looks at what you changed in the working tree. A file outside `autobuild/` and `docs/`: run the full
  verify again the same way and put `Verify: exit 0` in your review. Only files under `docs/`: run
  `node tools/verify.mjs --only check` and put `Verify: documents only, check exit 0`. Nothing: no such line. Never write a
  line for a run you did not make.

## Done when

- `node autobuild/steps/timpcb-checks.mjs tests 95 'stages:>=11' 'tags:>=2' 'pipeline:>=3' 'hints:>=8' 'review 7:'` exits 0
- `stages:` on the CRM template: "Qualified" meets the existing option; "Closed won" goes to won and "Closed lost" to
  lost; "Demo booked" is added; a field labelled "Deal stage" still maps; two pipelines that share "Demo booked" give
  one new option and `shared_stage`; no won option in the field, 200 options reached
- `stages:` a new type with two pipelines that share a stage: one `create`, one `map` to its `objectId`, the shared stage one id; the same on
  an existing type without a hint; `reviseSetup` after the new type is mapped to `deal`: both map to its stage field, won to won
- `stages:` a second run on the result (hand-written operations through `applyBatches`) adds no option
- `hints:` every type, field and option named in setup.json exists in the template, with a fitting type (`choice`,
  `multiChoice`, `user`); at least eight broken inputs (null, an array, `__proto__`, a wrong version, an extra member) give issues
- `review 7:` a test reads the sources of `packages/server/src/intake-setup` and finds no file access and no `templates/`
- `... types`, `... pure` and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (one after another) exit 0
- the report has `Rule 14:`, `Settled details:`, `For TIMPC:` and the `Verify:` line

## Out of scope

- Reading a platform's pipelines or a plan (TIMPC); operations (TIMPCBS04); `concepts.json` and profiles (TIMPP).
