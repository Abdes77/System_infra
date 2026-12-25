# Spec of track T12I: audit chain, erasure and export of one person, retention

Part 12 of `docs/plan/BUILD_ORDER.md`, work group F12: a tamper-evident chain on the audit log;
GDPR erasure of one person and export of one person's data; retention periods that tenants may
lengthen themselves (`docs/REQUIREMENTS.md` section 14, B4). The design is
`docs/design/part-12.md`, sections 2.31 to 2.35, 3.1 (`1203`), 3.2 (`1240`, `1241`), 4.1 to 4.5,
5, 6 (rows T12I). Step ids `T12IS01` to `T12IS15`. Migrations `platform/1203`, `tenant/1240`,
`tenant/1241`; no online step. Branch `claude/final-build-t12i`.

## Where the track starts

Merged before it: T12D (the `personal` tag, `SchemaView` tags; with it T03's `record_versions`,
`record_links`, `store.history`, `ObjectStore`, `signDownload`) and T12H (the `erp_ops` role used
by the ticks; with it part 11: T11A's `tenant.audit_log_v2`, `AUDIT_LOG_SOURCE` and `logs.ts`;
T11F's `platform.tenant_operations`, `runLifecycleTick`, `opsStore()`,
`platform.retained_archives`, `platform.tenant_retention`; and T12G's client read of the audit
log). The planner compares design section 10 with the code first.

## Requirements

- **Q12.103 Data.** `platform/1203_audit_anchors.sql` (the anchors table, the replaced kind
  check of `platform.tenant_operations`, four functions), `tenant/1240_audit_chain.sql`,
  `tenant/1241_privacy.sql` exactly as design 3.1 and 3.2; the chain and redaction tables
  append-only for every app role; row factories; the four functions in `client-role.allow.json`
  and tenancy §3 with record lines; `pnpm db:migrate` twice; migration check.
- **Q12.104 The person manifest.** `packages/db/src/tenant-tables.ts` (`TENANT_TABLES`, design
  2.31) with every tenant table on the branch and `person` where a table holds a member's own
  rows; `packages/db/test/tenant-tables.test.ts` fails for a table of schema `tenant` without an
  entry, in every tenant database.
- **Q12.105 Canonical hashing.** `packages/db/src/audit-chain.ts` (pure): `canon(value)`,
  `metaHash(row)`, `detailHash(detail)`, `chainHash(prev, seq, kind, meta, detail)` exactly as
  design 2.32, with fixed vectors in a test.
- **Q12.106 Extending and anchoring.** Helper `auditRowsAfter(tx, { afterAt, afterId, limit })` in
  `packages/db/src/logs.ts` over `AUDIT_LOG_SOURCE`; schedule `audit.chain.extend` (300 s per
  tenant): rows older than 60 s in `(at, id)` order, 5,000 per run, continued with `again`; late
  rows found and chained; redaction rows without an entry chained with the new `detail_hash`; two
  runs at once never write the same `seq` (the key refuses, the loser retries). Schedule
  `audit.chain.anchor` (daily) calls `audit_anchor_put`.
- **Q12.107 Verification (KS7).** Lifecycle operation kind `audit_verify`
  (`packages/server-admin/src/lifecycle/audit-verify.ts`, as `erp_ops`), staff procedure
  `audit.verify` (permission `audit.verify`; `owner` holds it by definition), and a weekly run of
  the same check that raises a part 11 alert `audit_chain_broken` on failure. Result `{ ok,
  checked, firstBad?: { seq, reason } }`, reasons `meta`, `detail`, `missing`, `link`, `anchor`.
  Archived months are verified from their T11F archive files through `opsStore()` after their
  `sha256` is checked. A self-test (`packages/server/test/audit-chain/selftest.test.ts`) plants
  five kinds of tampering (a changed detail, a changed action, a deleted row, a rewritten chain
  without the anchor, a reordered pair) and the verifier finds each; a redaction is not reported.
- **Q12.108 Redaction.** `tenant_fn.redact_values` (design 3.2) executable by `erp_ops` only;
  tests prove it changes only the named fields of the named record of the named tenant, in
  history and in both audit tables, returns the count, is repeatable, writes `audit_redactions`,
  and that `erp_client` and `erp_admin` get `42501`. Tenancy §1.5, §2.5, §5.3 with record lines
  (the one exception to append-only).
- **Q12.109 Erasing a record's personal data.** `privacy.eraseRecord` (design 2.33, steps 1 to 4):
  grant `manageMembers`, fresh sign-in, feature `privacy.requests` (added, starting off), the
  right to update the record (else `FORBIDDEN`); fields default to those tagged `personal`;
  clearing through the admin's own store `update`; attachment files deleted from the object
  store; `tenant.erasures` row and event; handler `on.privacy.erasure.requested` calls
  `tenant_operation_request(…, 'redact', …)`; the lifecycle tick's `redact` handler
  (`lifecycle/redact.ts`, as `erp_ops`) takes the tenant's `requested` erasure rows, redacts until
  0, sets each `done` with counts. A type with `retainOnErasure` is refused (`legally_retained`).
  After it, nothing in the record, its history, the audit tables still in the database, the search
  index or the record index holds the erased values (a test searches every manifest table for the
  planted values); the result names the audit months already archived to files, which keep them
  until they expire (design 2.33).
