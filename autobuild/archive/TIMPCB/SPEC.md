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
  proposes a second one (P6). Equal input gives an equal result. `reviseSetup` matches again after a person's
  choice (plan review 1 to 4).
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

## Settled by the plan review

The findings and what was done with each: `autobuild/PLAN_REVIEW.md`. Where these say more than the design, they hold.

1. **Names** are compared by `nameKey`, which keeps the letters of every script; `slug` only makes keys. A match by
   key counts only for a label of which the key lost nothing. (Q40.508)
2. **Types are matched many to one**: two wished types of one name use one type. **Fields are matched one to one within
   one source** (one `owner` as the wish names it); a field of another source may use the same field. (Q40.508)
3. **`reviseSetup(items, w, live, hints, newId, chosen)`** is added to the design's functions, pure and exported. After a
   person's choice it matches the other items again; ids, keys and the items in `chosen` stay. TIMPC stores `chosen`. (Q40.508, Q40.510)
4. **A `map` item without `order` adds nothing**; its unmatched options are absent from `optionIds`. (Q40.508, P11)
5. **All stage wishes of one owner share one field**, with a hint or without. (Q40.510, P8)
6. **What is missing is read from the state**, not from what this call adds: the rules of roles and the label field are sent
   also when the type is live already. `customize` is named as long as a role update is left. (Q40.512 to Q40.514)
7. **`stale`** is a problem code more: an item names an option that its field does not have and that cannot be added. (Q40.512)
8. **`url` fits `longText`, not `text`**: 2,000 characters against 500 (`packages/records/src/model/values.ts`). Design 14.3
   allows the pair; TIMPC must not rely on it. (Q40.508)
9. The plural name of a new type follows a label the person changed. (Q40.512)
10. **The acceptance gate does not run `accept:run --only verify`**: its limit of 1,000 s is shorter than a green run here
    (`docs/DECISIONS.md`, T17PS08a). The builder of the last step runs the full `pnpm verify` to its end, the orchestrator again at closing.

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
| TIMPCBS02 | Names, field types and options | build | `names.ts`, `fields.ts` with tests, hostile names included | opus, high | opus, high | Q40.509, Q40.515 |
| TIMPCBS02b | Matching: proposing and revising | build | `match.ts` with `proposeSetup` and `reviseSetup` | opus, high | opus, high | Q40.508, Q40.515 |
| TIMPCBS03 | Stages and template hints | build | `stages.ts`, `template.ts`, `templates/crm/intake/setup.json` | opus, high | opus, high | Q40.510, Q40.511 |
| TIMPCBS04 | Operations and grants | build | `ops.ts`; `test/intake-setup/type-ops.expected.json`, read by one test here and one in `packages/builder/test/` | opus, high | opus, high | Q40.509, Q40.512 to Q40.515 |
| TIMPCBS05 | Generated set-ups | harden | KIMP40: a seeded generator; `applyOps` and the draft checks over every result; repairs | opus, high | opus, high | Q40.508 to Q40.515 |
| TIMPCBS06 | Acceptance and documents | accept | A full `pnpm verify` with exit 0; `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; the KPIs; ARCHITECTURE, BUILD_REPORT; the "ready" message with its `Deploy:` line (nothing to do) and the deleted-files reading | sonnet, medium | opus, medium | all |

Order: S01, S02, S02b, S03, S04, S05, S06, one after the other.
The gates of the build steps are the step's own checks plus `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and the report line `Verify: exit 0`
(`autobuild/CHAIN_C.md`, difference 8).
