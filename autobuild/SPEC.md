# Spec of track T12I: audit chain, erasure and export of one person, retention

Part 12 of `docs/plan/BUILD_ORDER.md`, work group F12: a tamper-evident chain on the audit log;
GDPR erasure of one person and export of one person's data; retention periods that tenants may
lengthen themselves (`docs/REQUIREMENTS.md` section 14, B4).

**Corrected on 1 January 2027** against `main` (5a021f0f7) and T12H's branch (2cb2f80cb). The design
is now `docs/design/part-12-t12i.md` ("the design" below); `docs/design/part-12.md` holds where it is
silent. Steps `T12IS01` to `T12IS14`, with `T12IS03b` (built with S03 on a second machine, joined in `T12IS03j`), `T12IS05b` and `T12IS08b` (`autobuild/plan.json`). Migrations `platform/1240`,
`tenant/1240` to `tenant/1243`, and one platform file for the retention functions with
the number the chain session names (6006 on 1 January 2027); `1203` stays unused; no online step.
Branch `claude/final-build-t12i-f`.

## Where the track starts

Needed in `main`: T12D, T11A, T11F, T12G, TRST1 (all there) and **T12H** (not yet). The steps that
need nothing of T12H are T12IS01, T12IS02 and T12IS03. TWS8 (erasing website entries), TWS3 (visitors),
TPREP1 (the register of erasers) and TUP2 (own notes on records) are open branches: `autobuild/handoff/T12I/CONDITIONS.md`
says what to read again when one of them has landed, and what holds until then.

## Requirements

- **Q12.103 Data.** The migrations of the design, sections 2, 3, 9 and 10, additive; grants through
  `staff_reach.staff_role()`; every new table in `TENANT_TABLES` (restore kind `keep`),
  `PERSON_TABLES`, the export columns, the row factories; every new function in the lists of
  `docs/HOWTO.md` and in tenancy section 3; `pnpm db:migrate` twice; migration check.
- **Q12.104 The list of places.** `packages/db/src/person-tables.ts` classifies every tenant table and
  every place outside for a subject and for a member (design 6); a test fails for a table without an
  entry, a second one for a place or eraser that does not exist.
- **Q12.105 Hashing.** `packages/db/src/audit-chain.ts` (pure): `metaHash`, `detailHash` with salt,
  `chainHash`, from texts PostgreSQL makes (design 2), with fixed vectors; the same row gives the same
  hash from the table, from the old table and from an archive line.
- **Q12.106 Extending and anchoring.** `auditRowsAfter`, job `audit.chain.extend` (hourly, in id order,
  5,000 a run, continued; 48 hours looked at again; all rows once a week; nothing written when nothing
  is new), job `audit.chain.anchor` (daily), two runs at once never write one `seq` twice, and a write
  path that leaves no audit row (design 2).
- **Q12.107 Verification (KS7).** Operation kind `audit_verify`, staff procedure `audit.verify`, the
  weekly run, alert `audit_chain_broken` (design 10). The self-test plants a changed detail, a changed
  action, a deleted row, a rewritten chain without the anchor and a reordered pair; each is found; a row given the false marks of a redaction is found as far as design section 2 says;
  a redaction, an expired month, a late row, a closed workspace and a restore give no false alarm.
- **Q12.108 Redaction.** `tenant_fn.redact_walk` works only from `tenant.redactions`, in one walk for all pending rows, changes only
  the named fields of the named record of that tenant in the history and both audit tables, deletes the
  salts, can be repeated, and only the staff role of the database may run it (design 3). Tenancy 1.5,
  2.5 and 5.3 with record lines.
- **Q12.109 Erasing a record.** `privacy.erasePreview`, `privacy.eraseRecord`, `privacy.requests` and the
  job (design 5). Refusals `FORBIDDEN`, `fields_locked`, `legally_retained`, `restore_running`,
  `erasure_open`, `merged`. Afterwards no tenant table, no file and no search finds a planted value, but the kept
  places of the design, which the answer names.
- **Q12.110 Erasing a member.** `privacy.eraseMember` (design 7); every display reads "Erased person".
- **Q12.111 Exporting one person's data.** `privacy.exportPerson`, `privacy.download` (design 8).
- **Q12.112 Tenants lengthen retention.** `retention.get`, `retention.lengthen` (design 9); a waiting
  deletion and the expiry of registered files follow.
- **Q12.113 Isolation.** The cases of `part-12.md` 5.2 (T12I) and of the design, section 11.
- **Q12.114 Screens.** TUI03 builds them (owner, 9 December 2026; `part-59-screens-first-cut.md`).
- **Q12.115 Frozen clauses.** tenancy.md 1.5, 2.5, 3, 5.3 and 5 (the write path of the chain), records.md
  (emptying a record; the erased mark in the history), each with its record line and review.
