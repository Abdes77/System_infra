STATUS: DONE

# TUI04merge3 review: the merge 4e033bbe17 (ours 476d525ef6, main 67c333883b) and the owed reading of TUI04S01f

No fault found in the product code of the joins, and none in TUI04S01f. No product file changed. Four tests added where a
join had none (three test files). Two low findings are left open for their owners, by place. 27 faults planted, each alone:
all red, four of them only by the tests added here.

Files I changed: `packages/server-admin/test/upgrades/upgrades.test.ts`,
`packages/builder/test/workflow-editor/refused.test.tsx`, `apps/admin/test/upgrade-notices.test.tsx`, this report.

Frozen contract file the merge joined: `/home/user/System_infra/docs/contracts/configuration.md` (its manifest is
`tools/contract-frozen.json`). I read it and changed neither. Its merge line is in `docs/DECISIONS.md` (sha256 `0cada1c8…`,
"merge of" this track's `5018f15a…` and main's `7dcf87ce…`), which by docs/HOWTO.md step 3 needs no clause and no review; this
report is the independent reading of the joined text all the same. `node tools/checks/frozen.mjs` and `--reviewed`: both exit 0
("54 frozen files match the manifest and are reviewed"). The other frozen files the merge brought
(`docs/contracts/permissions.md`, `records.md`, `tenancy.md`, `packages/db/test/contract/platform-api.test.ts`) are main's,
byte for byte.

## 1. The joins

### What I read

- `git show --cc 4e033bbe17` of `packages/server-admin/src/config/upgrade.ts`, `src/procedures/upgrades.ts`,
  `apps/admin/src/routes/upgrades/review.tsx`, `packages/builder/src/store.ts`, `docs/contracts/configuration.md`; the
  merged files whole; both sides' diffs from the merge base 0f415bde37 of every file both sides changed (35 files; outside
  `autobuild/` and the shared documents 27).
- Merged without a conflict, read as it stands: `packages/server/src/workflows/publish-check.ts` (main: a branch's `action` in
  `canonicalViaOf`, `workflowsActiveOf` by `workflowLimitsOf`; ours: the person of a record trigger, the read sides),
  `packages/server-admin/src/config/upgrade-check.ts` (ours only), `packages/server-admin/src/fleet/rollouts/plan.ts`,
  `packages/server/src/procedures/workflows.ts`, `packages/builder/src/Builder.tsx`, `source.ts`, `sections.ts`,
  `packages/api-contract-admin/src/contract.ts`.
- Main's side that our rights code meets: `packages/server/src/procedures/publishing.ts` (`publishCheck`),
  `packages/server/src/reused-fields.ts`, `packages/server/src/workflows/draft-policy.ts`,
  `packages/config/src/server/tenant-store.ts` (`lastFieldTypesIn`, `lastFields`, `lastHeld`, `takeConfigTurn`),
  `object-store.ts`, `turn.ts`, `packages/config/src/hidden-reads.ts`, `packages/config/test/upgrade-kept-tags.test.ts`,
  `packages/permissions/src/policy.ts` (branch action). `packages/config/src` differs from main only by our
  `workflow-check.ts` and two exports.

### Verdict per join

- **`upgrade.ts`, `upgrades.ts`: right.** One input (`before`, `after`) feeds `workflowUpgradeIssues`, `reusedFieldIssues`
  and the notices, and `after.doc` is `plan.doc`, the document `commitVersion` writes: no rule judges another stack.
  `upgradeOne` refuses in the order plan, workflows, fields; a rollout blocks on all three; `upgrades.plan` shows the plan's
  and the fields' issues. Notices are empty when either check refuses, and the keys and webhooks are then not read. The
  rollback runs `workflowUpgradeIssues` and the notices under the store's lock and no reused-field check, as main's §10.7
  says and gives the reason for. Nothing runs twice.
- **`review.tsx`: right.** `setBack` and `notices` in the one `done` outcome; the planned notices are not shown once an
  outcome exists or the plan has issues.
- **`store.ts`: right.** With `onRefused` neither `error` nor `refused` moves; without it both are set; a success empties
  both. A refused publish sets `error` with main's issue texts and `refused` with the issues.
- **`configuration.md` §7.14, §7.15, §10.7, §10.8: nothing lost, nothing contradicts.** Compared sentence by sentence by a
  script over base, both sides and the merge, for all 84 clauses: only §7.14 and §10.7 were changed by both sides; every
  sentence either side added is in the merge, none either side removed came back, and the merge has no sentence of its own.
  §7.15 and §10.8 are main's, word for word. Read against the code: `notices` "never for a write that is refused" now also
  covers `type_changed` (proved by the new test); `upgrades.plan` shows `type_changed` among `issues`; the rollback's stacks
  are as §7.15 says.
