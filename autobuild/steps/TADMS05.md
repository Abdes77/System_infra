# TADMS05 · Tasks, invoice lines, the daily look's functions

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1202. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1202`.
- Beside: one at a time of TADMS02b, TADMS01a, TADMS15a, TADMS18a, TADMS13a, TADMS18b, TADMS20a, TADMS06a, TADMS20b, TADMS11a,
  TADMS13b. While this step is open the other one makes no full run (contract section 3).

## Outcome

What a person must do is one row per tenant, platform, code and subject, however often it is asked for; the lines of a platform's
invoice have a place; and the daily look over a platform's whole list can ask about ids it already has and learns numbers, never a
tenant.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- `packages/db/migrations/platform/4121_ads_slots.sql` and `packages/db/test/ads-slots.test.ts` (TADMS04: style, `p_now`)
- docs/HOWTO.md: "How to add a definer function"
- `packages/server/test/isolation/platform-api.test.ts` (`ACROSS_TENANTS` and its cases);
  `packages/server/test/isolation-inputs/platform-api.ts` lines 1 to 40
- with `req`: Q41.1202, Q41.1260 to Q41.1262

## Owns

- `packages/db/migrations/platform/4122_ads_tasks.sql`
- `packages/db/test/ads-tasks.test.ts`
- added lines: `packages/db/src/{contract,platform-api}.ts`, `packages/db/src/schema/platform.ts`,
  `packages/db/test/client-role.extras.json`, `packages/server/test/isolation-inputs/platform-api.ts`,
  `packages/server/test/isolation/{world.ts,client-functions.test.ts,platform-api.test.ts}`,
  `packages/server-admin/src/procedures/delete.ts`, `packages/server-admin/src/restore/outside.ts`,
  `packages/server-admin/test/export-delete/export-delete.test.ts`, `docs/THREAT_MODEL.md` (one row `CF-8 (TADMS05)`)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Tables `platform.ads_tasks` and `platform.ads_invoice_lines` as in Q41.1202. `code` has a format check only (the closed list is
  code: TADMS12a, and `alarm_<code>` grows with other tracks); `for` is `staff` or `tenant`; `state` `open` or `done`; `answer`
  `allow`, `refuse`, `again`, `give_up` or null; `params` a jsonb object of at most 4 KiB; `note` at most 500 characters.
  `ads_invoice_lines.month` is `YYYY-MM`.
- **`platform.ads_due` is not touched** (contract section 6, point 7), although Q41.1202 speaks of its kinds.
- Functions: `ads_task_put(p_platform, p_tenant_id, p_for, p_code, p_params, p_subject, p_now)`: a new open task, or `count` and
  `last_at` of the one that is open; `ads_task_end(p_platform, p_tenant_id, p_code, p_how, p_subject, p_now)` → boolean;
  `ads_tasks_of(p_tenant_id)` → code, platform, params of the open tasks **for the tenant**, never one for staff;
  `ads_unknown_accounts(p_platform, p_external_ids text[])`, refused above 500; `ads_look_note(p_platform, p_run_at, p_external_ids
  text[])`; `ads_look_end(p_platform, p_run_at)` → two numbers, and the task `account_gone` per slot with its external id as
  `subject`.
- A task may have no tenant (for the platform alone) or no platform. `ads_look_note` stamps only slots of the platform given and
  answers nothing. `ads_unknown_accounts` answers only ids it was given: whether an id is known to us is the only thing it tells,
  and TADMS10 judges whether that is too much.
- The functions without a tenant id go into `ACROSS_TENANTS` with a hand-written, rolled-back case each.
- `deleteTenant` removes the tenant's tasks and invoice lines; a task without a tenant stays. `left_minor` and `money_left` are
  TADMS23b's.

## Done when

- both `db:migrate` commands run twice without a change
- `ads-tasks.test.ts`: 20 puts at once of one task leave one row with `count` 20; two subjects are two tasks; the end of a task and
  a new put make a new row; the open task is unique with a null tenant and a null platform too
- the daily look: a slot not stamped and older than 2 days gives one `account_gone`, a younger one none; a list of 501 ids is
  refused; the answers hold no tenant id
- deletion of A leaves B's rows and tasks without a tenant
- `attacks --step TADMS05`, `pnpm test packages/db` and `pnpm kpi:k1 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/db/test/ads-tasks.test.ts
  packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts
  packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete/export-delete.test.ts`, `node
  autobuild/steps/tadm-checks.mjs attacks --step TADMS05`, `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm test
  packages/db`, `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS05`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS05` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The list of codes and their texts (TADMS12a); the job of the daily look (TADMS24); comparing invoices (TADMS25).

## Review

By an agent that did not see the work, on Opus at high effort. Try to read a staff task as a tenant, to end or count up another
tenant's task, and to find out by any answer which tenant holds an account. A reviewer does not run the full `pnpm verify` (contract
section 1).
