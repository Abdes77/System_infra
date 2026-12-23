# Spec of track TPREP2: processes and the board

Part 50 (`docs/design/part-50.md`, sections 4, 4.2, 5.1, 5.2, 6.1, 6.3, 6.6, 7, 8, 10 and 13). Each branch and class has its own process of stages and steps; one card per unit is made at intake and moves by itself as steps are finished (build report 06.02, 06.03, 06.04, 06.06).

Step ids are `TPREP2S01` and so on; requirement ids `Q50.<n>`. Migrations 5010 to 5019. Feature key `processes.core`, off. Branch `claude/final-build-tprep2`.
Needs: TPREP1 and TIP2 in `main`. Read besides this page `CLAUDE.md`, the named sections of the design (they hold the exact names) and the files a step names.

## Where the track starts

- TPREP1: `startChecklist`, `checklistOf`, `takeFiles`, the package `packages/preparation`, the settings module `preparation`.
- TIP2 (assumed, design 5.2): event `unit.received { unitId, classKey, orgUnitId }`, `moveUnitState`, `addUnitReading`, fields `branch`, `class`, `title`, `identifier`. Only S12 and S13 need them.
- `notify(tx, …)` with `dedupeKey` and `packages/server/src/notifications/kinds.ts`; `principalOf` (`packages/server/src/workflows/principal.ts`); `enqueueJob(tx, job, payload, { runAt })`; user groups; `hoursOn`, `zonedInstant` in `packages/scheduling/src`.
- The board block (`packages/blocks/src/blocks/board/`) shows the options of one `choice` field and moves by writing it.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Conditions are JSON.
- Order inside every procedure: feature on; the subject is read with the **person's own** record store (`get`, else `not_found`); the right (design section 7); lock; look again; write; audit row and event in the same transaction. Nobody imports `@erp/records/system`: `system-importers.allow.json` stays as it is.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with what happens after a restore (design section 4), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 case (`tenant procedure <path>:`), a K2 case for each right it checks, and a row with its class (design 6.1) in `packages/server/src/assistant/rules/processes.ts` if part 46 is in `main`; else the row waits in the branch notes and the closing step says so.
- Neighbours (parts 48, 51, 54) are called only through `packages/server/src/processes/ports.ts`; its stand-ins keep the neighbour's promises. Neutral words in code; words of one trade only in a pack. Built-in text from the catalog, labels are language maps, logical directions, colours from tokens.
- A screen is built from the mock-up in `autobuild/designs/vanyre/` that design section 8 names, with loading, empty, error and no-right states, at 360 points and on a desk, in both text directions, and has a case in `pnpm test:a11y`.
- Events and logs carry ids and states, never text, names, prices or tokens. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app. Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with a migration, K4, with the current `main` merged in.

## Requirements

