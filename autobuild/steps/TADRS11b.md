# TADRS11b · [after TADM] Capacity: managed accounts, the staff's task, the switches

Brief to be corrected from TADRS04.

## Outcome

A managed account is opened only when the platform has a place for it; the request waits otherwise and the planner takes another platform after a day; staff see one task for a full platform.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.2211 Q41.2212`; `autobuild/specs/TADM/SPEC.md` Q41.1220, Q41.1223, Q41.1227 (`grep -n "^\*\*Q41.12"`)
- `packages/server/src/advertising/managed/{create,reasons,facts,tasks,choose-rules}.ts`; `CAP/{ask,settings}.ts`

## Owns

- `packages/server/src/advertising/managed/create.ts`, `packages/server/src/advertising/managed/reasons.ts`, `packages/server/src/advertising/managed/facts.ts`, `packages/server/src/advertising/managed/tasks.ts`, `packages/server/src/advertising/managed/choose-rules.ts`
- `packages/server/src/advertising/locales/en.json`, `CAP/ask.ts`, `CT/managed.test.ts`, `CT/imports.test.ts`, `packages/server/test/advertising/managed/**` (added cases, and lists of reasons and tasks that grew)
- `autobuild/kpi.json`, `docs/KPI_LOG.md`

## Settled

- **TADM's claim** asks under its locks, before `ads_slot_take`, held for 36 hours. `wait`: the request stays `waiting`, reason `capacity`, which stands before `slot` and is passed over after 24 hours like `slot`. A slot that is refused gives the place back. Each run of the job for a request in `sending` or `unknown` renews the place; a renewal never fails, whatever the limit is now.
- The order of the locks: the advisory lock of capacity comes directly before that of the slots, in every path; TADM's test of the order gets the line.
- **The task `capacity_full`**: no tenant, one for each platform, put when somebody waits (a connection too), ended when nobody waits; staff can end it. Its text says what to do: ask the platform for more, or raise the setting.
- Staff who make an account by hand (`by_hand`) are not asked for a place; the account counts once its route lives.
- **Switches**: `on: false` for a platform, a tenant's id in `passes`: both act with the next call.
- Accounts that run are never asked: a limit set below today's number stops nothing.

## Done when

- `managed.test.ts`: full, passed over after 24 hours, the place renewed in `sending` and `unknown` at a lowered limit, a refused slot gives it back, a mixed queue of connections and requests by age, the task put once and ended, both switches; with a limit below what runs every request, pause and read of the running accounts leaves
- `node tools/kpi/ads-managed.mjs --only KAD17 --gate` in full, once, by the builder, nothing beside it, recorded with this step's id (`C kpis TADRS11b KAD17`)
- `C quick CT/ packages/server/test/advertising/managed packages/server/test/advertising/accounts`, `C types`, `C needs`, `C scope TADRS11b` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `For the screens:`, `Lists that grew:`

## Out of scope

- The platform's own growth caps (TADM's slots); moving a tenant to another platform (TADA).