- **Main's changed checks beside this track's rights code: no rule lost, doubled or on the wrong stack.**
  - Kept tags (§10.8). Two probes as temporary test files, removed again: a tag the template takes off and the tenant's role
    hides by is kept, and the upgrade is neither refused nor told of; staff's choice `template` widens the tenant's role and
    `workflowUpgradeIssues` refuses it (`run_as_exceeds`) when a workflow of the tenant runs as that role; a tag the template
    puts on makes the role's condition reach what is hidden and gives the notice for the workflow and for a key, with
    `reaches` the tagged field and the computed one over it. The kept-tag entry in `plan.doc` makes `tenantShapesSchema()`
    true more often; that only compares more and cannot refuse, because the holder is the role as it was on every side.
  - A branch's `action`: `conditionIssues` compares it (`sameVia`); the notices go by type, action and field, which a
    branch's action does not change. `publish-check-via-action.test.ts` turns red when it is not compared.
  - `publishCheck` (main) calls our `workflowPublishIssues` with the same holder and stacks as before; `reusedFieldIssues`
    runs once per write, after the rights checks, for everyone.

### Findings

| # | Severity | What | Done |
|---|---|---|---|
| 1 | low, test gap | No test proved that a plan or an apply which `type_changed` refuses carries no `notices`: dropping `fieldIssues` from the condition in `planTenantUpgrade` left 145 of 145 upgrade tests green. | Test added: `upgrades.test.ts`, "G9 with TUI04S01f". Red with the fault. |
| 2 | low, test gap | `applyOps(ops, onRefused)` of the draft store had no test on either side (main's callers are tested through a mocked store). | Test added: `refused.test.tsx`, "leaves error, refused and refusedCode as they were when the caller takes the refusal, and sets all three when nobody does". |
| 3 | low, test gap | Nothing proved that the store's `publish` says main's issue texts: with `describeError(e)` alone, 993 of 993 builder tests were green. | Test added: `refused.test.tsx`, "a refused publish says what its issues mean in error and keeps them in refused". |
| 4 | low, test gap | The line of the choices set back on the review screen had no screen test (only `setBackUnits` alone), so the join of `setBack` and `notices` in one outcome was unproven. | Test added: `upgrade-notices.test.tsx`, "an applied upgrade says both the choices that were set back and the condition to look at". |
| 5 | low, open | While the section Workflows is open, a refused publish does not show main's texts. `Builder.tsx` hides `store.error` there (`section?.key !== 'workflows'`, ours), and `RefusedNote.tsx` says `refused.general` ("That was refused and nothing was changed. Try again.") for `exceeds_own_rights` and `invalid_formula`, and `refused.format` for `type_changed`. The same publish in any other section names the field and says who can publish. No right is involved; the advice "Try again" is wrong for a refusal of rights. | Not repaired: it needs a decision of the track's screens (which text stands there; the section's rule is no path and no code), and the store does not say which call was refused. Suggested: `RefusedNote` shows `publishIssueText` for the issues that have one. |
| 6 | low, open, main's | `docs/contracts/configuration.md` §7.14, last sentence of the `type_changed` paragraph, gives the order "workflows, these fields, formulas, delegation rule, fields, `last_admin`"; `publishCheck` (`packages/server/src/procedures/publishing.ts`) reports `type_changed` after the hidden fields and before `last_admin`. Both are main's, untouched by the merge. | Not repaired: a frozen file of another track; it needs main's own record. |

Noted, no fault:

- `draftPolicy` (main) is used by `formulas.check` and `formulaPublishIssues` only. `workflows.check` and
  `workflowPublishIssues` judge "hidden" by the holder's published policy on the new schema, as they did on both sides. At
  publish this opens nothing: a field hidden from the publisher that the write would show is refused by main's `fieldsShown`
  whatever the workflow check answers. In the draft check a field the draft moved is answered as visible, on main too. For
  whoever wires `draftPolicy` further (TUI05S11c is named in main's commit).
- `upgrades.plan` lists the plan's and the fields' issues, not the workflows' (so before the merge too): a plan can show
  `issues: []` and no notices for an upgrade the apply then refuses.
- §10.7, "A plan without issues of these two kinds": the two kinds (the plan's own and the workflows') now stand a long
  paragraph earlier. Wording only.
- `packages/server-admin/test/config` does not exist; the code of `src/config` is tested in `test/upgrades`, `test/rollouts`
  and `test/contract`.

### Faults planted for the joins (each alone, the file restored by the script that planted it)

U = `packages/server-admin/test/upgrades/upgrades.test.ts` (39), R = `test/rollouts` (61), B = `packages/builder/test`
(993, then 994), A = `apps/admin/test` (156), W = `packages/server/test/workflows` (439).

| Fault | Red |
|---|---|
| notices given although the fields refuse | U 1 (the new test only) |
| the apply does not refuse for the fields | U 2 |
| `upgrades.plan` leaves the fields' issues out | U 2 |
| the fields judged on `before` twice | U 2 |
| the rollout plan leaves the fields' issues out | R 1 |
| the rollback's notices given although the workflows refuse | U 8 |
| store: `refused` set although the caller took the refusal | B 1 (the new test only) |
| store: `error` and `refused` set although the caller took it | B 3 |
| store: a refused change keeps no `refused` | B 16 |
| store: a refused publish without the issue texts | B 0 before, B 1 with the new test |
| store: a refused publish keeps no `refused` | B 1 |
| review: the notices dropped from the outcome | A 7 |
| review: the set-back units dropped from the outcome | A 1 (the new test only) |
| publish check: a branch's action not compared | W 1 |

## 2. TUI04S01f, read as the code stands after the merge

**Verdict: accepted. No fault found, nothing changed.**

Read: the brief, commits a079b2be94 and 6a0a2d9ecc, `packages/server/src/api-keys/acting.ts` and `store.ts` (`USABLE`),
`upgrade-check.ts` (`changedRoleConditions`, `hiddenConditions`, `roleConditionNotices`), `upgrade.ts` (`noticesOf`, both
callers), `procedures/upgrades.ts`, the three places a rollout stores notices (`storedNotices`), the staff contract's notice,
`apps/admin/src/routes/upgrades/upgrade-notices.tsx`, the migrations of the two tables, the record line, the line
TUI04S01f-F1 of `autobuild/FINDINGS.md`, the runbook. The earlier review's report was read after my own reading.

- **One judgement.** A key or a webhook gets an entry from the same `changedRoleConditions` as a workflow; there is no second
  rule. The entry of a workflow is unchanged (compared as JSON text by the pure test).
- **The read.** `actingAsRoles` is the only new read and has one caller, `noticesOf`: from `planTenantUpgrade` on the handle
  the caller opened (a staff call has written its row in the tenant's log first) and from the rollback's check in the
  transaction of the write. Tenant rows through the tenant's handle, by tenant id in both halves, no platform table. Once per
  upgrade, not at all when no condition changed its meaning, and after the merge not at all when the upgrade is refused.
- **What is dead.** A key by `USABLE`, the text the product itself uses for a key that opens `/api/v1`; a webhook when
  `disabled`. A paused webhook still collects its events and gives the notice, as the decision line says. Both tables have
  `role_id not null`: nothing acts as a person. Main added nothing that acts as a role by a stored row
  (`role-access.ts` has the same callers).
- **Nothing secret.** The query selects kind, id, name and role; the entry is built from three named members; a rollout keeps
  kind and id. No line is logged. The hash or the address in place of the name turns 7 and 5 tests red.
- **No refusal.** `withNotices` stands beside the outcome; a notice turned into a refusal is red at the apply and the rollback.
- **Done when.** Each item has its test and holds: the key and the webhook through `upgrades.plan` and `upgrades.apply` on a
  real database, all three kinds through `upgrades.rollback`, the pure function with three kinds on one role, the five
  cases without a notice, the console for both kinds in `en` and `ar-XB`, the record line, the runbook naming both kinds,
  TUI04S01f-F1 by number and area only.
- The open points the earlier review listed (TUI04S01f-R1, the read before the lock of an upgrade; TUI04S01f-R2) stand in
  `autobuild/FINDINGS.md` as it left them; I agree that a read before the lock is acceptable for a notice.

Faults planted for the step, on `packages/server-admin/test/upgrades` (146 tests):

| Fault | Red |
|---|---|
| The brief: keys left out | 7 |
| The brief: webhooks left out | 4 |
| The brief: a revoked key counted; an expired one counted | 1; 1 |
| The brief: the tenant id left out of the read of the keys; of the webhooks | 1; 1 (by the text of the query; the row policy hides other tenants anyway) |
| The brief: the schema of `before` for both sides; that of `after` for both | 22; 22 |
| The brief: the notice a refusal, at the apply; at the rollback | 9; 4 |
| the hash as the name; the address as the name | 7; 5 |
| the keys and webhooks read although no condition changed | 1 |

## Ran

- Before any change: `packages/server-admin/test/upgrades` and `test/contract/apply-upgrade.test.ts`, 153 passed (4 files);
  `packages/server/test/workflows` and `packages/config/test`, 2,240 passed, 2 skipped (113 files).
- After the tests were added: `packages/server-admin/test/upgrades`, `test/rollouts`, `test/contract`, `apps/admin/test`,
  `packages/builder/test` in one run: 1,371 passed (91 files).
- `node tools/verify.mjs --only typecheck`: ok. `--only lint`: ok. `--only check`: ok (45 checks, `frozen` among them).
- The 27 faults above, one database run at a time, and the two probes; `git status --short` afterwards shows the three test
  files and nothing else. No server was started. The full `pnpm verify` was not run, as asked.
- Nothing was copied from elsewhere and no package added: `THIRD_PARTY.md` needs no row.
