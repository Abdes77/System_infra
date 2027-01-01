# Track TIMPC: the design against the code

Compared on 29 December 2026 at `4117a9995` (TIMPS1 and TIMPCB are in `main`). "Design" is `docs/design/part-40-settings.md`, "spec" is
`autobuild/SPEC.md`. **Where this file and the design or the spec disagree, this file wins; where a brief and this file disagree, the brief
wins.** A later step that finds another difference decides it and adds a line to docs/DECISIONS.md ("Final build, track TIMPC").

## Steps

TIMPCS01 of the spec was a report of what exists. That report is this file, so the step is not run as a report. Its id goes to the pure part of
TIMPCS04 (the wishes from plan and platform, Q40.517 and Q40.574), which was too large for one step. Three more steps are split for their size: TIMPCS04a
(save and look), TIMPCS06a (undo and revert), TIMPCS07a (the way back and the way without the builder). All other ids are the spec's. Steps run one after another, because
there is one working tree and one test database.

## Data

| # | Design or spec | In the code | Decision |
| --- | --- | --- | --- |
| D1 | migration `4010` | tenant migrations 4000 to 4006, then 4301 and on; 4010 is free, applied by name | `4010_intake_setup.sql` |
| D2 | `intake_setup.version int`, +1 on every save | a restore raises every `version` of a restored table (`records.versions.raise`); a table with a fixed key and a `version` must then stand in `EMPTY_FORMS` or `HARMLESS_KEYS`, and in `REMOVALS` because its rows are deleted for good (`packages/server-admin/src/restore/versions.ts`, `record-version.test.ts`) | no column `version`. The lock of a save is `revision uuid`, a `newId()` on every write: a value that never comes back with other content, so nothing of the restore changes. Contract: `revision` in the view, `expectedRevision` in the inputs |
| D3 | `plan_version`, `base_version`, `published_version` | only a column named exactly `version` is raised; `intake_projects.version` (the plan's) is raised, and a restore publishes the restored configuration under a new, higher number | names stay. After a restore `plan_version` no longer equals the plan's version: `save`, `ops` and `settle` answer `version` and the person proposes again (ids and choices are kept); `undo` answers `later_version`. Both are safe |
| D4 | the table has `items` only | `reviseSetup` and `setupOps` need the `Wishes` again, and `reviseSetup` needs `chosen`; source info is swept after 30 days | also `wishes jsonb`, `chosen jsonb`, `counts jsonb` (`{ more, passedOver }`). No cell of staging and no text of a row is in them |
| D5 | `plan_before`, `base_version` say how to take back | a second round replaces `items`, and `revert` must know what the settled round made | also `made jsonb`: by item the object, the options and the look the last settled round made |
| D6 | core's "plan_version" of a project | the column is `intake_projects.version`, in code `project.planVersion` | use `planVersion` |
| D7 | at most 500 items | a plan may name 50 tables of 200 new fields | the first 500 wishes in a fixed order, and at most 1 MiB of `wishes`; `more` says how many are left, a further round brings them |
| D8 | "lives with its project" | `jobs/intake-sweep.ts` deletes the rows of a removed project in part 6 (`sweepRemoved`, `project.delete`) through `deleteRows`; part 5 is the ledger | the row of `intake_setup` goes in the same commit as the `intake_projects` row |

## Procedures

| # | Design or spec | In the code | Decision |
| --- | --- | --- | --- |
| D9 | `builder.publish` and `.rollback` in `builder.ts` | they stand in `procedures/publishing.ts`; `config-edit-rules.ts` is in `packages/server/src/` | neither `builder.ts` nor `publishing.ts` is changed; tests call the procedures |
| D10 | `CONFLICT` `not_published` with the item keys | `IntakeConflictError` carries a reason only; `conflictDataSchema` has `reason` and `fields: string[]` | the keys go into the existing `fields`; `IntakeConflictError` gets an optional second argument. `errors.ts` does not change |
| D11 | settle: "then `savePlan`" | `savePlan` is a commit of its own; its `ends` is for a run; its audit entry is always `plan.save` | `savePlan` gets one optional member `setup`: `{ action, detail, also(tx, planVersion) }`. `also` runs in the same transaction after its update; plan and set-up change together or not at all. The audit entry says `setup.settle` or `setup.revert` |
| D12 | settle renames only | `stillToCheck` drops the `signs` and `unread` marks of a column whose use changed | settling keeps `plan_checks`: a new name is no answer to them. The marks `plan_settled` that a person's save adds may come |
| D13 | `base_version` is "the version the operations were made for" | `setup.ops` is a read and may store nothing | it is found at settling: the version just before the published one, if that one lacks everything this round made. Otherwise null, and there is no undo. Nothing exported reads the document of an earlier version: TIMPCS06 adds one export line for `readVersionDoc` to `packages/config/src/server/index.ts` |
| D14 | undo "while the published version is still the one the set-up made" | `rollback` publishes the old content under a new number | `undo.possible` compares numbers before the rollback; `revert` asks whether the objects of `made` are gone |
| D15 | after `revert` the proposal stands as before | a record type that any version held is no "new type" for the rule check at publishing (`roleDelegationIssues`, `neverHeld`), so the same ids could not be published again | `revert` proposes anew with fresh ids and keeps the person's choices |
| D16 | `ops`: a draft that is open answers `draft_open` | after a cut between `draftApply` and `publish` the open draft is the set-up's own | `draft_open` also says `own` (it is this person's, and every changed object has the body it has after some first part of the operations: a new type gets its label field in a later one) with `expectedRev`: the client may then call `builder.draftDiscard` and start again. Anybody else's draft: `own: false`, nothing more |
| D17 | `ops` has no answer for problems | `setupOps` gives `problems`; `stale` and `target_left` need `reviseSetup`, which would have to be stored | a further state `not_ready` with the problems and no operations; the client calls `propose` again |
| D18 | `already_settled` | a settled plan may later name new things | refused only when the settled plan needs nothing new; else a new round |
| D19 | the look: no way to give it | `themeUpload` answers a file id; the logo is in `tenant.file_objects`, or in `tenant.files` without an object store | `save` takes an optional `look`; the id must be of kind `logo` by `readFile` of `adapters/files.ts` |
| D20 | `no_setting_yet` | `money.entities.*` is in `main` now | still a fixed list of keys in the view; track TIMPCW fills it |

