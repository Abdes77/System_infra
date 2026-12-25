# Spec of track TLFS: the server core

Part 39 (lead finding, one order with advertising; `docs/REQUIREMENTS.md` sections 15 and 16). Read `CLAUDE.md`,
this spec and, of `docs/design/part-39.md`, only: 3, 4.1, 4.4, 4.6, 6.3, 8 (rows 3906, 3910 to 3914), 9.1, 9.2, 9.4, 9.6, 9.7, 9.8, 10, 15. Where this spec and section 9 of the design disagree,
section 9 wins. Branch `claude/final-build-tlfs`. Needs: TLFG. Step ids `TLFSS01` and on.

Rules quoted from other documents, so that you need not open them:

- A step is built by one agent and reviewed by another that did not see the work. No test, check or limit is weakened.
- Per step: its own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The last step and the
  closing run the full `pnpm verify` and `pnpm test:e2e`, with the current `main` merged in.
- A step has at most about 770 lines of code and tests; a longer one is split, not cut.
- Tests use stand-ins only: no real mailbox, website, model, or account. Nobody is asked anything: take the default, write one
  line in `docs/DECISIONS.md` under "Final build, track TLFS".
- `pnpm check` refuses the words company, contact and deal in code and strings of `packages/*/src`: write `legal_person`,
  `approach`, `business`.
- Every track with a table, procedure or job adds its cases to K1, K2 and the job isolation suite (KLF11: 0 leaks) and proves them with
  `pnpm verify`. The staff permissions `advertising.read`, `.manage`, `.money` come from TADH, TADY and TADS: if one is not in `main`
  yet, add the same line with an idempotent grant. If `defineRules` of part 46 is in `main`, each new tenant procedure gets its row there.

## Where the track starts

- `@erp/finder` (TLFK) and `packages/server/src/finder/catalogue/` (TLFC) are in `main`, and TLFG's `…/finder/guard/` with the tables of approaches (3906).
- Jobs: `defineJob({ name, queue, feature, handler })`, `defineSchedule({ name, job, everySeconds })` (one run per active tenant with the feature, so not used for the sweep: at 5,000 tenants that is
  480,000 empty runs a day; and it refuses a job named `staff.*`). The fleet tick, `packages/server-admin/src/fleet/tick.ts`, runs platform-wide parts from the admin's cron and the staff worker; each claims its slot in
  `platform.job_cursors`. `onEvent(topic, job)`. A run ends at 20 s. `ctx.commit` marks the event done, so a job of several slices writes with
  `commitChange(ctx.db, …)`; patterns: `knowledge/crawl-job.ts`, `jobs/records-import.ts`. An event for a feature that is off is dropped.
- Queues: `bulk` 2 workers, 1 per tenant; `automation` 4 and 1. Without a worker the cron runs one job at a time, 20 s a minute.
- Records: `principalOf(db, { kind: 'role', roleId }, requestId)` gives store and policy; `binding/by-keys.ts` binds types by key; no upsert and no
  search by value: use `list` with a filter; from 50,000 rows a filter needs an indexed field (2 s guard).
- Staff: `adminProcedure(permission)`, handlers in `packages/server-admin/src/procedures/`, `staffTenantContext`, `platform.staff_audit`. The permissions
  `advertising.read`, `.manage`, `.money` come from TADH, TADY, TADS; add the same lines if they are not in `main` yet.

## Requirements

**Q39.401 Tables.** Migrations 3910 to 3914 as in the design; `TENANT_TABLES`, row factories, grants, restore class `keep`.

**Q39.402 Settings and state.** `off → starting → on → stopping → off`. The state follows the order: `advertising.started` → `starting` with `pending_until` = 24 hours later, `advertising.stopped` →
`stopping`. `starting` becomes `on` when the share was decided for the first time (it may be 0), at the latest after 24 hours; `stopping` becomes `off` when all is booked. An order that runs already when
`finder.core` is switched on: staff call `tenant.start`, which sets no `pending_until`. `isOff(tx)` = `off`, `stopping`, or `finder.core` not among the tenant's features; a tenant with the key on, an order started and no settings row yet is **not** off (part 41's planner may ask before this
track handled the event); TLFM asks it. Start and `tenant.start` write the row in `finder_due`, `off` drops it. With neither (part 41 not in `main`), only staff start it, and without a money port nothing is approached. `finder.core`, `finder.email` and `finder.calls` are new
keys, off. **The step that adds them excludes `finder.*` from `TENANT_FEATURES` in `packages/server/src/testing.ts`**, which takes every key not left out by name; a test switches a key on by an override, and only where the share port is registered. Part 41 takes "the key, but no port" as `open`
and would hold back refunds for 35 days in every test world.

**Q39.403 Plans.** `saveFinderPlan`, `launchFinderPlan`, versions insert-only, `checkFinderPlan` before each launch. One running plan per tenant. A new version
keeps the prospects; those not chosen yet are scored again.

