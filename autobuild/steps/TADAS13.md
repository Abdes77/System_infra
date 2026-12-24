# TADAS13 · Staff procedures and switches

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1427 Q41.1428`
- Independent of (contract file, section 7): TADAS12b, TADAS12c.

## Outcome

Staff can start, read, launch and switch off the planner, set what it knows and the order of platforms, and nobody else can.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-budget.md
- packages/api-contract-admin/src/advertising/plans.ts, contract.ts; packages/server-admin/src/procedures/advertising/plans.ts,
  audit.ts (TADS's, the pattern)
- packages/server-admin/test/{coverage.test.ts,gate/gate.test.ts,staff-roles/matrix.test.ts},
  packages/api-contract-admin/test/contract.test.ts, and any other list TADAS01 names (`Answers:`);
  packages/server/src/advertising/planner/{values,runs,launch,causes,platforms}.ts

## Owns

- packages/api-contract-admin/src/advertising/planner.ts, packages/server-admin/src/procedures/advertising/planner.ts
- packages/server-admin/test/advertising/planner.test.ts, packages/server/test/advertising/planner/switches.test.ts; rows in the
  tests named under "Read"
- added lines: contract.ts, index.ts, audit.ts (`READ_ONLY_PROCEDURES`), packages/server/src/index.ts (exports)

## Do not change

- Handlers and rights of TADS, TADH, TADY.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- **The rows of the matrix first**, from the table of Q41.1427, not from the contract.
- Routers `planner`, `brief`, `platforms` under TADS's `advertising` router. Thin handlers: right, input, one function of
  `@erp/server`, answer. They write rows and queue a job; none waits for the AI or a platform; a test proves no import of the
  model adapter or the door.
- Every run, plan and file id is looked up under the **named** tenant: `NOT_FOUND`. `planner.launch`: only the last run, mode
  `approve`; `suggest`: `CONFLICT` `suggest_only` with nothing set. `brief.save`, `platforms.setOrder`: `CONFLICT`
  `stale_version`.
- `planner.get` shows codes and the tenant's own brief; an audit row holds ids, codes and which members changed, never a text.
- `planner.run`: opens the run and writes the cause `staff` with its mark in one transaction (`openRun` with `also`; the mark is made first and
  given to both `openRun` as `causeMark` and `addCause` as `mark`), so
  `{ runId }` is answered at once; **`takeOver` stands in the entry and in the `work` of the run it opens**. A run is open
  already: the wish is added as an entry of its own, that run's id is the answer, with `queued: true`.
- `brief.save` adds the cause `brief` in its transaction (`setBrief` with `also`) and answers the ratio found for each picture.
- `planner.launch` is `launchProposed` (TADAS11b): `amounts_changed` and every refusal are `CONFLICT` with the code, the first
  with the new amounts.
- `planner.get` also says, for a campaign with goal `sales` at Meta or TikTok, that the platform optimises for visits only
  (Q41.1417), as a code.
- **The switches** (Q41.1428): `planner.switch` writes `platform.ads_planner.enabled`; the key per tenant; both read at the
  start of each slice, through at most 60 seconds of cache. **With the key off no job of ours runs at all** (`runJob` skips it),
  so nothing is decided while it is off: the first slice after it sees how long nobody worked (TADAS10d): within 24 hours the
  run goes on, later it ends `dropped`, keeps its cause and a new run follows.
- No screen: two lines for autobuild/UI_DEFERRED.md in the report ("Screens for later" of the spec).

## Done when

- `planner.test.ts`: each procedure with the right, without it, with another tenant's id, a stale version; two launches at once
- `switches.test.ts`: off for one tenant and for all between any two slices: no request, version or launch later than 60 s; back
  after 23, 25 and 50 hours, by the key and by the switch: a plan follows each time and no alarm
- `planner.run`: at once with a job that opens one; `takeOver` with and without an open run; two launches at once;
  `amounts_changed`
- `pnpm kpi:k2 --gate` passes
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS13` passes, last of all your `save TADAS13` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Screens:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Screens. A tenant procedure: there is none.

## Review

By an agent that did not see the work, on Fable at high effort. Permissions. Call each procedure as `support`, as `owner`,
without a session and with a foreign id; is anything readable that the right does not cover?

Fable is required here (the owner's rule of 22 December 2026). While the account's Fable usage of the week is 70 % or more the
orchestrator gives this review to Opus and says so; then the reviewer, not the builder, adds this line at the end of
autobuild/FABLE_OWED.md:

```
| TADA | TADAS13 | second look at the six staff procedures (permissions) (independent review done on Opus at high) | `git log --oneline --grep '^TADAS13'` |
```
