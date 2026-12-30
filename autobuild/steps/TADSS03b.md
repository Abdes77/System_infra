# TADSS03b · Tables: plans and the journal

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1111, Q41.1114. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1111 Q41.1114`

## Outcome

Plans with their versions and the journal of every change exist as tables. The database itself refuses a second row for one change
key and a state that contradicts its own columns.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md, section 7: the rows 4112 and "Indexes beyond keys"
- packages/db/migrations/tenant/4110_ads_accounts.sql (TADSS03a: the style) and its test
- an insert-only tenant table: packages/db/migrations/tenant/0110_launch_staff_access.sql and its line in
  packages/db/test/client-role.extras.json

## Owns

- packages/db/migrations/tenant/4112_ads_changes.sql
- packages/db/test/ads-changes-tables.test.ts
- added lines in the shared lists, as TADSS03a

## Do not change

- 4110, 4111 unless a mistake shows (contract section 5 says how).
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Columns: Q41.1114 and design section 7. A version never changes: UPDATE on `ads_plan_versions` is revoked from both app roles
  (`client-role.extras.json`).
- Added by the plan: `ads_changes.unapplied int not null default 0`, how often a read-back found the change not done: the limit of 5
  (Q41.1154) counts this in code and never for a safety change. `ads_plans.running_version int`, null until a launch, set by launch
  only: `current_version` moves with every save. `ads_changes.cancel_reason text`, only in state `cancelled`.
  `ads_changes.wait_reason text`, set exactly in state `waiting`. Both have a format check only (`^[a-z][a-z0-9_]{0,39}$`): later
  tracks add reasons, and the typed list is code (TADSS15a): `parent`, `exposure`, `edit_rate`, `limit`, `funds`, `stale`,
  `account`, `month_turn`. The last is for a raise refused with `total_cap` while the tenant's accounts stand in two months (NOTES
  section 8, TADK).
- Checks: the nine states; `change_key` 64 hex characters; `attempt` >= 0 without an upper bound (a pause is tried without an end,
  and each `again` passes the claim), `unapplied` >= 0; `sent_at` set in `sending`, `unknown`, `applied`; `external_id` only when
  `applied`; `partial` only in `ready`, `waiting`, `sending`, `unknown`; `approved_by` with `approved_at`; `error_message` at most
  1,000 characters; `steps` an array; jsonb at most 64 KiB, `plan` and `facts` at most 256 KiB; `source` `ai` or `staff`; `status`
  `draft`, `running`, `ended`.
- Indexes: `(tenant_id, state, next_at)`, `(tenant_id, account_id, created_at desc)`, and `(tenant_id, account_id) where state in
  ('sending','unknown')`. `ads_changes` of one plan running per account is a rule of code (TADSS18b).
- **Columns for later steps, from the start** (Part A of the bindings; a DECISIONS line): `ads_changes.first_sent_at timestamptz`
  (first claim, then never moved), `need text`, `need_who text` (`tenant`, `staff`), `need_since timestamptz`, `holds_account
  boolean not null default false`: what an answer of the platform asks of a person (TADSS16b). `need`, `need_who`, `need_since` are
  set together, only in `waiting` or `failed`; `holds_account` only in `waiting` with a need. `need` has the format of
  `wait_reason`. Index `(tenant_id, account_id) where holds_account`. New reasons (`plan_moved_on`, `overtaken`, `claim_gone`) need
  nothing: every reason is checked by its form only.
- **Who may delete** (as TADSS03a began it; a DECISIONS line, differs from "insert only" of Q41.1114): on `ads_plans`,
  `ads_plan_versions` and `ads_changes` **`erp_client` keeps DELETE**, because its daily cleaning (`core/keep.ts`, TADSS22a,
  Q41.1119) removes changes after 25 months and plans with their versions 25 months after their end; **revoked from `erp_admin`**,
  which never deletes one. A deleted tenant's rows go with `tenant_fn.purge_tenant`, which needs no grant.
- **`ads_changes.open_step jsonb`**, null or exactly `{ key, at }`, two texts, at most 300 characters in all, only in `sending` and
  `unknown` (TADF2): the changing step that was last about to be sent. Written by TADSS10c, read by TADSS17.

## Done when

- both `db:migrate` commands run twice without a change
- `ads-changes-tables.test.ts`: one row per constraint; fifty inserts of one `change_key` at once leave one row; versions cannot be
  updated by either role; the rights of both roles on each table are exactly those named, DELETE tried by each; `open_step` in each
  state, too long, with another member; `protect`
- `pnpm test packages/db` and `pnpm kpi:k1 --gate` pass
- `node autobuild/steps/tads-checks.mjs tests packages/db/test/ads-changes-tables.test.ts packages/db/test/tenant-tables.test.ts`
  passes, and so do the other commands of the plan for this step: `pnpm db:migrate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS03b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS03b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- The transitions (TADSS15a), the shape of `action` and `basis` (the kernel's: TADSS15b).

## Review

By an agent that did not see the work, on Opus at high effort. Look for a state the checks allow and the journal must never hold,
and for a way to write one change twice. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS03b | second look at the tables `ads_plans`, `ads_plan_versions`, `ads_changes` (tenant isolation, a change sent twice) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS03b'` |
```
