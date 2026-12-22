# TADAS13 · Staff procedures and switches

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1427, Q41.1428. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1427 Q41.1428`
- Independent of (may be built beside; contract file, section 7): TADAS12b.

## Outcome

Staff can start, read, launch and switch off the planner, set what it knows and the order of platforms, and nobody else can.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- packages/api-contract-admin/src/advertising/plans.ts, contract.ts; packages/server-admin/src/procedures/advertising/plans.ts,
  audit.ts (TADS's, the pattern)
- the matrix, coverage and gate tests those procedures stand in;
  packages/server/src/advertising/planner/{state,runs,launch,causes,platforms}.ts

## Owns

- packages/api-contract-admin/src/advertising/planner.ts, packages/server-admin/src/procedures/advertising/planner.ts
- packages/server-admin/test/advertising/planner.test.ts, packages/server/test/advertising/planner/switches.test.ts; rows in the
  matrix, coverage and gate tests
- added lines: contract.ts, index.ts, audit.ts (`READ_ONLY_PROCEDURES`), packages/server/src/index.ts (exports)

## Do not change

- Handlers and rights of TADS, TADH, TADY.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- **The rows of the matrix first**, from the table of Q41.1427, not from the contract.
- Routers `planner`, `brief`, `platforms` under TADS's `advertising` router. Thin handlers: right, input, one function of
  `@erp/server`, answer. They write rows and queue a job; none waits for the AI or a platform; a test proves no import of the
  model adapter or the door.
- Every run, plan and file id is looked up under the **named** tenant: `NOT_FOUND`. `planner.launch`: only the last run, mode
  `approve`; `suggest`: `CONFLICT` `suggest_only` with nothing set. `brief.save`, `platforms.setOrder`: `CONFLICT`
  `stale_version`.
- `planner.get` shows codes and the tenant's own brief; an audit row holds ids, codes and which members changed, never a text.
- **The switches** (Q41.1428): `planner.switch` writes `platform.ads_planner.enabled`; the key per tenant; both read at the
  start of each slice, through at most 60 seconds of cache. Open runs wait and go on when it is back within 24 hours, else they
  end `dropped`.
- No screen: two lines for autobuild/UI_DEFERRED.md in the report ("Screens for later" of the spec).

## Done when

- `planner.test.ts`: each procedure with the right, without it, with another tenant's id, a stale version; two launches at once
- `switches.test.ts`: off for one tenant and for all between any two slices: no request, version or launch later than 60 s; back
  after 23 and 25 hours
- `pnpm test packages/server-admin packages/api-contract-admin` and `pnpm kpi:k2 --gate` pass
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server-admin/test/advertising/planner.test.ts packages/server/test/advertising/planner/switches.test.ts`,
  `pnpm test packages/server-admin packages/api-contract-admin`, `pnpm kpi:k2 --gate`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS13` (the full `pnpm verify`; contract file, section 1)
  ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Screens:`, `Size:`

## Out of scope

- Screens. A tenant procedure: there is none.

## Review

By an agent that did not see the work, on Fable at high effort (required: the owner's rule of 22 December 2026; contract file,
section 1, says what happens at 70 % of the week's usage). Permissions. Call each procedure as `support`, as `owner`, without a
session and with a foreign id; is anything readable that the right does not cover? A reviewer does not run the full
`pnpm verify`.
