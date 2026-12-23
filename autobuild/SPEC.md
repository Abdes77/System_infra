# Spec of track TSI1: every automation as numbered versions

Part 44 (`docs/REQUIREMENTS.md` section 18). Design: `docs/design/part-44.md`; **read sections 4, 5.1, 5.2, 5.6 to 5.8, 6,
7, 9.1 and 11 of it, nothing else.** Branch `claude/final-build-tsi1`. Needs TSI0 in `main`. Migrations 4400 to
4409. Steps `TSI1S01` to `TSI1S14`. Feature keys `automations.trials`, `automations.replay` (both off).

The track gives automations a place for their versions, a way to pick one for a run, a record of what
each version did, and the staff's way to look and to put one back. It connects the first automation,
reading facts from a tenant's website. After it, nothing runs differently: the version in use is the
one in the code.

## Where the track starts

Facts checked on 22 December 2026; step 1 checks them again.

- **The pattern for the tables**: `platform.template_versions` and `packages/server-admin/src/config/template-store.ts`
  (published versions do not change; drafts do); `platform.scripts.active_version_id` and `script_versions` (a pointer). `packages/config`'s
  `publish` and `rollback` take a tenant database and `ConfigDoc`: do not use them.
- `canonicalJson`: `@erp/workflow`, subpath `canonical`. Hashes: `@noble/hashes`.
- **Definer functions**: `packages/db/migrations/platform/1901_script_api.sql` is a good example. `platformApi()` in
  `packages/db/src/platform-api.ts`; interface in `packages/db/src/contract.ts`. It uses its own connections: a
  tenant transaction cannot include a call.
- **Tick**: `packages/server-admin/src/fleet/tick.ts`, `FleetPart { name, run(ctx) }`; the names are the closed list
  `FleetPartName`. `claimSlot`, `takeLease`, `releaseLease` in `fleet/cursors.ts`. Cron and worker call the tick
  already; the cron leaves it at most 12 seconds together with all other parts. The new part stands before `health` and stops after 2 seconds.
- **Audit by the system**: `AUTO_AUDIT = { source: 'auto', staffId: null }` in `packages/server-admin/src/credits/audit.ts`.
- **Staff permission and procedures**: `STAFF_PERMISSIONS` in `packages/api-contract-admin/src/roles.ts`; the pattern
  of `packages/server-admin/src/procedures/rollouts.ts`; `docs/HOWTO.md`, "Add a staff permission".
- **The first automation**: job `knowledge.extract` (`packages/server/src/knowledge/jobs.ts`), `runKnowledgeExtract`
  in `extract.ts`. The request is built by `extractionInput(input)` in `model.ts` from
  `EXTRACTION_SYSTEM_PROMPT` and `RECORD_FACTS_TOOL.description`; `askForFacts(input, ask)` calls the model;
  `verifyFacts(proposed, page)` of `@erp/knowledge` checks. Written with `ctx.commit(storeWebsiteFacts(...))`. The model and
  the text are not recorded today. A person's change sets `edited_by` on `tenant.knowledge_items` (also when only the
  order changed), archiving by a person too; `removeSource` archives without it.

## Rules every step of this track follows

Quoted from `CLAUDE.md`, `autobuild/COORDINATION.md` and `docs/HOWTO.md`, so that you need not search:

- Tenant data only through `getTenantDb(tenantId)`; writes only through `commitChange`, or inside the
  write of the automation's own `commitChange`; ids from `newId()`; times in UTC; money in minor units with
  a currency code; filters are JSON. No SQL names a platform table and a tenant table together: the
  two may be in different databases.
- A migration is additive, named `NNNN_words.sql`, in the numbers of this track, and never edited after it
  was applied. A tenant table starts its key with `tenant_id`, calls `tenant_fn.protect`, gets a line
  in `TENANT_TABLES` and a row factory in `packages/db/test/tenant-rows.ts`. A platform table that names a
  tenant goes into `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`) and into the tenant's
  deletion (`packages/server-admin/src/procedures/delete.ts`).
- A definer function in `platform_api` needs the interface and wrapper of `@erp/db`, an entry in
  `packages/server/test/isolation-inputs/platform-api.ts`, and the lists of
  `packages/db/test/contract/platform-api.test.ts` (a frozen list that grows: clause and reason to
  `docs/DECISIONS.md`, `pnpm contract:record`).