**Q39.416 The sweep.** A part `finder` of the fleet tick: reads `platform.finder_due` by `next_at`, at most 500 a tick, and for each tenant queues `finder.day` in the tenant's own transaction and moves `next_at` on by a day. So a tenant that is skipped (key off, closed) never stands in the way
of the others. The day itself writes a nearer time when more is to do. Deleting a tenant drops its row.

**Q39.404 The day** (design 4.1, 4.6). `finder.day`: one row per tenant and day, `step` in `may`, `count`, `follow_ups`, `find`, `read`, `fit`, `choose`, `done`. Lease two
minutes; each slice at most 14 s; the cursor is written with the work. The tenant's day is UTC; working days are counted by `days.ts`.

**Q39.405 Finding.** Stock wanted: five days' worth. Searches in the plan's order; pages of the catalogue with the plan's salt. A place becomes a prospect once
per tenant: none of its `key_hashes` may be in another prospect or in `finder_approach_keys`. A prospect that is `silent` or whose letters came to nothing, 12 months after its last approach, goes back to `found` and is read anew. Dropped without a row: excluded by the plan, no website and channel e-mail, no telephone and channel call.
From TLFC as built (`packages/server/src/finder/catalogue/reader.ts`): **a page can be empty and still have a `next`**; the walk ends only at `next: null`. A missing file comes as `catalogue_missing` or as an `ObjectStoreError` `store_failed`: both end the day with a reason and are tried again, neither is an empty answer. After a new release a cursor starts again from the front.
`atLeastPlaces(searches, wanted)` in `run/enough.ts`, for TLFP and TLFM: pages until it holds `wanted` distinct ids or the pages end, and answers how many it holds. The catalogue's `count` is only an upper limit and never decides.
**A business staff took out of the catalogue** (`finder.removals`, `packages/server-admin/src/finder/removals.ts`) is not found any more, but a prospect found before stays one: only a stop ends its letters. Who asks to be removed gets both (TLFG, Q39.307).

**Q39.406 Known in the CRM.** `knownInCrm(db, prospect, exceptRecord?)` (a call entry this approach made is not `known`; normalised with `normalizeEmailKey` and `normalizePhoneKey` of `inbox/leads-resolve.ts`) asks by domain of `website`, by `email` and by `phone` on the bound types (`lead`, and optional the
types for people, organisations and sales, from `templates/crm/finder/known.json`), as the role `run_role_id`. Slow or not answerable: the
day ends with `known_check_slow` and a staff task. Never a guess.

**Q39.407 Ports** (design 9.6): `registerFinderMoney`, `registerFinderChannel`, `registerFinderReader`, with stand-ins in `test/finder/standins.ts` for the
later tracks. No port: the day ends and says which is missing.

**Q39.408 Fitting and choosing.** `scoreOf`, `orderOf`; `fit` or `unfit` with reasons; the best go to the channel adapter; e-mail before call; one channel per prospect.
The adapter gets the approach's id and the mode. `suggest` needs no share and no price: reading and writing use the purpose `suggest` (the port `read` gets it), enough for about ten drafts a month; it writes a draft and stops there; `approve` leaves it `waiting`; `waiting.list` and `waiting.decide { ids, decision }` ask the adapters (`waiting`, `decide`), because text and state are theirs.

**Q39.409 Journal and undo** (design 9.8). `noteJournal(tx, …)` in the same transaction as the change. `undoJournal(id)` for the kinds that can be undone; refuses
`changed_since`. Letters and calls: `not_undoable`.

**Q39.410 Tenant procedures and events.** The five events of design 9.7 are defined here; `finder.started` and `finder.stopped` are sent here. The notifications to the
tenant's admins get their kinds and texts here; the track that has the cause sends them. `finder.status` (states and needs, never a prospect). The others are added by TLFE, TLFL, TLFN in the same module.

**Q39.411 Staff procedures.** `admin.finder.tenant.*`, `plans.*`, `prospects.list`, `waiting.*`, `journal.*` as in design 9.7. Lists have cursors, at most 100 a page.
`setSellsTo` writes `sells_to` with `sells_to_by = 'staff'`, which the planner never overwrites and which ends the low ceiling of the share. `setCallers` takes members of the tenant only.

**Q39.415 Tasks for staff.** `raiseFinderTask(tenantId, code, params)` and `endFinderTask`, table `platform.finder_tasks`: one open per tenant and code, ids and codes only;
`tasks.list`, `.done`. (TADM has a list of its own for platforms; if it is in `main` and open to other parts, use it and leave the table out.)

**Q39.417 Approaches.** An approach (`finder_approaches`, state `planned`) is made when a prospect is handed to its channel; one that is still `planned` is used again. It is `ended` when its letters or its call entry are
finished. A `planned` one goes with its prospect at the purge. Only a prospect that came back to `found` after 12 months gets a second. `prospects` that were approached stay 25 months after their last
approach, then the row goes and the keys stay with the approach.

