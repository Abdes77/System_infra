# TADSS05c · Staff permission `advertising.manage`

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Beside: TADSS02a, TADSS06, TADSS07a, TADSS19a, TADSS25a; never another database step.
- Requirements: Q41.1118, Q41.1188. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1118 Q41.1188`

## Outcome

Staff can hold the right to manage a tenant's advertising. The role `owner` has it, `support` does not, and nothing names it yet.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/HOWTO.md, "Add a staff permission"
- packages/db/migrations/platform/1205_fleet_staff_permissions.sql
- packages/api-contract-admin/src/roles.ts; packages/api-contract-admin/test/contract.test.ts lines 145 to 180
- packages/db/test/platform/staff-roles.test.ts lines 1 to 60 and 140 to 260; tools/seed/platform.test.ts lines 1 to 110

## Owns

- packages/db/migrations/platform/4116_ads_staff_permission.sql
- packages/api-contract-admin/src/roles.ts, test/contract.test.ts (added case)
- packages/db/test/platform/staff-roles.test.ts (added file and case); packages/i18n/locales/en.json and ar-XB.json (`permissions`)

## Do not change

- `STAFF_ROLES.support`; the names of other tracks.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `advertising.manage` goes at the end of `STAFF_PERMISSIONS`. When TADH merges, its `advertising.read` and `advertising.money` must
  be the last two (its test says so): the session that merges puts ours before them. Write that in one line in docs/DECISIONS.md.
- `4116` writes it into the row `owner` only, once and repeatable, as 1205. So the name is in `OWNER_ROW` of the test, not in
  `OWNER_BY_DEFINITION`, and the case that replays the files after 1200 gets this file too.
- Label "Manage advertising", description "Plan, start, stop and undo a workspace's advertising. Does not change limits or money."
  `ar-XB.json` by the repository's way for it (see how the neighbouring entries differ).
- It does not give `advertising.money`; the comment above `STAFF_ROLES` says so in one sentence.

## Done when

- `owner` holds it in row and code, `support` in neither; the migration run twice changes nothing; an edit of staff stays
- `pnpm test packages/api-contract-admin packages/db/test/platform tools/seed/platform.test.ts
  packages/server-admin/test/staff-roles` passes
- `pnpm kpi:k2 --gate` passes
- `node autobuild/steps/tads-checks.mjs tests packages/api-contract-admin packages/db/test/platform/staff-roles.test.ts
  tools/seed/platform.test.ts packages/server-admin/test/staff-roles` passes, and so do the other commands of the plan for this
  step: `pnpm db:migrate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS05c` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Procedures that use it (TADSS26).

## Review

By an agent that did not see the work, on Opus at high effort. Permissions: who gets the name in a fresh database, in one of `main`
before the track, and after an edit by staff. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS05c | second look at the grant of `advertising.manage` (permissions) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS05c'` |
```
