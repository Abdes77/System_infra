# Spec of track TPREP3: planning: queues, late, idle, forecast and draft listing

Part 50 (`docs/design/part-50.md`, sections 4, 5.3, 6.1, 6.6, 8 and 13). Everyone sees what waits, what is late and by how much, where places are free and when a unit will be ready; when the work is done a draft listing is asked for (build report 06.08, 06.09).

Step ids are `TPREP3S01` and so on; requirement ids `Q50.<n>`. Migrations 5020 to 5029. Feature keys `processes.planning`, `processes.listing_draft`, off. Branch `claude/final-build-tprep3`.
Needs: TPREP2 in `main`. Read besides this page `CLAUDE.md`, the named sections of the design (they hold the exact names) and the files a step names.

## Where the track starts

- TPREP2: `applyStep` writes `opened_at`, `due_at`, `planned_at`, `moved_at` and `process_stage_times`; `addWorkingMinutes`; the board's way of reading subjects with the person's store.
- TWRK3 (assumed, A54-3): `daysOff(db, …)`; without it only weekly hours count. TLST5 (assumed, A51-1): calls `setListingDraftStarter`.
- `defineJob`, `enqueueJob(tx, …, { runAt })`, `cancelJob` in `packages/jobs/src/enqueue.ts`.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Conditions are JSON.
- Order inside every procedure: feature on and not stopped; the subject is read with the **person's own** record store (`get`, else `not_found`); the right (design section 7); lock; look again; write; audit row and event in the same transaction. Nobody imports `@erp/records/system`: `system-importers.allow.json` stays as it is.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with what happens after a restore (design section 4), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 case (`tenant procedure <path>:`), a K2 case for each right it checks, and a row with its class (design 6.1) in `packages/server/src/assistant/rules/processes.ts` if part 46 is in `main`; else the row waits in the branch notes and the closing step says so.
- Neighbours (parts 48, 49, 51, 54) are called only through `packages/server/src/processes/ports.ts`; its stand-in keeps the neighbour's promises. **Nothing of part 48 is made here**: no state, event, table or function of a unit, no pack, no layer format. A unit is written only in a job of ours, in the order of locks of design 5.2.
- Neutral words in code, checked by `neutral-words` once TIP1 is in `main`; words of one trade only in a pack. Built-in text from the catalog, "unit" as `$t(words:unit.one)` once TIP11 is in `main` and as the neutral word before; labels are language maps; logical directions; colours from tokens.
- **A screen is built with its feature**, as design section 8 describes it: the parts, every state (loading, empty, error, locked, no right), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen as named there, one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names, prices or tokens. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app. Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with a migration, K4, with the current `main` merged in.

## Requirements

