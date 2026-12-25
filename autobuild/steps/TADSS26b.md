# TADSS26b · Staff: plans and changes

- Mark: needs TADK and TADH. Exactly: as TADSS26a. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the
  specs") first; the merged code wins over this brief.
- Requirements: Q41.1187. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1187`

## Outcome

Staff can list, save, preview, launch and end a tenant's plans, and list, decide and undo its changes, each with its own permission.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/SPEC.md: the table of Q41.1187
- packages/api-contract-admin/src/advertising/{schemas,tenant}.ts; packages/server-admin/src/procedures/advertising/tenant.ts and
  its test (TADSS26a: the pattern)
- packages/server/src/advertising/plans/*.ts, changes/{decide,undo}.ts

## Owns

- packages/api-contract-admin/src/contract.ts (mounting `advertising/{plans,changes}.ts` of TADSS25a);
  packages/server-admin/src/procedures/advertising/{plans,changes}.ts, procedures/index.ts, audit.ts (added lines)
- packages/server-admin/test/advertising/{plans,changes}.test.ts; rows in the matrix, coverage and gate tests;
  packages/server/src/index.ts (exports)

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `plans.list`, `.get`, `.preview` (read), `.save`, `.launch`, `.end` (manage); `changes.list` (read, one tenant, with a cursor),
  `.decide`, `.undo` (manage).
- Every plan, version and change id is looked up under the **named** tenant. Nothing waits for a platform.
- `changes.list` shows `month_turn` as its own state "waits for the month to turn", with `next_at`; `error_message` is shown here
  and nowhere else. Lead values never appear.
- Plans in an audit row are summarised (id, version, hash), not stored. Reads go into `READ_ONLY_PROCEDURES`.

**From the finished steps (23 December 2026, chain C):**

- The forms are settled by TADSS25a: this step changes none; `changes.list` fills `guard`, `basis`, `from`, `to`, `undoable`, `needsApproval`, `plans.preview` the difference as `from` and `to`.

**Replan of 25 December 2026** (it wins over the lines above):

- **`changes.get { tenantId, changeId }`**: one change in the form of the list, permission `advertising.read`, the same one engine
  function and the same filter as `changes.list`, so that neither shows more than the other. A change of another tenant, and an id
  nobody has: `NOT_FOUND`, the same answer. It is a read: `READ_ONLY_PROCEDURES`, the matrix, the coverage and the gate tests get its
  row.
- Who saved, launched, decided or undid is `{ id, name }` by `staffDisplayNames` (TADSS26a).
- **`changes.list` pages by time**: the keeper's repairs 5 are in `main` (f4948a84c) and come here with the next merge: `utcText` and `afterSql` are imported from packages/records/src/store (`get.ts`, `cursor.ts`), never copied; an old or broken cursor is refused with `invalid_cursor`. As long as this checkout lacks them the cursor is the id, and the report says so.
- **From 25a:** `launchedBy` comes from the audit rows, else null; `savedBy` is `ads_plan_versions.by`.

## Done when

- `changes.get` of every state equals its row in `changes.list`; without the permission; tenant B's change under A's id
- the matrix rows first; each procedure without its permission
- a plan, version and change of tenant B under tenant A's id: not found
- both audit rows of each change, without the plan's text
- `node autobuild/steps/tads-checks.mjs tests packages/server-admin/test/advertising/plans.test.ts
  packages/server-admin/test/advertising/changes.test.ts packages/server-admin/test/staff-roles/matrix.test.ts` passes, and so do
  the other commands of the plan for this step: `pnpm test packages/server-admin packages/api-contract-admin`, `pnpm kpi:k2 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS26b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS26b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Changes of all tenants (TADO); screens.

## Review

By an agent that did not see the work, on Fable at high effort. Permissions: use each procedure one right short, and across tenants.
A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the staff procedures for plans and changes (permissions, money). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS26b | second look at the staff procedures for plans and changes (permissions, money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS26b'` |
```