## Added after the plan's review

| # | Design or spec | In the code | Decision |
| --- | --- | --- | --- |
| D32 | `undo: { possible, toVersion, reason? }` | after `builder.rollback` the number is new, so a client that was cut off there reads `later_version` for ever | also `next: 'rollback' \| 'revert' \| null`. When nothing of `made` is live any more, `next` is `revert`, whoever rolled back |
| D33 | the person maps to what they see | `targetsFor` also gives fields with `writable: false`, and `t.config` types they may only read; `checkPlan` refuses both | neither is a target: they are not in the `live` of a proposal, and `save` answers `not_fitting` as for an unknown one |
| D34 | rights come from `setupOps` | with a problem or over the size limit it sends nothing, and its `grants` and `features` are empty | then the rights are worked out from the items, before any problem is told. Neither a problem nor an operation: `nothing`, for everybody |
| D35 | the look is an item | `setupOps` changes the published theme whatever the item names; `t.config` has no theme | the published theme is in `live`; settled is the look when `setupOps` has nothing to do for it; `made` holds the name and logo given, and `undo` and `revert` compare with them |
| D36 | wishes come from source info | it is swept after 30 days | the stored wishes fill in what the platform said, by equal key; the look is kept by every new proposal |
| D37 | "no load stands" | the ledger of a run is swept after 30 days, the run stays | judged by the run's `counts` and its undo run, never by the ledger; unknown counts stand |

## Matching with the plan and the platform

| # | Design or spec | In the code | Decision |
| --- | --- | --- | --- |
| D21 | hints from `templates/crm/intake/setup.json` | nothing in `packages/server/src` loads from `templates/`, and no other track made a way | a registration by template id in the server, filled by the client's API entry with a JSON import (bundled at build). A template without hints gives none; matching works without them |
| D22 | `fields` joined by "the same source key" | a plan names a table and a column; `SourceField` has `key` and `column` | joined by table and `column` |
| D23 | types of the source | `SourceField.type` also has `currency`; a plan's transform must fit its field type (`FILLS`) | the plan's type stays; the platform adds options, order and outcomes. `currency` counts as text |
| D24 | `pipelines` hold the stage field | `SourcePipeline.field` is the field of the **pipeline**; no field is named for the stages; `outcome` may be null | the stage column is the plan's choice column of that table whose options are the stages (by id, then by label); none: passed over and counted. `null` is no outcome |
| D25 | two columns for one field | `checkPlan` refuses it (`duplicate_target`) | `save` refuses to map two wishes of one table to one field: `not_fitting` |
| D26 | a field that became text | the set-up and the plan have different rules of what fits: also an address (`url`) in a long text field, a stage in a multiple-choice field, and a stage or pipeline column the plan reads as text; `checkPlan` would refuse all four after publishing | one rule: settling writes a transform that fits the published field's type. Text and long text: `{ kind: 'text' }`; choice: a map from `optionIds`; multiple choice: that map with a separator that is in no label |
| D31 | tags are found by the template's hint (P8, P9) | nothing in a plan or a platform says that a column holds tags | a multiple-choice column whose name or platform key is `tag` or `tags` gets the role, so it meets the workspace's tags field also under another label or language. Any other is matched by name: guessing would pour, say, interests into the tags |

## Rules of the build

| # | Design or spec | Rule | Decision |
| --- | --- | --- | --- |
| D27 | screens to `UI_DEFERRED.md` | `autobuild/CHAIN_D.md`, difference 5 | no row there; the closing report lists the three owed screens |
| D28 | acceptance by `accept:run --only verify` | its limit of 1,000 s is under a green run here (T17PS08a, TIMPCBS06) | the builder of TIMPCS09 starts the whole `pnpm verify`, which runs to its end |
| D38 | the builder runs `pnpm verify` | it takes 2,300 to 4,300 s here | each builder starts it last, detached, and ends; the track session waits, notes `Verify: exit 0` from the log and runs the gate, which reads the log itself (autobuild/PLAN_REVIEW.md) |
| D29 | table step on Sonnet | `autobuild/COORDINATION.md` section 13: database and several packages are Opus | TIMPCS02 on Opus, high |
| D30 | new procedures and the frozen manifest | frozen are only `packages/*/test/contract/` and `docs/contracts/`; neither lists procedures or tables of a tenant | nothing frozen changes; `pnpm contract:record` must print no line. If it does: stop, `STATUS: BLOCKED` |