- **Q50.301 The forecast, pure.** `packages/preparation/src/forecast.ts`: `forecast(doc, steps, hours, daysOff, now)`: a finished step has its time; an open one ends at the later of `due` and now; a waiting one starts when the last it waits for ends, or at `planned_at` if later; a required step without a time makes the forecast "not known" and names the step. `delay(step, now)` in working days, one decimal, never rounded up.
- **Q50.302 Late.** Job `processes.step_due` at `due_at`: when the step is still open with the same `due_at`, one `process.late` to the owner and the responsible person. Changing owner or time plans a new job (queued by TPREP2's `applyStep` since that track; this one writes the handler, which asks for the key when it runs and ends while it is off: a step that became late meanwhile is shown late, from `due_at`, without a notice); the old one finds a different `due_at` and does nothing.
- **Q50.303 Idle.** Job `processes.idle` after `idleDays` working days (1 to 60, default 5) without a move: one `process.idle` to the responsible person; again only after the card has moved. The job has been queued since TPREP2 as well, and ends while the key is off; the list of exceptions reads `moved_at`, so the card is found there.
- **Q50.304 The list of exceptions.** `processes.exceptions({ templateId?, orgUnitId?, cursor })`: late steps with working days late, idle cards, steps nobody can do, steps with a planned time that has passed; sorted by days late; only readable subjects.
- **Q50.305 Queues and places.** `process_capacity` (5020): places per stage and branch. `processes.queues`: per stage waiting, being worked on (`taken`), places, free places (can be negative and is shown so), oldest entry, next expected. A full stage warns and never stops a card.
- **Q50.306 Planning a step.** `processes.steps.plan({ stepId, at, expectedVersion })` sets `planned_at`; `due_at` becomes the end of its working time from there.
- **Q50.307 Time in stage.** `processes.stageTimes({ templateId, from, to, orgUnitId? })`: median and 90th percentile per stage in working hours, number of cards; needs 5 finished visits, else "too few". Totals follow the house rule: shared only between callers with the same access rule and hidden fields, at most 60 seconds. Part 57 reads the same function.
- **Q50.308 Draft listing.** When the point in `listingDraft` is reached (`required`, or the named steps), the job calls the starter with `key` = run id, once; only for a subject of the type `unit` that is own or consigned (`unitHoldings`); without a starter it writes the event `process.listing.due`. The draft is empty of claims and never published; the card shows "draft listing made".
- **Q50.309 Screen.** Design 8.2, screen 7: block `process_planning`, on the tab *Planning* that this track adds to the page `preparation` of the module's layer, with the key `processes.planning` in its `features` (A48-50-8; if the answer is no, only the tab); days on cards of the board ("2 days late", "expected Thursday").

## Questions answered

- **Q50.314 The unit is for sale or gone.** A card runs and is late like any other while the unit is for sale; when the unit leaves, its card has ended (Q50.213) and is in no list.
- **Q50.310 A step that is late because the one before it was late?** Its time counts from when it opened. The card as a whole shows its first expected day beside the present one.
- **Q50.311 Is a card late when only an optional step is?** The step is in the list; the card is not marked.
- **Q50.312 Whose clock?** The branch's time zone and hours; without a branch the company's.
- **Q50.313 May people compare members by speed?** No. No figure of this track is per person (as C54-1 of part 54 decides for working time).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KPREP6 | 250,000 open steps in 5,000 companies, 10,000 due in one minute: told within 10 minutes with 4 workers, 0 twice, 0 for steps finished in time | `node tools/kpi/preparation.mjs --only KPREP6 --gate` |
| KPREP7 | 0 differences in 10,000 random processes against a calculation minute by minute | `node tools/kpi/preparation.mjs --only KPREP7 --gate` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 | 0 requests failed during the upgrade | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until `processes.planning` or `processes.listing_draft` is on.

## Independent review

**Opus, high**: counts and times that betray units one may not see; a job that runs twice or late; the days around a change of the clock.

## Frozen clauses changed

None (design section 21). If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` and have it independently reviewed.

## Owns

`packages/preparation/src/forecast.ts`, `packages/server/src/processes/planning/`, the block `process_planning` and its tab, migrations 5020 to 5029.

## Out of scope

Assigning by itself, planning people's days (TWRK2, TWRK3), making the listing (TLST5), figures per person.

## Early starts

S01 is pure and can start at once. S02 to S05 when TPREP2's S01 to S15 are in the lane; they need no unit and no TIP8. S07 needs the layer (TPREP2S22). TLST5 is not needed: S06 ends at the starter, and the event is written without one.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPREP3S01 | The forecast, pure | `forecast.ts`, `delay` | 10,000 random processes against the calculation minute by minute | opus, high | opus, high | Q50.301, Q50.310 |
| TPREP3S02 | Late | job `processes.step_due` | finished one second before; time changed; killed and run twice; opened before the key was on | opus, high | opus, high | Q50.302 |
| TPREP3S03 | Idle | job `processes.idle`, setting | moved just before; two jobs at once | opus, high | opus, high | Q50.303 |
| TPREP3S04 | Exceptions, queues, planning | 5020, `.exceptions`, `.queues`, `.capacity.set`, `.steps.plan` | hidden units not counted; more than places; two planners | opus, high | opus, high | Q50.304 to Q50.306 |
| TPREP3S05 | Time in stage | `.stageTimes` | a card that went back; too few; two roles never share totals | opus, high | opus, high | Q50.307 |
| TPREP3S06 | Draft listing | the starter's seam, event | point reached twice, step reopened, no starter, a customer's unit | opus, high | opus, high | Q50.308 |
| TPREP3S07 | Screen: planning | `process_planning`, the tab, marks on the board | `e2e/processes-planning.spec.ts`: a late unit with its days, places changed; component tests: nothing late, too few, no right to change, phone | opus, high | opus, high | Q50.309 (screen 7) |
| TPREP3S08 | Measuring | KPREP6, KPREP7; the missing K1 and K2 cases; time of K1 | each KPI finds a fault planted for it | opus, high | opus, high | all |
| TPREP3S09 | Acceptance and documents | ARCHITECTURE; the "ready" message with its Deploy line | the acceptance below as API tests | sonnet, medium | opus, high | all |
| TPREP3S10 | Independent review of the track | findings repaired and written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | opus, high | all |

## Acceptance of the track

1. A unit that is late stands in the list of exceptions with the right number of working days (06.08).
2. Places, planned times, late work, time in stage and units that stand still are shown per branch (06.08).
3. When the chosen steps are done, a draft listing is asked for once and nothing is published (06.09).
4. A person without the right to a unit finds it in no list, count or time.
5. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migration 5020 runs; the module `preparation` gets a new version, which companies get with the next upgrade; no variable is needed; nothing changes until the two feature keys are on.
