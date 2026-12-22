# Spec of track TIMPCB: from a wished set-up to draft operations

Part 40 (`docs/design/part-40.md`). The detailed design is `docs/design/part-40-settings.md` ("the
design" below; section numbers, P and attack-case numbers are its; "core" is
`docs/design/part-40-core.md`). This track is pure code: it reads and writes no database. Step ids
are `TIMPCBS01` to `TIMPCBS06`. No migration, no feature key. Branch `claude/final-build-timpcb`.
Needs: nothing unmerged. It can start today. It does not import `@erp/intake`, which is not merged.
The chain rules are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `packages/builder/src/schema-editor/model.ts` holds the rules of the builder for new types and fields:
  `slug`, `freeKey`, `fullKey`, `addTypeOps`, `addFieldOps`, `OPTIONS_MAX`. It is browser code, which
  `packages/server` may not import. The few functions needed are written again on the server, and one
  expected file proves that both give the same operations.
- `DraftOp`, `LiveObject`, `LocalizedText`, the body schemas and `applyOps` are in `@erp/config`.
- `builder.draftApply` takes at most 200 operations a call. Tenant keys start with `x_`.
- `tools/checks/no-crm-code.mjs` refuses CRM words in `packages/*/src`.

## Requirements

- **Q40.507 Shapes.** The types of section 4.2 for this track in
  `packages/server/src/intake-setup/types.ts`.
- **Q40.508 Matching.** `proposeSetup` maps to an existing object when name and type fit, and never
  proposes a second one (P6). Equal input gives an equal result.
- **Q40.509 Fields.** Names, types, limits and languages as P7. The keys of new types and fields are chosen
  in `setupOps` from all of `live` (review line 5), not in `proposeSetup`.
- **Q40.510 Stages.** Pipelines, stage matching, order and shared labels as P8. No option is removed.
- **Q40.511 Template hints.** `templates/crm/intake/setup.json` and a shape check of it, which is handed
  the parsed data and loads no file itself (review line 7). It
  names per record type the stage field (`deal.stage`) with the won and lost options, the tag field
  (`contact.tags`) and the owner's field (`deal.owner`, `contact.owner`, `company.owner`,
  `lead.assignee`, `task.assignee`). A test proves that every name in it exists in the template (`templates/crm/objects/*.json`; `template.json` holds only its id, key and name).
- **Q40.512 Operations.** `setupOps` in the order types (with the one update per role), fields, the label
  field of a type, options, look; batches of at most 200; an object that is already published gives none.
  Over all batches every object has at most one `update` (review line 1); the label field of a new type is
  one update after its fields (line 2). `applyOps` accepts every batch.
- **Q40.513 Roles.** The only operation on a role adds the allow-all rules of the new types to a role with
  `customize` (P10): one update per role with the rules of all new types (review line 1). For one new type it
  is equal to what `addTypeOps` gives; for several, to `addTypeOps` called one after the other on the result.
- **Q40.514 The grants and features needed** are named. Grants: `config.edit.data`, `customize` for a new
  type (not `config.edit.roles`; without a new type no role changes and it is not named),
  `config.edit.pages` for the look, `config.publish`. Features: `builder`, and `builder.theme` for the look
  (review lines 3 and 4).
- **Q40.515 Hostile names.** Control characters, very long labels, labels without a letter, two labels
  with one slug, 5,000 fields: a valid result or a code, never an exception.

## Corrections of the review

From section 3 of `docs/design/part-40-settings-review.md`; they win over the design's older text. Each has
a test whose title starts `review <n>:`.

1. At most one `update` per object over all batches: one per role with the rules of all new types, one per
   field with all its new options. Tested with two new types and with one field that gets options from two
   wishes.
2. `labelFieldId` of a type of the workspace's own that has none is set by one update of that type, after its
   fields: its first text, e-mail, phone or address-of-a-page field. The shared expected file covers it.
3. A new type needs the grant `customize`, not `config.edit.roles`; a set-up without a new type changes no
   role and does not name it.
4. `setupOps` also returns the features needed: `builder`, and `builder.theme` for a look. The look is an
   `add` when no theme is published, else an `update` of the published one.
5. Keys are chosen in `setupOps` from all of `live`, fields hidden from the person included. `proposeSetup` is
   handed only what the person sees and names no hidden object; nothing says why a key got an ending.
6. `config.objects` cannot be judged from `live`: the limit stays with the builder. `setupOps` takes an
   optional number (`room`) from a caller that knows how many objects may still be added.
7. `setup.json` is handed in as data, the way TIMPP hands in its template file: nothing under
   `packages/server/src` loads from `templates/`, and there is no second loader.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIMP40 set-up | on 200 generated set-ups: 0 changes of a role beyond Q40.513, 0 doubled fields, a second run on the result gives 0 operations | `pnpm test packages/server/test/intake-setup` |

## What changes for people using the app

Nothing. TIMPC uses the code.

## Independent review

Not needed: the code is pure and applies nothing. Every step has the ordinary review. TIMPC's
independent review reads Q40.513 again.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- Reading plans, projects or the database (TIMPC). Reading what a platform lists (TIMPC).
- Pages and navigation. Removing or renaming anything.

## Decisions taken by default

P6 to P11 of the design, with their reasons there.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPCBS01 | What exists | build | A report on the builder's functions and the schemas used; `types.ts`; the folder in the lists that need it | sonnet, medium | opus, medium | Q40.507 |
| TIMPCBS02 | Names, types and matching | build | `match.ts`, `fields.ts` with tests, hostile names included | opus, high | opus, high | Q40.508, Q40.509, Q40.515 |
| TIMPCBS03 | Stages and template hints | build | `stages.ts`, `template.ts`, `templates/crm/intake/setup.json` | opus, high | opus, high | Q40.510, Q40.511 |
| TIMPCBS04 | Operations and grants | build | `ops.ts`; `test/intake-setup/type-ops.expected.json`, read by one test here and one in `packages/builder/test/` | opus, high | opus, high | Q40.509, Q40.512 to Q40.515 |
| TIMPCBS05 | Generated set-ups | harden | KIMP40: a seeded generator; `applyOps` and the draft checks over every result; repairs | opus, high | opus, high | Q40.508 to Q40.515 |
| TIMPCBS06 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE, BUILD_REPORT; the "ready" message with its `Deploy:` line (nothing to do) and the deleted-files reading | sonnet, medium | opus, medium | all |

Order: S01, then S02 and S03 in any order, then S04 to S06.
The gates of the build steps are the step's own checks plus `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and the report line `Verify: exit 0`
(`autobuild/CHAIN_C.md`, difference 8).
