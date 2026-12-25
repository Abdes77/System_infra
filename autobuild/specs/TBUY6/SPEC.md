# Spec of track TBUY6: one stop for a module, for all tenants

Part 49 (`docs/design/part-49.md`, read 4.6, 5 and "Screens"; the behaviour comes from `docs/design/part-55.md` D27). Our staff can stop a module for every tenant at once, with a reason and without a deployment, and release it again.
Parts 49, 53, 55 and 57 connect to it; none of them builds a stop of its own. Needs: nothing. Migration `platform/4980_module_stops.sql`; numbers 4980 to 4989 are this track's. Step ids `TBUY6S01` and on. Branch `claude/final-build-tbuy6`.
Held: no track of parts 49 to 57 starts before TIP2 and TIP8 are in main or in the lane as code. This one needs nothing of part 48, but stays held with them until the chain lifts it.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. Texts come from the catalog in every language file.

## Where the track starts

- A feature can be taken from one tenant (`overrides.setFeature`, at most 30 s through `platform_api.tenant_runtime`), not from all at once.
- `authorizeProcedure` in `packages/server/src/middleware/rpc.ts` checks stage, then feature, for every call; `routes/audit-export.ts` passes it too. TAS8 (part 46) moves these checks into `gateProcedure`; if it is merged, the new check goes there.
- `packages/jobs/src/run.ts` leaves a job whose tenant lacks the feature; `schedules.ts` does not queue it. `@erp/jobs` may import `@erp/db` only. A handler can answer `{ again: { afterSeconds } }`.
- Pattern of a platform setting read by the client role: `0060_design_settings.sql`, `platform_api.design_default()`. Error codes: `packages/api-contract/src/errors.ts`. Staff procedures: `packages/server-admin/src/procedures/`; staff pages: `apps/admin/src/routes/operations/`.

## Requirements

- **Q49.91 Data.** `platform.module_stops` (`key text primary key`, `reason`, `set_by`, `set_at`). `platform_api.module_stopped(key text) returns boolean`, execute for `erp_client` and `erp_admin`; `platform_api.module_stop_set(key text, stopped boolean, reason text, actor uuid)`, execute for `erp_admin` only. The table itself is out of reach of `erp_client`.
- **Q49.92 Reading.** `moduleStopped(key): Promise<boolean>` in `packages/db/src/module-stops.ts`: kept 5 s per process and key; when it cannot be read, the last known value for 5 minutes, then stopped. In force in every process within 10 s, for a stop and for a release.
- **Q49.93 Registry.** `defineModuleStop({ key, title, features, reading: 'goes_on' | 'stops' })` in `packages/server/src/stops/registry.ts`, called by the owning module. A feature belongs to at most one key; a second claim fails at start. A key may have no features (`supplier.<key>`): the module asks `moduleStopped` itself.
- **Q49.94 Requests.** After the feature check: a procedure whose feature has a stopped key answers `MODULE_STOPPED` (503, `data.key`) when it is not `effect: 'read'`, and with `reading: 'stops'` also when it is. The answer never holds the reason typed by staff. A feature without a key costs one look in a map and no statement.
- **Q49.95 Jobs.** `defineJob` takes an optional `stop: key`. Stopped: a job from an event or from the queue comes again after 300 s and is neither done nor failed; a schedule is skipped. A job already running ends its slice; long jobs ask between slices. After the release nothing is missing and nothing ran twice.
- **Q49.96 Staff.** `moduleStops.list` gives every registered key with title, reading, state, who, when, reason; `moduleStops.set { key, stopped, reason }`: permission `jobs.manage`, unknown key refused, reason 1 to 500 characters, one row in the staff audit in the same change, no change when the state is already so: **setting a stop that already stands never changes `set_at`** nor the reason, also through `module_stop_set` itself (`on conflict do nothing`; part 56 counts the time a stop has stood from it; test: set twice, a minute apart, by two people).
- **Q49.99 An account that does not pay** (design 4.6; one rule for every job of all parts). `defineJob` takes `account: 'waits' | 'records'`. `accountOpen(state)` in `packages/jobs/src/account.ts`: status `active` and stage neither `restricted` nor `shut`, the test of `workspaceRefusal` in `packages/server/src/import-schedules/fire.ts`, which then calls this one. `waits`: a schedule passes the account by; a job from an event or the queue comes again after 3,600 s, neither done nor failed; nothing is written, sent or ended. `records`: runs always. `tools/checks/job-account.mjs` with a fixture: a `defineJob` under the folders of parts 48 to 57 without the member fails `pnpm check`. Tests with a job of the tests' own of each kind: stage `past_due` runs; `restricted`, `shut` and a status that is not `active`: the waiting one writes no row and sends no mail while the recording one books its payment; open again: the waiting one runs once, with the day of today; a job that ignores the member and writes is caught by the test.
- **Q49.97 Staff page.** `/operations/stops` in `apps/admin`: every key with its state; stop after typing the reason and confirming what it affects; release; who did it and when. States: loading, empty, no right, error. Works on a phone. The client app shows the catalog text of `MODULE_STOPPED` ("This function is paused. Nothing is lost.") where a call is refused.
- **Q49.98 Isolation and documents.** Attack case 15 of design 5; `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Make a module stoppable"), `docs/RUNBOOK.md` ("Stop a module for everyone"), `docs/THREAT_MODEL.md`, `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| In force | stop and release seen by two server processes and one worker within 10 s | `pnpm test packages/server/test/stops` |
| Jobs | 1,000 queued jobs over a stop and a release, workers killed in between: each done exactly once | `pnpm test packages/jobs/test/stops.test.ts` |
| Database away | reading fails for 1 minute: last value; for 6 minutes: stopped; ordinary procedures untouched | `pnpm test packages/db/test/module-stops.test.ts` |
| Request path | 0 more statements for a procedure without a key, at most 1 per 5 s per process and key with one; not slower than `autobuild/kpi.json` at the start by more than its noise | `pnpm kpi:k6` |
| Staff page | 0 findings, right at 390 and 1,280 px, light and dark | `pnpm test:a11y`, component tests |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until our staff stops a module. Then its actions are refused with a clear sentence, and reading goes on unless the module says otherwise.