- **Q12.110 Erasing a member.** `privacy.eraseMember`: removes the membership, roles, units,
  groups and directory rows (where T12E's tables exist), deletes the rows of every manifest table
  with `person`, writes `tenant.erased_users`; every display of that user id in the tenant (member
  lists, `user` fields, history, audit page, people lookup) reads "Erased person". Refused for the
  last holder of `manageMembers` and for oneself.
- **Q12.111 Exporting one person's data.** `privacy.exportPerson` (design 2.34) as a `bulk` job as
  the requesting admin, without `systemPolicy`; one JSON file of kind `person_export`;
  `privacy.download` gives a signed link to the requester only for 7 days; schedule
  `privacy.exports.expire` deletes expired files. A test checks that the requester's hidden fields
  stay out and that records of another tenant never appear.
- **Q12.112 Tenants lengthen retention.** `retention.get` and `retention.lengthen` (design 2.35,
  4.3): grant `manageMembers`, fresh sign-in to lengthen, feature `privacy.retention` (added,
  starting off); through `retention_get` and `retention_lengthen`, which never lower a value; the answer of `retention.get` says that shortening is asked of staff. T11F's deletion and archive read the same table
  unchanged.
- **Q12.113 Isolation.** The cases of design 5.2 for T12I; every new table, procedure, handler,
  job and schedule covered.
- **Q12.114 Screens.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: `views/settings/privacy.tsx`, the two record menu entries,
  `views/settings/retention.tsx`; the staff "Verify audit chain" button on the tenant page of
  the admin app; text from the catalogs; `start`/`end`; accessibility scan;
  `e2e/privacy.spec.ts`.
- **Q12.115 Frozen clauses.** Each clause of design section 6 marked T12I, changed in the step
  named below, with its record line and review.
- **Q12.116 No save waits on the chain.** K3 and the statement count of an ordinary save are
  unchanged.
- **Q12.117 Nothing is shortened by a tenant.** A test proves `retention_lengthen` keeps the
  greater value for every input, and that SQL calling it as `erp_client` for another tenant can
  only lengthen.
- **Q12.118 Documents.** Added lines: `docs/ARCHITECTURE.md` (sections 5 and 13),
  `docs/RUNBOOK.md` (verifying the chain; answering an erasure or access request; what is kept
  and why), `docs/HOWTO.md` ("Add a tenant table": its `TENANT_TABLES` entry),
  `docs/THREAT_MODEL.md`, `docs/plan/DATA_MODEL.md` section 8, and `docs/HUMAN_TODO.md` (the
  data-processing agreement names the erasure and export features and the archived months).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; five more tenant tables, the procedures, handler, jobs and schedules covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K3 list page | not worse | `pnpm kpi:k3` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 shell size | not worse | `pnpm kpi:k6` |
| KS7 tamper detection | 5 of 5 planted kinds found; 0 false alarms after redaction | `pnpm test packages/server/test/audit-chain` |
| Erasure completeness | 0 planted values left in any manifest table | `pnpm test packages/server/test/privacy` |
| KA, KB | 100 % pass; 0 serious findings | `pnpm test:e2e`, `pnpm test:a11y` |

## What changes for people using the app

Nothing until a plan holds the keys. Then admins can erase a person's data and export it, and
lengthen retention. Behind the scenes every tenant's audit log gets a chain; nobody waits for it.

## Frozen clauses changed

Design section 6, rows T12I: tenancy.md §1.5, §2.5, §3, §5.3; `client-role.allow.json`.

## Out of scope

Deleting a person's global account on the platform address; erasing data in backups (they age
out in about four months, decision 025) and in audit months already archived to files (kept for
the retention period); per-record encryption keys; tenant-side chain verification; shortening
retention by the tenant.

## Decisions taken by default

- Redaction in place by one narrow function run by the ops role, not per-record keys (design 2.33).
- The chain is its own table, built after the fact, anchored daily on the platform (2.32).
- Clearing uses the admin's own rights; no new importer of `systemPolicy` (2.33).
- A member's id stays in records and logs, displayed as "Erased person".
- Tenants only lengthen; staff shorten on request (2.35).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T12IS12 | Client `settings/privacy` (requests, export of a person, erasing a member) and the two record menu entries (erase record, export person); `settings/retention` (values, lengthen with fresh sign-in, note that shortening is asked of staff); admin "Verify audit chain" button on the tenant page; `e2e/privacy.spec.ts` | `privacy.requests`, `privacy.exportPerson`, `privacy.download`, `privacy.eraseRecord`, `privacy.eraseMember`, `retention.get`, `retention.lengthen`; admin `audit.verify` |
| old T12IS13 | Accessibility scan and whole browser suite with the screens above | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T12IS14 → T12IS12, T12IS15 → T12IS13, T12IS16 → T12IS14, T12IS17 → T12IS15; removed: T12IS12, T12IS13.

