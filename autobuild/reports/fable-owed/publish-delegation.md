# Independent review (second look on Fable): publish-delegation

The number in square brackets is the row's line in `autobuild/FABLE_OWED.md` of main 2efc83bb8. Findings that are
still open carry no steps here (order 685); chain E's chain session has them.


Main at 2efc83bb8, read as it stands, with permissions.md §2.14, configuration.md §7.3, §7.12 to §7.16 and §8.3,
and design part 12, 2.9 and 2.13. The reviewer did not see the work being made. The subject has no rows: the
verdict is per question. Only the publishing half was judged; handing roles to people was reviewed elsewhere.

Verdict: the check that a publisher makes no role wider than their own holds for what the contract names, on
publish and on rollback alike. Seven new findings are open: one medium, six low. Nothing of severity high.

## Verdict per question

- [1] A role made wider than the publisher holds (their own, another's, a portal role): sound for grants, record
  rules, named actions, export, conditions, links, fields, tags, hidden and read-only marks, and a field or type
  that comes back. Findings PD-F1, PD-F2, PD-F3, PD-F4.
- [2] Other parts of a configuration that open data or act with more rights than their author: sound where they
  are judged (formulas, defaults, rules, fields that fill or answer for hidden values); workflows read in part and
  not attacked. Finding PD-F6. Formulas over records
  read under a condition: known and accepted, no finding.
- [3] The same check on every way to a published version: sound for publish, rollback, a support session, both
  storages, any order of draft operations, and two writes at the same moment. Staff ways (the staff API, template
  upgrade and its rollback, rollouts, restore) are not judged, as the contract and the threat model say.
  Findings PD-F3 and PD-F5.
- [4] `last_admin`: holds on publish and on rollback by a member and by a support session (run). Not asked on
  staff ways, by contract. Finding PD-T1 (a missing test).

## Findings open

| Id | Area | Severity | Proof |
| --- | --- | --- | --- |
| PD-F1 | publishing a configuration | medium | reproduced |
| PD-F2 | publishing a configuration | low | reproduced |
| PD-F3 | publishing a configuration | low | reproduced |
| PD-F4 | publishing a configuration | low | reproduced |
| PD-F5 | publishing a configuration | low | read |
| PD-F6 | publishing a configuration | low | read |
| PD-T1 | a missing test | low | reproduced (planted fault) |

All seven are new: none is in `autobuild/FINDINGS.md` or accepted in `docs/THREAT_MODEL.md`.

## What was read

- `packages/config/src/delegation-check.ts`, `role-compare.ts`, `format/stack.ts`, `server/tenant-store.ts`,
  `server/object-store.ts`
- `packages/permissions/src/delegation.ts`, `server/index.ts`
- `packages/server/src/delegation.ts`, `config-edit-rules.ts`, `reused-fields.ts`, `procedures/builder.ts`,
  `procedures/publishing.ts`, `procedures/formula-publish.ts`, `workflows/publish-check.ts` (in part),
  `auth/members.ts`
- `packages/records/src/formula/classify.ts`, `store/condition.ts`, `store/links.ts`, `store/labels.ts`
- `packages/server-admin/src/procedures/tenant-config.ts`, `config/upgrade.ts`, `config/change-sets.ts` (head),
  `restore/swap.ts` (in part)
- `docs/contracts/permissions.md`, `docs/contracts/configuration.md`, `docs/design/part-12.md`, the CRM
  template's roles, and the tests of the subject
- afterwards: `autobuild/FINDINGS.md`, `docs/THREAT_MODEL.md`, `docs/DECISIONS.md`

## What was run

- `packages/server/test/procedures/publish-delegation.test.ts` on the clean tree: 12 passed.
- Two throw-away test files (9 cases), removed afterwards; the worktree is clean.
- Under planted faults: `packages/config/test/publish-delegation.test.ts`, `portal-audience.test.ts` (59 tests);
  `packages/server/test/procedures/publish-delegation.test.ts`, `access-t12d-flow.test.ts` (19 tests);
  `builder-portal-roles.test.ts`, `builder-rollback-features.test.ts`, `permissions/harden-t12d.test.ts`.

## Planted faults

11 planted, 10 turned red, 1 stayed green (PD-T1). Four in the pure check of `@erp/config`, seven in the check
that publish and rollback give the store.

## Not looked at

The steps of workflows one by one and the upgrade check of workflows; the feature gates of a rollback; the
checks of fields that come back were read and not attacked; the merge of a template upgrade; the portal's own
pages and public links; print and e-mail templates, reports, offline settings, imports and stored totals beyond
establishing that they are answered under the asker's own rights or are no configuration objects; storage 2 was
read and not run; the browser's builder.
