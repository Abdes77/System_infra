# TADMS05b · Invoice lines, and the daily look's functions

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1202. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1202`.
- Beside: nothing

## Outcome

The daily look over a platform's whole list can ask about ids it already has and learns numbers, never a tenant; what the accounts
need can be added up; and the lines of a platform's invoice have a place.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 5 6.1 6.15
  6.19 6.24 8`
- `packages/db/migrations/platform/{4121_ads_slots,4122_ads_tasks}.sql` and `packages/db/test/ads-tasks.test.ts`
- `packages/server/test/isolation/platform-api.test.ts` lines 140 to 330 (`ACROSS_TENANTS` and its cases)
- with `req`: Q41.1202, Q41.1244, Q41.1261, Q41.1262

## Owns

- `packages/db/migrations/platform/4123_ads_daily_look.sql`
- `packages/db/test/ads-daily-look.test.ts`
- added lines: `packages/db/src/{contract,platform-api}.ts`, `packages/db/src/schema/platform.ts`,
  `packages/db/test/client-role.extras.json`, `packages/server/test/isolation-inputs/platform-api.ts`,
  `packages/server/test/isolation/{world.ts,client-functions.test.ts,platform-api.test.ts}`,
  `packages/server-admin/src/procedures/delete.ts`, `packages/server-admin/src/restore/outside.ts`,
  `packages/server-admin/test/export-delete/export-delete.test.ts`, `docs/THREAT_MODEL.md` (one row `CF-8 (TADMS05b)`)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `platform.ads_invoice_lines` as in Q41.1202, `month` `YYYY-MM`, amounts and currency checked; `RESTORE_OUTSIDE` `keep`;
  `deleteTenant` removes the tenant's lines.
- `ads_unknown_accounts(p_platform, p_external_ids text[])`, refused above 500; `ads_look_note(p_platform, p_run_at, p_external_ids
  text[])`; `ads_look_end(p_platform, p_run_at)` → two numbers, and the task `account_gone` per slot with its external id as
  `subject`; `ads_need_put(p_platform, p_tenant_id, p_minor, p_now)`; `ads_need_sum(p_platform)` → bigint; `ads_trades_put(p_list
  jsonb, p_now)` (contract section 6, point 19): an array of at most 256 KiB, `{ id, name, parentId }` each, into that one key.
- `ads_look_note` stamps only slots of the platform given and answers nothing. `ads_unknown_accounts` answers only ids it was given:
  whether an id is known to us is the only thing it tells, and TADMS10 judges whether that is too much. **A slot without an external
  id** (contract section 6, point 15) is never "gone".
- **Closed accounts** (contract section 6, point 24; the columns stand in 4121): `ads_look_end` sets `missing_since`, when it is
  null, for every `used` or `freed` slot that this complete look did not stamp; `account_gone` is written, and "gone" counted, only
  for slots with neither `closed_at` nor `ended_at`. `ads_look_note` clears `missing_since`; when `ended_at` is set, an account
  thought gone is there again: it clears `ended_at` too and sets `watch_due_at` null, so that the look goes on at once. The look
  itself is TADMS05c's.
- All but `ads_need_put` take no tenant id: they go into `ACROSS_TENANTS`, each with a hand-written, rolled-back case.
- A line in `docs/DECISIONS.md`: the invoice lines and these functions stand in 4123, not in 4122 as Q41.1202 says, and why.

## Done when

- both `db:migrate` commands run twice without a change
- `ads-daily-look.test.ts`: a slot not stamped and older than 2 days gives one `account_gone`, a younger one and one in doubt none;
  a list of 501 ids is refused; the answers hold no tenant id; the sum leaves out other platforms; a list of trades that is no array
  or over 256 KiB is refused
- `missing_since`: set by the first complete look without the account, kept by the second, cleared when it is seen; a closed slot
  gives no `account_gone`; an ended account that is seen again has `ended_at` and `watch_due_at` null
- deletion of A leaves B's lines
- `attacks --step TADMS05b`, `pnpm test packages/db` and `pnpm kpi:k1 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/db/test/ads-daily-look.test.ts
  packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts
  packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete/export-delete.test.ts`, `node
  autobuild/steps/tadm-checks.mjs attacks --step TADMS05b`, `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm test
  packages/db`, `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS05b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS05b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The look at closed accounts (TADMS05c); the job of the daily look (TADMS24); comparing invoices (TADMS25).

## Review

By an agent that did not see the work, on Opus at high effort. Find out by any answer which tenant holds an account, or change
another tenant's slot, need or line. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS04: checks of 4121 that rows must satisfy besides the brief's: `waiting` and `held` have a tenant, `asked_at` and `seen_at`; every state but `waiting` has `taken_at`; `waiting` has no external id; `freed` has `freed_at` and `closed_at`; a `used` or `freed` row without an external id has no tenant (set both in one statement); `need_minor` stands with `need_at`; `left_minor` with `left_currency` and `left_at`; ids have 1 to 100 visible ASCII characters without a space.
- TADMS20b: in this repository's fast-check (5.0.1) `fc.assert` returns a promise: every property test awaits it.
- TADMS05a: whoever writes `platform.ads_tasks` directly: `done` needs `done_at`; `done_by`, `answer` and `note` stand only on a done task; the open one is unique by the index `ads_tasks_open_key` on expressions, so `on conflict` must name `(coalesce(tenant_id, zero uuid), coalesce(platform, ''), code, subject) where state = 'open'`. `ads_task_put` refuses (23514) an open task that is for somebody else. `ads_task_end`'s `p_how` is stored as `answer`; null means that it ended by itself.
- TADMS05a: a test with many connections at once uses about 8 and closes them at once: the server allows 100 and test files run side by side.
