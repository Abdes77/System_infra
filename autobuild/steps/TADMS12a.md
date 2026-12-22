# TADMS12a · Tasks and their alert rules

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1260. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1260`.
- Beside: one at a time of TADMS02b, TADMS01a, TADMS15a, TADMS18a, TADMS13a, TADMS18b, TADMS20a, TADMS06a, TADMS20b, TADMS11a,
  TADMS13b.

## Outcome

Everything a person must do has one code, one text and one rule for who ends it, and staff see it when it lies too long.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1260
- `packages/db/migrations/platform/4122_ads_tasks.sql` and the typed methods `ads_task_put`, `ads_task_end`, `ads_tasks_of`
  (TADMS05)
- `packages/server/src/inbox/text.ts` (the text helper to follow)
- docs/HOWTO.md: "Add an alert rule"; `packages/server-admin/src/fleet/alert-rules.ts` lines 1 to 60 and 270 to 285;
  `packages/server-admin/test/fleet/alert-rules.test.ts` lines 95 to 215
- `git show origin/claude/final-build-tadh:packages/server-admin/src/fleet/ads-rules.ts` (the form of a sister rule; read only)

## Owns

- `packages/server/src/advertising/managed/{tasks,text}.ts`, `packages/server/src/advertising/managed/locales/en.json`
- `packages/server/test/advertising/managed/tasks.test.ts`
- `packages/server-admin/src/fleet/ads-task-rules.ts`, `packages/server-admin/test/fleet/ads-task-rules.test.ts`
- added lines: `packages/server-admin/src/fleet/alert-rules.ts`, `packages/server-admin/src/fleet/locales/en.json`,
  `packages/server-admin/test/fleet/alert-rules.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `TASKS`: every code of the table of Q41.1260 with `for`, `hand`, the answers it takes, whether it has a `subject`, and its text
  key; `alarm_<code>` is a pattern, for staff, *hand*. What opens or ends `page_check`, `page_choose` and `page_access` is
  TADMS16a's and TADMS16b's.
- `putAdsTask({ tenantId, platform, code, params, subject, now })` and `endAdsTask({ …, how, now })`: only codes of the list;
  `params` are checked: uuids, codes, member names, whole numbers where the code allows one; anything else throws before a write.
  `tenantTasks(tenantId)`. None is called inside a tenant transaction (contract section 4).
- `mayEnd(code, answer)`: which answers staff may give; a code that ends by itself refuses.
- A text per code in `locales/en.json`, plain English, what to do and why, without a name or an amount; `taskText(code)`.
- Alert rules in `ads-task-rules.ts`: `ads_task_old` (a staff task open for more than 3 days; warning; one condition for the
  platform with a count), `ads_deposit_unclear` (critical), `ads_account_twice` (warning). They read `platform.ads_tasks` only.
  **They stand in `FLEET_RULES` directly after `ISOLATION_DEFECT_RULE`** (contract section 6, point 8). They are rules of the
  staff's alert engine, not alarm codes.

## Done when

- `tasks.test.ts`: the list equals the table of the spec; put twice counts up; each kind of forbidden param is refused; end by staff
  and by itself; a tenant sees only its own tenant tasks
- every code has a text, every text a code
- `ads-task-rules.test.ts`: each rule at its threshold and below, resolved afterwards, no unfilled placeholder;
  `alert-rules.test.ts` with the new list passes
- `attacks --step TADMS12a` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/tasks.test.ts
  packages/server-admin/test/fleet/ads-task-rules.test.ts packages/server-admin/test/fleet/alert-rules.test.ts`, `node
  autobuild/steps/tadm-checks.mjs attacks --step TADMS12a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS12a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS12a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- `connectAdsTasks`, needs and states (TADMS12b); the staff procedures (TADMS26).

## Review

By an agent that did not see the work, on Opus at high effort. Try to get a name, an amount or a platform's message into a task.
Read each text as the person who has to act on it. A reviewer does not run the full `pnpm verify` (contract section 1).