- **Q12.116 No save waits on the chain.** K3 and the statements of an ordinary save are unchanged.
- **Q12.117 Nothing is shortened by a tenant.** `retention_lengthen` keeps the greater value for every
  input; called as `erp_client` for another tenant it can only lengthen.
- **Q12.118 Documents.** `docs/ARCHITECTURE.md` (5, 13), `docs/RUNBOOK.md` (verifying the chain; answering
  an erasure or access request; what is kept and why), `docs/HOWTO.md` ("Add a tenant table": its
  `PERSON_TABLES` line; an eraser; removing a record for good), `docs/THREAT_MODEL.md`,
  `docs/plan/DATA_MODEL.md` section 8, `docs/HUMAN_TODO.md` (the data-processing agreement).
- **Q12.119 One list of redactions.** `tenant.redactions` and `redactLater` in the form of A12-54-2, used
  by every module (design 3).
- **Q12.120 A restore brings nobody back.** `lockAgainstRestore` and the swap's other side; what was written after an
  erasure stays; hooks `privacy.erasures` and `privacy.redactions`, both required; the job after a restore; erased members
  excluded (design 3).
- **Q12.121 Emptying a record.** `eraseRecordValues` of the record store (design 4): also deleted
  records, required fields, typed tables, values of fields the type no longer has and the old copy of a moved
  workspace; never the old value in the history; posted documents refused.
- **Q12.122 Places.** Each place of design 6 has a function that empties it, for a subject and for a member.
- **Q12.123 Copies and twins.** Merged leads, named twins, conversations, messages, bookings (found without a relation), deleted ones too, equal values
  in other records (design 5), without CRM code.
- **Q12.124 The register of erasers.** `registerPersonEraser`, `registerMemberEraser`, in the form of TSAL0's Q52.012 to Q52.016 and TPREP1's code.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; the new tables, procedures, jobs and operations covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K3 list page | not worse | `pnpm kpi:k3` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| KS7 tamper detection | 5 of 5 planted kinds found; 0 false alarms after redaction, expiry and restore | `pnpm test packages/server-admin/test/audit-chain` |
| KPE Erasure completeness | 0 planted values left outside the kept places, before and after a restore | `pnpm test packages/server-admin/test/privacy` |

## What changes for people using the app

Nothing until a plan holds the keys. Then admins can erase a person's data and export it, and
lengthen retention. Behind the scenes every tenant's audit log gets a chain; nobody waits for it.

## Out of scope

Deleting a person's global account on the platform address; erasing data in backups (they age
out in about four months, decision 025) and in audit months already archived to files (kept for
the retention period); per-record encryption keys; tenant-side chain verification; shortening
retention by the tenant; removing a record for good; telling receivers outside (the answer names the
kinds); screens (TUI03).

## Decisions taken by default

- Redaction in place by one narrow function that reads its work from a list, not per-record keys.
- The chain is its own table, built after the fact, anchored daily on the platform.
- Emptying uses the admin's right on the person's own record; copies of it are emptied without asking
  for the right on each, and the answer gives their number only.
- A member's id stays in records and logs, displayed as "Erased person".
- Tenants only lengthen; staff shorten on request.
- No field of the templates gets the tag `personal`: it would leave every offline device.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T12IS12 | Client `settings/privacy` (requests, export of a person, erasing a member) and the two record menu entries (erase record, export person); `settings/retention` (values, lengthen with fresh sign-in, note that shortening is asked of staff); admin "Verify audit chain" button on the tenant page; `e2e/privacy.spec.ts` | `privacy.requests`, `privacy.exportPerson`, `privacy.download`, `privacy.eraseRecord`, `privacy.eraseMember`, `retention.get`, `retention.lengthen`; admin `audit.verify` |
| old T12IS13 | Accessibility scan and whole browser suite with the screens above | as above |

## Steps

`autobuild/plan.json` and `autobuild/steps/T12IS01.md` to `T12IS14.md`.

## Note from the inbox design (10 December 2026, chain session)

Customer identities in `tenant.inbox_identities` (TINB) are personal data: erasure must cover them (and the lead's messages per the erasure rules).

## Notes from TRST1 "Restore one tenant" (10 December 2026, chain session; docs/design/part-38.md)

An erased person must never come back on a restore. T12I's tables are kept live by TRST1; T12I registers the replay hook `privacy.erasures` (re-applies every erasure inside the restore swap) and an excluded-users provider. If `tenant.erasures` exists and no hook is registered, TRST1 refuses (`REPLAY_REQUIRED`). Classify T12I's tables in TRST1's manifest.

## Note from the design of part 52 (25 December 2026, A12-52-1)

The erasers of `docs/design/part-52.md` 4.5 are registered under the keys `sales`, `agreements`, `signatures`, `customer_checks`, `calls`, `contacts`, `campaigns`, `merges`. TSAL0 makes `privacy/erasers.ts` and `tenant.redactions` when nobody has made them (A00-52-3).