- Staff-only code stays in the four staff packages. New feature keys start off. Built-in text comes
  from a catalog. Screens: Q44.212.
- A job lasts at most 20 seconds in every queue (`RUN_LIMIT_MS`, `packages/jobs/src/run.ts`).
- Nothing this track adds may stop a hosted app from starting.
- Copy nothing from the projects `CLAUDE.md` lists. Fix the code, never weaken a test.
- **Models** (`autobuild/COORDINATION.md` section 13): reading and searching: Sonnet. A step that follows this
  spec in one package with tests named: Sonnet, medium. A step on the database, on concurrency or across
  packages, or one that failed once: Opus, high. A review: an agent that did not see the work, Opus, high.
  **Review F** below: Fable, high, before the merge, only while the account's Fable usage of the week is
  under 70 %; above that the review runs on Opus and a line goes to `autobuild/FABLE_OWED.md`.
- Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`;
  one full `pnpm verify` ends the track. Start the database with `pg_ctlcluster 16 main start`.

## Requirements

**Q44.201 Tables.** `4400_automations.sql` (platform: `automations`, `automation_versions`, `automation_events`,
`automation_switches`), `4401_automation_api.sql` (platform: `automation_totals` and the functions),
`4402_automation_units.sql` (tenant). Columns and rules of design section 6. Only `state`, `set_aside`, `attempt` and `limits_rev` of a version can be
updated, by column grants; events are insert only. `tenant.automation_units` is a table of counts like
`workflow_usage` (restore class `keep`), written without an audit row of its own.

**Q44.202 Registering.** `registerAutomation(def, server)` at import time of the automation's module. The tick part
`automations` compares each definition's base with the stored versions: new content becomes a version with origin
`code`. When the version in use came from code, the new one is put in use and the old one is `previous` (each process runs its own base at once, Q44.203); otherwise it is
`ready`. **A base that is stored already** (a deployment rolled back) and is not in `returnedBases`: when the version in use came from code, that stored version is put in use again. When the pointer moves and `burst_put_in_use` named the version it leaves, it names the new one from then on. Both only after every tick of 5 minutes saw the same base (`base_seen`,
`base_seen_since`), because during a deployment two builds are alive; event `code_moved`. `format` higher than stored: `upgrade` for the version in use and the previous one, as new
versions; not possible: the base is in use. Two processes at once: one version is written (unique hash). The admin app must
know the definitions: they are exported by `@erp/server` as data, without the code that runs them.

**Q44.203 Picking.** `withVersion` of design 7.2. One call `automation_state(key, tenant)` per run, contents kept in memory by key and
number (at most 200). `takesPart` comes from the feature key. Until TSI3 there is no trial and `arm` is null. **The read
fails or takes longer than one second**: the version in use of the last state this process read, when it is at most 5 minutes old, kept per automation and tenant (`base` in it still holds; never a candidate, nothing drawn, no unit row); else the process's own base, number 0. Not counted, one line in the log; so a fault of this part never stops an automation. The state is
missing (not registered yet): the same. The version in use came from code with another hash than the process's base: its own base (design 5.8), so a deployment that is rolled back
or a tenant app deployed first runs the text it was built with; unless that base was returned. `freeze` and `base` are part of the state, so they work with the next run. **Under `base` no unit row and no
total is written**; limits are still checked.

**Q44.204 The record.** `noteRun(tx, outcome)` inserts or updates the unit's row (outside a trial: the zero id as `trial_id`, `arm` null) in the automation's own
transaction. In a row with an arm it adds runs, failures, touches and mosts only when `Choice.counted`: what the other version did is not written there. A failed run writes the row in a transaction of its own. `{ quiet: true }` counts the run and nothing else. `noteQuiet(tx, key, unit, reason)` adds the reason once to the unit's `quiet`; the automation calls it where the stop or the take-over is stored, because after one often no run follows. Units whose early figure is finished take no more. The unit is the automation's text, at most 120
characters, with no personal data (an id). The label `<key>@<number>` goes into the automation's own run record where it has one.

**Q44.205 Totals.** After the transaction `withVersion` computes the tenant's totals of the unit's day from
`automation_units` and calls `automation_totals_put`; `seq` is runs plus finished units plus grades, and a lower one
changes nothing. Totals hold counted and all units apart, and `due_at`, the moment the next figure of a unit is finished. A failure of this call is logged and does not fail the run;
the tick of TSI3 notices the gap. The daily job
`automations.results` (key `automations.trials`; by schedule once a day, and put in the queue by the tick every hour for tenants with counted units of an open trial that are due, at most 200 tenants a minute) asks
`server.results` for units that became finished, writes them, and puts the days again: it also repairs what a kill left out.

**Q44.206 Limits of the code.** `PickedVersion.mayAct` calls `mayAct` with the staff limits
`{ rev: 0, values: {}, complete: false }` until TSI2, counts touches in the unit's row, and answers. The automation does its safe
thing when refused.

**Q44.207 Staff.** Router `automations` of design 7.3, rows of TSI1. `write` checks with `checkContent` and stores a version `written`; it
does not put it in use. `putBack` takes a version that was in use before (state `kept` or `returned`), the expected `rev` and
a reason of 3 to 500 characters; a code version that is replaced this way gets `set_aside` and so stands in `returnedBases` (with those `returned` or `refused`; the mark is cleared when that version comes into use again), or every process would go on with its own base. `switch` takes scope all, automation or tenant. `auto_base_for` and `auto_base_until` in the same row belong to the tick of TSI3 and never touch the staff's `freeze` and `base`; they hold until that time and only while that version is in use. All changes are
compare-and-set on `rev`, an event, and a staff audit row. A `returned` version is put back only with `confirm: true`.

**Q44.208 The first automation.** `knowledge.extract`, unit: the page. Parts: `look_for` (text), `wording` (text),
`tool_hint` (text). The names of the fact categories (`service_area` and others) go into `toolNames`, or the base would be refused. The base is today's text cut into parts, so that the request built from it is **byte for byte**
the one of before; the rules about data and about what never to do stay in the fixed frame. Acts: `store_fact`. Limits: `facts_per_page` (output, staff),
`fact_not_on_page` (**output**, fixed; `verifyFacts` gives it: every prompt slips there, so it is a failure, not a touch), `other_page` (never, fixed; `why`: page and tenant are fixed when the run begins and compared by code). A refused fact is left out, as today; the unit fails only when more than
half of its facts are refused. Figures: `kept_facts` (ratio, more, after 336 hours, names the winner): how many facts of the page are there that no
person edited or archived, against the tenant's own mean per page; a version that records less scores less. `grade` (early, after 24 hours; its values come with TSI3).

**Q44.209 The recipe.** `docs/HOWTO.md`, "Make an automation improvable": what is a part and what is fixed, the unit, acts and
limits, figures, the byte-for-byte test, the files; at most 60 lines. TWS4, TCH and part 39 will follow it.

**Q44.211 Every automation is accounted for.** `tools/checks/automations-registered.mjs`, part of `pnpm check`, with fixtures for `selftest`: every file outside tests that calls `askModel`,
`askText`, `runModelSteps` or `inboxModelTurn` belongs to a registered automation, **and so does every job named in a `defineSchedule`** (rules without a model, such as `advertising.decide`), or stands in `packages/server/src/automations/exceptions.json` with a reason and, where one
owes it, the track. The list begins with: housekeeping jobs (one reason for all of them, each named), AI chat, builder help (both apps), AI step of workflows (design 9.1); `inbox/ai/**` (TSI5). TWS4, the tracks of TLFR, TCH and the
advertising tracks add their line or register; TSI5 and TSI6 remove theirs.

**Q44.212 Screens** (added 23 December 2026: the owner's order 79 ends the rule of 9 December, `docs/REQUIREMENTS.md`
section 23, rule 16 of `autobuild/RULES.md`; it replaces "no screen is built" here and in design section 11). In
`apps/admin`: *Automations* (every automation, its version in use, the one before, frozen or on the base, the last events; the
switches for all, one automation and one tenant) and *One version* (parts, differences to the version in use, origin, state,
write a version, put back with a reason). Permission `automations.read` to see, `automations.manage` to change. In the design of
`autobuild/designs/vanyre/`, from the parts of `@erp/ui` and the tokens; loading, empty, error and no-permission states, phone
width, keyboard, screen reader, catalog texts. Browser proof: one journey over both pages, at most 60 s added to the suite
(orders 109, 112 and 132), its seconds measured and reported, and `pnpm test:a11y`. The shared shell belongs to TUI01. The trial's
figures (TSI3) and the improver (TSI4) are not in this track. Nothing is written to `autobuild/UI_DEFERRED.md`.

**Q44.210 Deletion, retention.** Units and totals older than 180 days are deleted by the daily cleanup; a deleted
tenant leaves nothing in the platform tables that name one (here: totals and switches).

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KSI 9 the same requests with the base | 100 % of 200 recorded inputs | a test in `packages/server/test/automations/` against requests stored **before** step 8 |
| KSI 5, part 1: picking, 5,000 tenants, 10 automations | p95 ≤ 10 ms | `node tools/kpi/automations-server.mjs --only KSI5 --part pick --gate` |
| KSI 11 runs after a switch that do not follow it | 0 of 1,000 | `… --only KSI11 --gate` |
| The state cannot be read, for 100 runs in a row, with and without a memory; the base of the process was returned | 100 of 100 runs finish; with a memory none runs the returned base | a test in `pnpm verify` |
| Forward, back, and forward again with two builds alive | the version in use is that of the last build 5 minutes later; no swinging | a test in `pnpm verify` |
| Kills between the four points of a run (picked, committed, totals, done), and every run twice | units and totals equal the work done in 500 of 500 | `… --only KSI3 --part units --gate` |
| K1, K2 | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## Out of scope

Trials and returning by itself (TSI3), staff limits (TSI2), cases (TSI2), inbox and advertising (TSI5, TSI6), `packages/server/src/inbox/**`
(three tracks work there), the screens of trials (TSI3) and of the improver (TSI4).

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSI1S01 | Check what is there | docs | The facts above checked by a Sonnet agent, differences noted in the track's plan; the other branches that touch `knowledge/` named | Sonnet medium | none | all |
| TSI1S02 | Requests of today | test | 200 inputs and their requests stored as fixtures, protected from then on | Sonnet medium | Opus high | KSI 9 |
| TSI1S03 | Platform tables and functions | build | 4400, 4401, wrappers, inputs, lists; `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | Opus high | **Review F** (one review for S03, S06 and S08) | Q44.201 |
| TSI1S04 | Units | build | 4402, lists, factories; same commands | Opus high | Opus high | Q44.201 |
| TSI1S05 | Registering | build | `register.ts`, the tick part, code changes and formats, 20 processes at once | Opus high | Opus high | Q44.202 |
| TSI1S06 | Picking and the record | build | `with-version.ts`, `note.ts`, `totals.ts`; kill points as fixed cases; a state that cannot be read; a deployment rolled back | Opus high | **Review F** (as S03) | Q44.203 to Q44.206 |
| TSI1S07 | Results and cleanup | build | `automations.results`, retention, deletion of a tenant | Opus high | Opus high | Q44.205, Q44.210 |
| TSI1S08 | The first automation | build | `knowledge/automation.ts`, `model.ts` built from parts, KSI 9 | Opus high | **Review F** (as S03: what is open and what is fixed) | Q44.208 |
| TSI1S09 | Every automation accounted for | build | The check, its fixtures, the list; `pnpm check` | Sonnet medium | Opus high | Q44.211 |
| TSI1S10 | Staff permission and procedures | build | Contract, router, roles, matrix rows first; `pnpm test packages/server-admin packages/api-contract-admin` | Opus high | **Review F** (permission) | Q44.207 |
| TSI1S11 | Isolation | harden | Inputs and job inputs of K1, K2, by an agent that did not see the work | Opus high | Opus high | K1, K2 |
| TSI1S12 | Measurements | test | `tools/kpi/automations-server.mjs` with the measurements above | Opus high | Opus high | KPIs |
| TSI1S13 | Licences and acceptance | accept | `pnpm accept:run --only verify,check:selftest --strict`, KPIs, `docs/KPI_LOG.md` | Sonnet medium | none | all |
| TSI1S14 | Documents | docs | The recipe, ARCHITECTURE, DECISIONS; "Deploy: migrations 4400 to 4402 run; nothing behaves differently" | Sonnet medium | none | Q44.209 |