**Q39.418 What the stop page shows.** `registerStopFacts` (TLFG): from the approach and the prospect the sender's name and address, which data we have (name, address, telephone, e-mail address, what the website said), from which page and when. A prospect already removed: a
general text.

**Q39.412 Stop.** The order's stop, `tenant.stop`, a switch: the running slice ends before its next prospect; `chosen` and `waiting` go back to `fit`; what was
sent stays sent.

**Q39.413 Retention.** `finder.purge` for the tables of this track; 28 days for prospects never approached, by `expires_at` set at the first write; each
removed in the lock of its row and never with a letter under way, an open hold or the state `unsure`. A claim is refused in the last day before the end.

**Q39.414 Scale.** No query without tenant and index; `explain` cases with 100,000 prospects of one tenant; the sweep reads only tenants that are due.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF14 | 0 of 1,000 differ | `node tools/kpi/finder-run.mjs --only KLF14` |
| A day killed at every boundary | 0 prospects twice, 0 steps left out, in 1,000 runs | `node tools/kpi/finder-run.mjs --only kills` |
| KLF11, K1, K2 | 0 leaks | `pnpm verify`, `pnpm kpi:k1`, `pnpm kpi:k2` |

Seeds are fixed and printed; a failing case is kept by name; readings go to `docs/KPI_LOG.md`.

## What changes for people using the app

Nothing until `finder.core` is on for a tenant; then `finder.status` answers.

## Frozen clauses changed

None. Lists grow: tenant tables, keys, procedures, staff procedures.

## Out of scope

Money, letters, calls, reading websites, planning, results.

## Decisions taken by default

1. Own tables for prospects, not records: a tenant orders customers, not a list of thousands of strangers; and they are deleted after 28 days.
2. Queue `bulk` and no new queue: a new one changes `packages/db/src/queue.ts` for everybody. TLFZ measures; if other tenants wait longer than
   the target of `kpi:jobs`, TLFZ adds a queue.
3. The order's stop is heard by event and also read before each approach.

## Screens for later

Staff: a tenant's page (state, mode, plan, prospects, letters waiting, journal). Tenant: the state beside advertising.

## Step outline

"Sonnet medium" for a step that follows this spec inside one package with its tests named; "Opus high" across packages, on the
database, on concurrency, or after one failure. Reviews: Opus high. Fable: S17 once, before the merge: permissions and isolation (COORDINATION section 13, point 1).

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFSS01 | Migrations 3910 to 3914, lists, key | build | tables; tenant rows | Opus high | Opus high | Q39.401 |
| TLFSS02 | Attack cases and a list of which test runs which | test | `test/finder/attacks/*.json` | Opus high | Opus high | Q39.402 to Q39.412 |
| TLFSS03 | Settings, state, binding | build | `core/settings.ts`, `core/state.ts` | Opus high | Opus high | Q39.402 |
| TLFSS04 | Plans and versions | build | `plans/*` | Sonnet medium | Opus high | Q39.403 |
| TLFSS05 | Ports and stand-ins | build | `core/ports.ts`, `test/finder/standins.ts` | Sonnet medium | Opus high | Q39.407 |
| TLFSS06 | The day: row, lease, cursor | build | `run/day.ts`; two workers, one day | Opus high | Opus high | Q39.404 |
| TLFSS07 | Finding | build | `run/find.ts`, `run/enough.ts` with the invented catalogue; empty pages in the middle | Opus high | Opus high | Q39.405 |
| TLFSS08 | Known in the CRM | build | `run/known.ts`, `templates/crm/finder/known.json` | Opus high | Opus high | Q39.406 |
| TLFSS09 | Fitting and choosing, modes | build | `run/choose.ts` | Opus high | Opus high | Q39.408 |
| TLFSS10 | Journal and undo | build | `core/journal.ts` | Opus high | Opus high | Q39.409 |
| TLFSS11 | Stop and start | build | `core/stop.ts`; stop at every step | Opus high | Opus high | Q39.412 |
| TLFSS12 | Tenant procedure `finder.status`; what the stop page shows | build | contract, handler, permission cases; `core/stop-facts.ts` | Sonnet medium | Opus high | Q39.410, Q39.418 |
| TLFSS13 | Staff procedures: tenant, plans, tasks | build | contract, handlers, audit, permission cases; `core/tasks.ts` | Sonnet medium | Opus high | Q39.411, Q39.415 |
| TLFSS14 | Staff procedures: prospects, waiting, journal | build | the same for the lists | Sonnet medium | Opus high | Q39.409, Q39.411 |
| TLFSS15 | Retention and sweep | build | `run/purge.ts`; plans of the queries | Opus high | Opus high | Q39.413, Q39.414, Q39.416 |
| TLFSS16 | Kills and same results | test | `tools/kpi/finder-run.mjs` | Opus high | Opus high | KPIs |
| TLFSS17 | Independent review: isolation and permissions | harden | findings as named tests, repaired | Opus high | **Fable high** | all |
| TLFSS18 | Acceptance and documents | accept | K1, K2, full verify; architecture, how-to | Opus high | Opus high | all |