## Reuse

The path of `design_default`, the request path, the job runner, the staff audit, the parts of `apps/admin/src/routes/operations/`. From npm nothing. Written new: one table, one cached read, one registry.

## What it uses of part 48

Nothing.

## Independent review

S04, Fable at high effort, before the merge: a new refusal in the place that decides permissions. It examines that the check only ever refuses more, that nothing passes by it, who can set a stop, and what happens when the read fails.

## Frozen clauses changed

`docs/contracts/tenancy.md` 3: the rows for `module_stopped` and `module_stop_set` in the wording of design section 6, and `packages/db/test/contract/platform-api.test.ts` if its list is exact. If a frozen test lists the error codes, `MODULE_STOPPED` too. With a `- CONTRACT` line and the review of its step.

## Out of scope

Stopping one tenant (feature keys do that); a stop set by a program by itself; the keys of other parts: each module registers its own.

## Decisions taken by default

- Reading goes on when a module is stopped, unless its key says `reading: 'stops'`.
- When the state cannot be read for 5 minutes, the module counts as stopped: it is an emergency brake.
- Users see that the function is paused, never the reason.

## Screens

Look: `autobuild/designs/vanyre/`, board 27. Staff screens only in the staff packages. One short browser path; the rest as component tests.

| Screen | Procedures | Step |
| --- | --- | --- |
| Stopped modules (staff) | `moduleStops.list`, `moduleStops.set` | S03 |

## Step outline

Models by section 13: Opus at high for steps across packages or on the request path; Sonnet at medium for one page and the acceptance; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBUY6S01 | Table, functions, staff procedures | build | `4980`, `module-stops.ts`, `moduleStops.*`, contract rows. `pnpm db:migrate` twice, `pnpm test packages/db/test/module-stops.test.ts`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q49.91, Q49.92, Q49.96 |
| TBUY6S02 | Registry, requests, jobs | build | `registry.ts`, the check, `stop` and `account` in `defineJob`, `accountOpen`, the check `job-account`, the text for users. `pnpm test packages/server/test/stops packages/jobs/test/stops.test.ts`, `pnpm kpi:k6` | opus, high | opus, high | Q49.93 to Q49.95, Q49.98, Q49.99 |
| TBUY6S03 | Screen: stopped modules | build | The staff page; one browser path. Component tests, `pnpm test:a11y` | sonnet, medium | opus, high | Q49.97 |
| TBUY6S04 | Independent review | review | Design 5 for TBUY6; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TBUY6S04` | opus, high | **fable, high** | all |
| TBUY6S05 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q49.98 |

Order: S01, S02, S03, S04, S05.
