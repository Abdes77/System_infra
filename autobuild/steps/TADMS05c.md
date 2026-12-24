# TADMS05c · Closed accounts: which are looked at, and what was seen

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1202, Q41.1253. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1202 Q41.1253`.

## Outcome

One rule in the database says which accounts no tenant's job looks after any more; the platform's job gets one of them at a time and
writes what it saw; and staff's alerts read from one place what was spent after closing and how old that knowledge is.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 5 6.1 6.15
  6.16 6.23 6.24 6.25 8`: these points win over the requirements
- `packages/db/migrations/platform/{4121_ads_slots,4122_ads_tasks,4123_ads_daily_look}.sql` and
  `packages/db/test/ads-daily-look.test.ts`
- `packages/db/migrations/platform/0641_billing_state.sql` lines 1 to 30 and 110 to 170, `0644_billing_notices.sql` lines 40 to 100:
  how billing closes a tenant (`tenant_billing.state`, `state_since`, `tenants.status`, `closed_at`)
- `packages/server/test/isolation/platform-api.test.ts` lines 140 to 330 (`ACROSS_TENANTS` and its cases)
- with `req`: Q41.1202, Q41.1253

## Owns

- `packages/db/migrations/platform/4126_ads_closed_accounts.sql`
- `packages/db/test/ads-closed-accounts.test.ts`
- added lines: `packages/db/src/{contract,platform-api}.ts`, `packages/db/test/client-role.extras.json`,
  `packages/server/test/isolation-inputs/platform-api.ts`,
  `packages/server/test/isolation/{world.ts,client-functions.test.ts,platform-api.test.ts}`, `docs/THREAT_MODEL.md` (one row `CF-8
  (TADMS05c)`)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- **Which slot is watched stands in one place**, a view or function of 4126 that all the others use: the rule of contract section 6,
  point 24, and `since` as in point 25. It asks for the **account**, not for the tenant.
- `ads_watch_next(p_platform, p_now)` → at most one row: `slot_id`, `external_id`, `parent_external_id`, `currency`, `time_zone`,
  `watch_from date` (the day after `since` in the account's zone; UTC when the zone is null or unknown), `closed boolean` (the
  slot's `closed_at` is set), `closed_at`, `close_ok_at`, `missing_since`, `cap_minor`. The one due longest, `for update skip
  locked`, and it is leased: `read_at` = `p_now`, `watch_since` when null, `watch_due_at` one hour later. **The time of grace:** a
  watched slot without `closed_at` whose `tenants.closed_at` is 30 days old gets `closed_at` = `tenants.closed_at` here, before it
  is answered.
- **It answers an external id the caller did not give**, against the sentence of Q41.1202, because the job has nobody else to ask:
  never a tenant, and never an account that is open, that is, one without `closed_at` whose tenant is not closed.
- `ads_watch_note(p_slot_id, p_now, p_ok, p_new_days, p_running, p_usable, p_cap_minor, p_close_ok, p_gone, p_parent_external_id,
  p_currency, p_time_zone)`:
  - a whole reading sets `read_ok_at`, clears `failed_since`, and is due again in 20 hours when nothing runs, else in 1; any other
    sets `failed_since` when it is null and is due in 1 hour;
  - `p_new_days` is merged by the greater of each day. When the sum grows: `new_minor`, `new_at` and, in the same transaction, the
    task `close_by_hand` with the slot's tenant (or none) and the external id as subject, `why` `spending`. `failed_since` older
    than 48 hours: the same task, `why` `unread`, at most once a day;
  - `ended_at`, and an open `close_by_hand` ends: `p_gone` with `missing_since` 2 days old, or `close_ok_at` 3 days old and a whole
    reading with `p_usable` false, `p_running` 0 and `new_at` not after it;
  - the last three may be null and fill only what is null in the slot, never what stands there. A slot that is not watched is not
    changed.
- `ads_slot_closed(p_platform, p_tenant_id, p_external_id, p_now)` → boolean, for a closing that stopped between two databases
  (contract section 6, point 28): only the slot of this tenant with this id that lacks `closed_at` gets it, stays `used` and loses
  its `tenant_id`, as after `force`; true when it changed something.
- `ads_closed_accounts()`: `erp_admin` only, the columns of point 25 in that order.
- `ads_watch_next` and `ads_watch_note` take no tenant id: they go into `ACROSS_TENANTS`, each with a hand-written, rolled-back
  case.
- A line in `docs/DECISIONS.md`: why these functions have a file of their own, 4126, and why one of them answers an id.

## Done when

- both `db:migrate` commands run twice without a change
- `ads-closed-accounts.test.ts`, which is watched: the closed account of an **open** tenant (given back, forced, a second account)
  yes; an open account of an open tenant no, also when the tenant has a closed one on another platform; one whose tenant was closed
  by `billing_advance`, run for real on a trial that is over, yes, without `closed_at` on day 29 and with it on day 30; a deleted
  tenant's yes; `waiting`, `held`, without an external id, ended: no
- `since` is never null and `watch_from` is the day after closing although the first look came 5 days later; currency and zone are
  filled when null and kept when set
- two workers at once get two slots; 100 spent on one day read as 100, then 80, then with 50 on another day: 100, 100, 150 and a
  task with `count` 2; a failed reading keeps `new_minor` and `read_ok_at`; 47 and 49 hours; both ways to `ended_at`, and "not
  usable" alone none
- `ads_slot_closed`: another tenant's slot, a further id, a slot that has `closed_at`: false, nothing changed
- `ads_closed_accounts()`: each null of point 25 occurs; `erp_client` gets 42501
- `attacks --step TADMS05c`, `pnpm test packages/db` and `pnpm kpi:k1 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/db/test/ads-closed-accounts.test.ts
  packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts`, `node
  autobuild/steps/tadm-checks.mjs attacks --step TADMS05c`, `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm test
  packages/db`, `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS05c`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS05c` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The job (TADMS24b); the alert rule (TADO).

## Review

By an agent that did not see the work, on Opus at high effort. Get an account that is open out of `ads_watch_next`, or a closed one
past it for good; learn a tenant from any answer. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS04: checks of 4121 that rows must satisfy besides the brief's: `waiting` and `held` have a tenant, `asked_at` and `seen_at`; every state but `waiting` has `taken_at`; `waiting` has no external id; `freed` has `freed_at` and `closed_at`; a `used` or `freed` row without an external id has no tenant (set both in one statement); `need_minor` stands with `need_at`; `left_minor` with `left_currency` and `left_at`; ids have 1 to 100 visible ASCII characters without a space.
- TADMS20b: in this repository's fast-check (5.0.1) `fc.assert` returns a promise: every property test awaits it.
- TADMS05a: a test with many connections at once uses about 8 and closes them at once: the server allows 100 and test files run side by side.
- TADMS04 (review): lock several rows of `platform.ads_slots` in the order of their `id`, as `deleteTenant` now does; a function that also locks the tenant's row does that first.