- **Q50.201 The document and the rule, pure.** `packages/preparation/src/process.ts`: the schema of design 4.2 with what it refuses, `plan(doc, steps)`, `next(doc, steps, action)` as a pure state machine for every action of 6.1. A second, slow and simple calculation lives in the tests as the judge.
- **Q50.202 Working time.** `addWorkingMinutes(from, minutes, hours, daysOff, timeZone)` in `packages/scheduling/src/hours.ts`: right over nights, days off and changes of the clock; no working hours at all counts every minute.
- **Q50.203 Tables.** Migrations 5010 to 5016 as design section 4. One open or ready run per subject and template is a partial unique index.
- **Q50.204 Templates and rules.** `processes.templates.*`, `processes.rules.*`. A rule names branch and class, both may be empty; the first that fits wins. Saving stores the person as `runs_as`. Owners must be members or groups that exist; publishing refuses a checklist template that is not live.
- **Q50.205 Starting a card.** `startProcess(c, { templateId, subject, startKey, responsibleId })` and `processes.start`: run and all steps in one transaction; steps that are ready open at once.
- **Q50.206 Moving a card.** One function, `applyStep`, under a lock on the run, is the only writer of steps and runs. It opens what may open, writes `stage_key`, `moved_at` and the stage times, plans the jobs, sends notices and events. `finishStep` and `reopenStep` (design 5.1) and all `processes.steps.*` go through it.
- **Q50.207 Once per source.** A row in `process_step_sources` is inserted first; when it exists, `moved` is false with `same_source`, also after a reopening.
- **Q50.208 What a step asks for.** A checklist: complete (`checklist_missing`). Photos: the least number, all not infected (`photos_missing`). An approver: `to_approve`. Opening a step with a checklist template starts that checklist on the subject, with the owner as filler; one started earlier from the same template on the same subject, and not locked, is taken instead.
- **Q50.209 Who.** Design section 7. An owner or approver who may not read the subject any more gets nothing and can do nothing; the step shows "nobody can do this" to those who may change it.
- **Q50.210 Notices.** `process.step` to the owner (a group: all its members, at most 200), `process.approve` to the approver; `dedupeKey` `<step>:<times opened>`. One per opened step (06.04).
- **Q50.211 The board.** `processes.board({ templateId, filter, sort, mine, cursor })`: at most 1,000 open runs; their subjects are read through the person's own store in groups of 200 (`GET_MANY_IDS_MAX`), or, with a filter, by `list` with the filter and the ids; hidden fields are left out; counts per stage are made from what is left. More than 1,000: the answer says so and asks for a filter.
- **Q50.212 A unit comes in.** Job `processes.intake` on `unit.received`: the first rule by class and branch; the rights of `runs_as` (`principalOf`) must allow to read and change the unit, else the rule stops with a reason and the admins are told; `start_key` is the event's id.
- **Q50.213 The unit's state and readings.** Through `ports.ts`: `moveUnitState` to `in_preparation` at the start and `ready` when all required steps are done, back when a step is reopened; `addUnitReading` when a checklist with a `usage` item is completed.
- **Q50.214 Pack section.** `packages/preparation/src/pack.ts`: the schema of design section 10 and `applyPreparationPack(c, …)`; the neutral defaults; a boat yard's pack as a test file only.
- **Q50.215 Screens.** `process_board`, `process_card`, the settings of processes and rules (design section 8). Shared parts are taken out of the board block without changing it: its tests stay as they are.
- **Q50.216 Closing.** A card is closed by hand or 7 days after it became ready (setting), and at once when its subject is deleted. A closed card is never opened again; a unit that returns gets a new one.

## Questions answered

- **Q50.217 Two cards for one unit?** One per template. A second start with the same template answers the running card.
- **Q50.218 A unit moves to another branch while its card runs.** The card stays with its process; whoever may change it can cancel it and start the other one. Nothing jumps by itself.
- **Q50.219 The owner of a step leaves the company.** The step shows "no owner"; the responsible person and the admins see it under late work and can assign it.
- **Q50.220 What if the approver is the one who did the work?** Refused, unless the company has one member.
- **Q50.221 Does a workflow start a process?** Not in this version. Workflows can react to our events' effects on records, for example the unit's state.
- **Q50.222 A filter over a unit's fields: whose rights?** The reader's; filtering by a hidden field is refused by the store as everywhere.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KPREP3 | 0 differences from the slow calculation in 10,000 random histories; 1 move for 8 calls at once with one source; 0 cards ready with a required step open | `node tools/kpi/preparation.mjs --only KPREP3 --gate` |
| KPREP4 | 1,000 open cards, 200,000 units, 5,000 companies: p95 at most 500 ms; 0 cards or counts the reader may not see, for 4 roles | `node tools/kpi/preparation.mjs --only KPREP4 --gate` |
| KPREP5 | exactly 1 notice per opened step and owner in 1,000 cards with killed processes | `node tools/kpi/preparation.mjs --only KPREP5 --gate` |
| KPREP11 | as in TPREP1 | `node tools/kpi/preparation.mjs --only KPREP11 --gate` |
| KPREP12 | one company off within 30 s, all within 60 s; back after switching on | `node tools/kpi/preparation.mjs --only KPREP12 --gate` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 | 0 requests failed during the upgrade | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until `processes.core` is on. Then an admin builds processes in the settings and a page can carry the board.

## Independent review

**Fable, high** (rights of a step's owner without the right to change the record; a job that reads with a member's rights): someone without the right in every procedure, counts that betray hidden units, two finishing at once, a rule whose owner lost rights.

## Frozen clauses changed

