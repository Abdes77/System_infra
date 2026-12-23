# TADMS05a · Tasks

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1202. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1202`.
- Beside: TADMS18b

## Outcome

What a person must do is one row per tenant, platform, code and subject, however often it is asked for, and a tenant sees its own
tasks only.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 5 6.1 6.7
  6.16 8`
- `packages/db/migrations/platform/4121_ads_slots.sql` and `packages/db/test/ads-slots.test.ts` (TADMS04: style, `p_now`)
- docs/HOWTO.md: "How to add a definer function"
- `packages/server/test/isolation-inputs/platform-api.ts` lines 1 to 40
- with `req`: Q41.1202, Q41.1260

## Owns

- `packages/db/migrations/platform/4122_ads_tasks.sql`
- `packages/db/test/ads-tasks.test.ts`
- added lines: `packages/db/src/{contract,platform-api}.ts`, `packages/db/src/schema/platform.ts`,
  `packages/db/test/client-role.extras.json`, `packages/server/test/isolation-inputs/platform-api.ts`,
  `packages/server/test/isolation/{world.ts,client-functions.test.ts,platform-api.test.ts}`,
  `packages/server-admin/src/procedures/delete.ts`, `packages/server-admin/src/restore/outside.ts`,
  `packages/server-admin/test/export-delete/export-delete.test.ts`, `docs/THREAT_MODEL.md` (one row `CF-8 (TADMS05a)`)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `platform.ads_tasks` as in Q41.1202. `code` has a format check only (the closed list is code: TADMS12a, and `alarm_<code>` grows
  with other tracks); `for` is `staff` or `tenant`; `state` `open` or `done`; `answer` `allow`, `refuse`, `again`, `give_up` or
  null; `params` a jsonb object of at most 4 KiB; `note` at most 500 characters. `subject` has a length check only (at most 200): no
  check or function ties a code to a subject, to a managed account or to a request (contract section 6, point 16).
- **`platform.ads_due` is not touched** (contract section 6, point 7), although Q41.1202 speaks of its kinds. The invoice lines are
  TADMS05b's.
- Functions: `ads_task_put(p_platform, p_tenant_id, p_for, p_code, p_params, p_subject, p_now)`: a new open task, or `count` and
  `last_at` raised and `params` replaced, or kept when `p_params` is null (contract section 6, point 16); `ads_task_end(p_platform,
  p_tenant_id, p_code, p_how, p_subject, p_now)` → boolean; `ads_tasks_of(p_tenant_id)` → code, platform, params of the open tasks
  **for the tenant**, never one for staff.
- A task may have no tenant (for the platform alone) or no platform. All three take a tenant id, so none goes into `ACROSS_TENANTS`;
  the case of a null tenant is written by hand beside them.
- `deleteTenant` removes the tenant's tasks; a task without a tenant stays. `left_minor` and `money_left` are TADMS23b's.

## Done when

- both `db:migrate` commands run twice without a change
- `ads-tasks.test.ts`: 20 puts at once of one task leave one row with `count` 20 and the params of one of them; a put with null
  keeps the params that stand and gives a new task an empty object; two subjects are two tasks; the end of a task and a new put make
  a new row; the open task is unique with a null tenant and a null platform too
- deletion of A leaves B's rows and tasks without a tenant; `erp_client` gets 42501 on the table
- `attacks --step TADMS05a`, `pnpm test packages/db` and `pnpm kpi:k1 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/db/test/ads-tasks.test.ts
  packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts
  packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete/export-delete.test.ts`, `node
  autobuild/steps/tadm-checks.mjs attacks --step TADMS05a`, `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm test
  packages/db`, `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS05a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS05a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The list of codes and their texts (TADMS12a); the daily look (TADMS05b, TADMS24).

## Review

By an agent that did not see the work, on Opus at high effort. Try to read a staff task as a tenant, and to end, count up or rewrite
another tenant's task. A reviewer does not run the full `pnpm verify` (contract section 1).
