# TADMS13c · Accounts to open, and the job

- Mark: after TADS, TADK, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1216, Q41.1217, Q41.1221, Q41.1222. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1216
  Q41.1217 Q41.1221 Q41.1222`.

## Outcome

When a tenant starts, the right requests exist with their reasons and questions, they move by themselves when a reason ends, and
nothing is asked twice or opened by a loop.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.6 6.7 6.10
  6.16 6.20 7.choose-rules 6.39 8`
- with `req`: Q41.1216, Q41.1217, Q41.1220 (the reasons), Q41.1221, Q41.1222
- `packages/server/src/advertising/managed/{choose-rules,request,reasons,settings,details,trade-check,tasks}.ts`
- `packages/server/src/advertising/{jobs,index}.ts`, `packages/server/src/advertising/core/{state,clock,needs}.ts`; one job of TADS
  with `ads_due_begin` and `ads_due_done`
- `packages/ads/src/{capabilities,change}.ts` (`CAPABILITIES`, `objectMarker`)
- docs/HOWTO.md: "Add a job", "React to an event"

## Owns

- `packages/server/src/advertising/managed/{choose,facts,job,index,stage}.ts`
- `packages/server/test/advertising/managed/{choose,job,wanted-platforms}.test.ts`
- `packages/server/src/advertising/{jobs,index}.ts` (added lines), `packages/server/test/isolation-jobs/advertising-tadm.ts`
- `packages/db/migrations/platform/4124_ads_due_kinds.sql`, only if TADMS01 asked for it; its list is the union of all kinds in
  `main`, `leads`, `results` and `results_scan` included

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `choose.ts`: `canOpen(db, platform)`, `accountStates(db)`, `accountsToOpen(db)`, `registerWantedPlatforms`, `wantAccount(db,
  actor, platform, source)`: they read and ask, `choose-rules.ts` decides.
- `facts.ts`: for each reason of Q41.1220 whether it holds and `waitsFor` (from the code's `for` in `TASKS`), read in one place,
  used here and under the locks of TADMS14. The marker is `objectMarker(tenantId, 'managed_account', '<platform>/<round>', null)`.
- The job `advertising.accounts` (Q41.1221): `ads_due_begin` first, `ads_due_done` last; slices of 4 seconds; a second run at once
  does no harm. It raises and ends the tasks of the reasons; `slot` and `quota` put **one** task `open_by_hand` for the platform,
  with params null (Q41.1270; contract section 6, points 16 and 20: its number and its end are TADMS24's). Creating is a call that
  TADMS14 fills: until then a request rests in `ready`. `no_answer_since` is set and cleared where the provider is asked.
- **The customer's data** (`followDetails(db, { changed, now })` of `details.ts`, TADMS11b): on the event `advertising.details.changed` the job
  calls it with `changed: payload.members`, because a process that ends between the save and its tasks leaves nothing else that puts them;
  and with an empty `changed` when a legal entity, a domain or a knowledge source may have changed. Twice does no harm.
- **`stage.ts`**: `stageOf(tenantId)` and `mayOpen(stage)` (contract section 6, point 39). The job runs in every stage; each
  action that opens asks, here for beginning a request and for `ready`. When chain F's form is in `main`, its
  `defineJob` names `account: 'records'`.
- The event of Q41.1222: `{ accountId, platform, state }` on TADS's topic; every reader checks which member is there (contract
  section 6, point 6).
- `index.ts` exports the names of Q41.1267 that exist; `exports.test.ts` comes with TADMS26. If `advertising/planner/` is in `main`:
  connect `registerWantedPlatforms` where the server starts, with `wanted-platforms.test.ts` through both.

## Done when

- `choose.test.ts`: the twelve tenants of `choice.json` through the database; each point of `canOpen`; France at TikTok falls out
  before a place is taken
- `an unpaid account opens nothing` (contract section 6, point 39; through the runner): `restricted` and `shut`, wanted platforms,
  money, no reason left: no request begun, none `ready`, reason `stopped`; the stage changes between the start of the run and the
  write: held; the stage cannot be read: held; `ok` again: it goes on
- `a task that was lost after the save comes back`: the data saved, its tasks not written, the event alone: `details_changed` names the members
- `job.test.ts`: `advertising.started` writes requests and questions at once and creates nothing without money; each reason comes
  and goes with its task; killed at a seam and run again; two runs at once; tenant A's job with B's id does nothing
- `attacks --step TADMS13c` and `pnpm kpi:k1 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/choose.test.ts packages/server/test/advertising/managed/job.test.ts
  packages/server/test/isolation/jobs.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS13c`, `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS13c`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS13c` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Creating (TADMS14), doubt (TADMS15b), Pages (TADMS16a).

## Review

By an agent that did not see the work, on Opus at high effort. Stop and start a tenant in a loop, change its trade, budget and
settings between two runs, and count requests, tasks and events. A reviewer does not run the full `pnpm verify` (contract section
1).

## From steps that were built before

- TADMS04: `ads_slot_take` answers `shut` without writing anything (nobody queues at a closed platform) and refuses any isolation level but read committed; `ads_slot_used` is also false when the tenant has no place or its place holds another account id.
- TADMS13a (review): a request that goes `waiting` (`slot`) to `ready` and back gets a new `reason_since` each time, so the 24 hours of Q41.1217 (passed over) would never end. Try the slot again without leaving `waiting`.
- TADMS13a (review): `wantRequest` and `barRequest` write no audit row or event themselves; your change must.
- TADMS04 (review): in one transaction call `ads_slot_take` before every other slot function, and never take places at two platforms in one transaction: the platform locks are held to its end, and two tenants in the opposite order would deadlock.
- TADMS04 (review): `ads_slot_used` is false also when the tenant was deleted a moment ago; the account then exists at the platform and no slot row has its id.
- TADMS04 (review): ids are compared letter by letter: `111-111-1111` and `1111111111`, or `act_1` and `1`, are two ids to the table. Always pass the one form the wire gives.
- TADMS05a (review): `ads_task_put` and `ads_task_end` now lock the tenant's row themselves, so they may be called in any number in a transaction. `ads_slot_used` and `ads_slot_free` do not: a transaction that calls one of them and then writes a task or takes a place must lock the tenant's row before (`ads_slot_take` or a task call first), or it can deadlock with `deleteTenant`.
- TADMS05a (review): a transaction that writes several tasks writes them in a fixed order (by code, then subject), and calls `ads_slot_take` before them. Tasks without a tenant have no tenant's row to lock, so there the order is all there is.
- TADMS11a (review): Microsoft's wire takes a legal name of at most 100 characters, `legal_name` may have 200; the refusal comes in `canOpen` (Q41.1217).
- TADMS13b (review): `quota` lasts 24 hours, and passed over begins at 24 hours. When the job first moves such a request to `ready`, sends it and gets `quota` again, `reason_since` is new each day and the platform is never passed over, so the tenant waits for ever at a full platform. Ask `platformStates` and `accountsToOpen`, and write what they begin, before the reason `quota` is ended.
- TADMS13b (review): never change `reason_since` while the reason stays the same; the 24 hours and 7 days are counted from it alone now. `passed_over_at` is only written back and shown.
- TADMS13b (review): `nothingToOpen` can be true while a request stands in `waiting` with the reason `shut`; the task and the need are put then too.
- TADMS00: `ads_slot_used` and `ads_slot_extra` throw (`23514`) for an id, parent, currency or zone of a wrong form. Pass null for what the platform did not say, never an empty text.
- TADMS00: put the answer of `missingFor` into the task `advertiser_data` as it is; the names are those of the columns.