None (design section 21). If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` and have it independently reviewed.

## Owns

`packages/preparation/src/{process,pack}.ts`, `addWorkingMinutes`, `packages/server/src/processes/`, the blocks `process_board` and `process_card`, migrations 5010 to 5019.

## Out of scope

Late, idle, capacity and forecasts (TPREP3), partners (TPREP7), transport (TPREP5), dragging cards.

## Early starts

S01 to S11 without TIP2, on the track's branch as soon as TPREP1 is in the lane (S01 at once: it is pure). They run on a plain record type of the test company; a process works for any record type, so nothing is thrown away. S12 needs the event and `moveUnitState`. The track merges only with TIP2 in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPREP2S01 | The rule, pure | `process.ts`, `addWorkingMinutes` | 10,000 random histories against the slow judge; circles refused; both changes of the clock | opus, high | opus, high | Q50.201, Q50.202 |
| TPREP2S02 | Tables | 5010 to 5016, manifests | K1 for eight tables; the unique indexes under two writers | opus, high | opus, high | Q50.203 |
| TPREP2S03 | Templates and rules | `processes.templates.*`, `.rules.*` | first rule wins; unknown owner; publish while a card starts | opus, high | opus, high | Q50.204 |
| TPREP2S04 | Starting and moving | `startProcess`, `applyStep`, stage times | one start key eight times; side-by-side steps; optional steps do not hold | opus, high | fable, high | Q50.205, Q50.206 |
| TPREP2S05 | Finish, reopen, once per source | `finishStep`, `reopenStep`, `stepsOn`, `readinessOf` | same source at once, after a reopen; killed between the writes | opus, high | fable, high | Q50.207 |
| TPREP2S06 | Checklists, photos, approval | what a step asks for; `.approve`, `.sendBack`, `.addFiles` | checklist reopened after the step; own approval; missing photo | opus, high | opus, high | Q50.208, Q50.220 |
| TPREP2S07 | Who may do what | `.take`, `.finish`, `.assign`, `.setAside` | every line of design section 7 as a K2 case; owner without read | opus, high | fable, high | Q50.209 |
| TPREP2S08 | Notices | two kinds, texts in the catalog | one per opening; a group of 200; owner without read gets none | opus, high | opus, high | Q50.210 |
| TPREP2S09 | The board's data | `processes.board`, `.mine`, `.on` | hidden units in list and counts; filter by a hidden field; 1,001 cards | opus, high | fable, high | Q50.211, Q50.222 |
| TPREP2S10 | Screen: board and card | `process_board`, `process_card`, hooks | browser test: finish a step, the card moves; keyboard; phone | opus, high | opus, high | Q50.215 |
| TPREP2S11 | Screen: settings | processes and rules | make a process with two steps side by side; a refused circle is explained | opus, high | opus, high | Q50.215 |
| TPREP2S12 | Units | job `processes.intake`, `ports.ts`, states, readings, closing | the event twice; a unit that returns; `runs_as` without rights; no rule | opus, high | fable, high | Q50.212, Q50.213, Q50.216 |
| TPREP2S13 | Pack section | `pack.ts`, defaults, blocks on the unit's page | boat yard and cleaning company from the same code; a pack with a person or a script refused | opus, high | opus, high | Q50.214 |
| TPREP2S14 | Measuring, acceptance and documents | KPREP3, 4, 5, 11, 12; the acceptance below; ARCHITECTURE, HOWTO; the "ready" message with its Deploy line | each KPI finds a fault planted for it; the main path as a browser test | opus, high | opus, high | all |
| TPREP2S15 | Independent review of the track | findings repaired and written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |

## Acceptance of the track

1. An intake makes one card in the first stage, also when the event comes twice; the board can be filtered by branch and identifier (06.02).
2. Two branches have different stages, owners, approvers and times; a required inspection keeps the unit from "ready to show", an optional step does not (06.03).
3. Finishing a stage gives the next owner one notice that opens the card (06.04).
4. A finished job with a mapped step moves the card once, also after it was reopened and finished again (06.06).
5. A person who may not see a unit sees neither its card nor a count with it.
6. A cleaning company without units runs a process for new customers with the same code.
7. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migrations 5010 to 5016 run; no variable is needed; nothing changes until `processes.core` is on.