## Step outline

"Fable": independent review of a change to isolation or permissions (`fable`, `high`). No step
is built by Fable.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T12IS01 | Tables, kinds and functions | build | The three migrations (without `redact_values`), Drizzle, row factories, `platformApi()` wrappers; tenancy §3 and `client-role.allow.json` with record lines. Proven by `pnpm db:migrate` (twice), `pnpm test packages/db`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | sonnet, high | Fable | Q12.103 |
| T12IS02 | The person manifest | build | `tenant-tables.ts` and its test. Proven by `pnpm test packages/db/test/tenant-tables.test.ts` | sonnet, medium | opus | Q12.104 |
| T12IS03 | Canonical hashing | build | `audit-chain.ts` and its vectors. Proven by `pnpm test packages/db/test/audit-chain.test.ts` | opus, high | opus | Q12.105 |
| T12IS04 | Extending and anchoring | build | `auditRowsAfter`, the two schedules, late rows, concurrency; `packages/server/test/audit-chain/extend.test.ts`. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | Fable | Q12.106, Q12.116 |
| T12IS05 | Verification | build | `lifecycle/audit-verify.ts`, the staff procedure, the weekly run and alert, the self-test. Proven by `pnpm test packages/server/test/audit-chain packages/server-admin/test/lifecycle` | opus, high | Fable | Q12.107 |
| T12IS06 | `redact_values` | build | The function in `1241`; tenancy §1.5, §2.5, §5.3 with record lines; `packages/db/test/redact-values.test.ts`. Proven by the test, `pnpm test:contract` | opus, high | Fable | Q12.108, Q12.115 |
| T12IS07 | Erasing a record | build | `privacy.eraseRecord`, the handler, `lifecycle/redact.ts`, file deletion, the completeness test; redaction entries in the chain. Proven by `pnpm test packages/server/test/privacy packages/server/test/audit-chain` | opus, high | Fable | Q12.109 |
| T12IS08 | Erasing a member | build | `privacy.eraseMember`, "Erased person" in every display; tests. Proven by `pnpm test packages/server/test/privacy` | opus, high | Fable | Q12.110 |
| T12IS09 | Exporting a person | build | `privacy.exportPerson`, the job, `privacy.download`, the expiry schedule; tests. Proven by `pnpm test packages/server/test/privacy/export.test.ts` | opus, medium | Fable | Q12.111 |
| T12IS10 | Retention | build | `retention.get`, `retention.lengthen`, the feature key; tests. Proven by `pnpm test packages/server/test/privacy/retention.test.ts` | sonnet, high | Fable | Q12.112, Q12.117 |
| T12IS11 | Isolation cases | test | The cases of design 5.2 for T12I. Proven by `pnpm kpi:k1 --gate` | sonnet, high | opus | Q12.113 |
| T12IS12 | Harden | harden | The cases of design 5.2 and 5.4 for T12I; repairs of what the reviews left open; `docs/THREAT_MODEL.md` lines. Proven by `pnpm kpi:k1 --gate`, KS7, `node tools/checks/frozen.mjs --reviewed` | opus, high | Fable | Q12.106 to Q12.113 |
| T12IS13 | Integration | integrate | An erasure followed by a verification that passes; a member erasure; an export; K3 not worse; repairs. Proven by `pnpm verify`, `pnpm kpi:k3` | opus, medium | opus | all |
| T12IS14 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K3, K6 read; KS7 and completeness suites registered; `--floor --raise` | sonnet, medium | none | all |
| T12IS15 | Documents | docs | The added lines of Q12.118 | sonnet, medium | sonnet | Q12.118 |

Order: S01, S02, S03; S04 after S03 and S01; S05 after S04; S06 after S01; S07 after S02, S04,
S06; S08 after S02; S09 after S01; S10 after S01; S11 after S07 to S10; then S12 to S15.

## Note from the inbox design (10 December 2026, chain session)

Customer identities in `tenant.inbox_identities` (TINB) are personal data: erasure must cover them (and the lead's messages per the erasure rules).

## Notes from TRST1 "Restore one tenant" (10 December 2026, chain session; docs/design/part-38.md)

An erased person must never come back on a restore. T12I's tables are kept live by TRST1; T12I registers the replay hook `privacy.erasures` (re-applies every erasure inside the restore swap) and an excluded-users provider. If `tenant.erasures` exists and no hook is registered, TRST1 refuses (`REPLAY_REQUIRED`). Classify T12I's tables in TRST1's manifest.

## Note from the design of part 52 (25 December 2026, A12-52-1)

The erasers of `docs/design/part-52.md` 4.5 are registered under the keys `sales`, `agreements`, `signatures`, `customer_checks`, `calls`, `contacts`, `campaigns`, `merges`. TSAL0 makes `privacy/erasers.ts` and `tenant.redactions` when nobody has made them (A00-52-3).
