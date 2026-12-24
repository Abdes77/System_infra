# Review B: permissions (chain F, 24 December 2026)

Independent review on Fable. The reviewer did not see the work and judged the code as it is on main
(`b069e2035`; the branch checked out adds documents only). No product file, no test and no git state
was changed. Throw-away tests were run one file at a time under the shared lock and deleted from the
repository afterwards; copies are in `/tmp/claude-0/s/418002599696/scratchpad/review-b/`
(`f1.test.ts`, `f2.test.ts`, `p3.test.ts`). Each created its own tenant; nothing was dropped.

Already known and not reported again: the holes of `workflows.check` and `formulas.check` (board
order 449), everything in `autobuild/FINDINGS.md` and `docs/security/findings.json`.

Words used below. **stands**: the code was read on main and nothing was found against the line.
**stands (run)**: also shown by a run. **finding**: see section 2. **not judged**: not looked at, or
looked at too little to give a verdict; these are listed again in section 4.

## 1. Verdict per owed line

### T15V (the organisation closure only)

| Step | Verdict | Read |
|---|---|---|
| T15VS01 (review repair), `closureMove` | stands (run) | `packages/permissions/src/server/org.ts` 228-290 (`closureAdd`, `closureMove`), 321-440 (`saveOrgUnit`), 1005-1125 (attributes, cache). Run: `packages/permissions/test/org/units.test.ts`, 47 of 47 pass; it compares the closure table with a closure recomputed from `parent_id` after random creates and moves and after concurrent moves. No move was found that leaves an old ancestor link. |

The other T15V lines (vendor request, access-point adapters) belong to another area: not judged.

### T08C

| Step | Verdict | Read |
|---|---|---|
| T08CS05 `buildServicePolicy`, `coverIssues` | stands | `packages/permissions/src/service.ts`, `policy.ts`, `rule-compare.ts` (whole files) |
| T08CS06 editing path of workflows, `connections.*` grant | stands | `packages/server/src/procedures/builder.ts`, `config-edit-rules.ts` (whole), the procedure metas of the tenant contract (dumped), `procedures/connections.ts` 144-190 |
| T08CS06 (T08CS01's row) `grantOfKind`, `forbiddenOp` | stands | `packages/server/src/config-edit-rules.ts` (whole): a workflow needs `config.edit.workflows`; an op whose kind the caller may not edit is refused on the server, not only in the screen |
| T08CS07 publish and rollback check | stands for workflows; see F1 for roles | `packages/server/src/workflows/publish-check.ts` 60-300, 640-800; `procedures/builder.ts` 140-260 (`publishCheck`, used by publish and rollback alike) |
| T08CS08 `workflows.check` | known (order 449), not judged again | `procedures/workflows.ts` 290-470 |
| T08CS09 hardening pass | not judged as a step | |

### T08D

| Step | Verdict | Read |
|---|---|---|
| plan review | not judged (a plan, no code) | |

### T08E

| Step | Verdict | Read |
|---|---|---|
| T08ES02 principal of a run | stands | `packages/server/src/workflows/principal.ts`, `role-access.ts` (whole): the principal is built again from the published configuration at every step; a member who left is `principal_gone`, a removed role `role_gone` |
| T08ES07 approvals, the engine | stands (decision only) | `workflows/approvals.ts` 170-260: only an assignee row decides. Escalation and the approval step itself: not judged |
| T08ES19 approvals, the API | stands | `procedures/approvals.ts` 1-60, 225-235: reads through the caller's own assignments and store; a read-only preview decides nothing |
| T08ES11 run procedures | stands | `procedures/workflows.ts` 380-505, 508-770, 880-940: `workflows.start` checks the roles the person holds as a member in the published configuration and that their own store reads the record; `reducedOutput` shows no record value. See suspicion S1 |
| T08ES16a a preview as roles starts no run | stands | `procedures/workflows.ts` 529-545, 898, 937 (`readOnlyPreview`) |
| T08ES18 author rights of `runAs: trigger`, hidden names at publish, staff paths | stands | `workflows/publish-check.ts` 640-800 (`triggerWriteIssues`, `triggerReadIssues`, `hiddenNameIssues`, the staff skip) |
| T08ES01, S03, S04, S05, S06, S08, S09, S10, S20, S21, S13, S14, S15, S18b, plan review | not judged | |

### T12C

| Step | Verdict | Read |
|---|---|---|
| T12CS13 | stands | `packages/permissions/src/policy.ts`, `vars.ts` 60-345 (a null variable or an empty list never turns a refused condition into one that allows), `server/org.ts` 1005-1125 (attributes over the cap are refused, not cut), role and attribute caches (30 s as the contract says); `packages/config/src/server/loader.ts` 60-235, 300-629 (the published version is read on every request, so no policy outlives a publish) |
| T12CS14a `@erp/permissions/contract` export | not judged | |
| merge of main, `condition.ts` link-rule branches | not judged | |
| CI repair 575dc639, `compileExpr` `in` lists | not judged | |
| T12CS01 to S09, S12 | done on Fable earlier, not repeated | |

### T12D

| Step | Verdict | Read |
|---|---|---|
| T12DS01 field tags | stands | `packages/permissions/src/tags.ts` (whole) |
| T12DS02 `expandTagRules`, fail closed | stands | `tags.ts`, `policy.ts` |
| T12DS02a every path expands tags | stands (the paths read) | `packages/config/src/format/stack.ts` 241-253 (`rolesOf`), `server/loader.ts`; the expansion cache was not read line by line |
| T12DS03 named actions in the policy | stands | `policy.ts`, `service.ts` (`actionPolicy`, `namedRule`, intersection, read-only) |
| T12DS03a role shape check, `access.rules` gate | not judged | |
| T12DS03b `store.allows`, export, CSV, print paths | stands (callers only) | `procedures/print.ts` 277, 383-385; `procedures/csv.ts` 261, 288; `print/access.ts` 39-57 (`exportAccess` = `effectivePolicy(actionPolicy(policy, 'export'))`); `print/render.ts` 82, `print/email.ts` 86, `reports/export.ts` 130. The store side of `allows` was not read |
| T12DS03c resolved export answer | not judged | |
| T12DS04 `covers` on every rule shape | **finding F1** | `packages/permissions/src/delegation.ts` (whole) |
| T12DS05 delegation and last admin on `members.*` | stands, except F1 | `procedures/members.ts` (whole), `packages/server/src/delegation.ts` (whole), `setUserRoles` |
| T12DS06 no draft order publishes a wider role; `last_admin` on publish | stands, except F1 | `packages/config/src/delegation-check.ts` (whole), `procedures/builder.ts` 140-260 |
| T12DS06 (second review) `newTypeIds`, `neverHeld` | stands | `delegation-check.ts` 162-227 |
| T12DS06a, preview repair for main, second merge of main | stands | `server/loader.ts` 300-629, `middleware/rpc.ts` 60-373, `context.ts`: grants and the data side always from the published configuration; a preview takes only drawn pages from the draft; `intersectPolicies` refuses a condition over a field hidden on the other side |
| T12DS07a, S07b matrices and reference models | not judged (tests) | |
| T12DS08 `access.explain` | stands (partly read) | `procedures/access.ts` (whole), `access-explain.ts` first 200 lines: the member is looked up in the caller's tenant; a condition is shown only when the asker sees every field it names (`sightOf`). The rest of the file was not read |
| T12DS09, T12DS09 (review), third merge of main | stands | `procedures/members.ts` (whole) |
| T12DS10 repairs while integrating | not judged as a step | |
| merge of main (21 December), `print.outputAttach` needs `export` | stands (callers only) | as T12DS03b |
| role writes beside a removal | stands | `auth/left-roles.ts` (whole), `procedures/members.ts`. The invitation hook of `auth/instance.ts` was not read |
| role, unit and group clearing (last review) | not judged | |
| plan review | not judged (a plan) | |

### T12E

All 18 lines and the plan review: **not judged**. Only two things were read: the group map and the
directory writes of roles are already in the known findings (T12D-F4, T12E-F4 and others), and
`middleware/session.ts`, `auth/index.ts` 199-250 for the support session marker.

### T12F

| Step | Verdict | Read |
|---|---|---|
| T12FS05 `signin.networkGet`, `networkSet` | stands | `procedures/signin-network.ts` (whole): tenant from the request, a support session is refused, `assertFreshAdmin`, version checked again under `for update`, `would_lock_out` |
| plan review, T12FS02, S03, S04, S06 | not judged | |

### T19A

All 7 lines: **not judged**. The script runtime is not called from `packages/server` yet, and its
questions are isolation rather than permissions. Only the fetch guard of
`packages/script-sdk/runtime/core.mjs` was skimmed.

### TSET

| Step | Verdict | Read |
|---|---|---|
| TSETS04 settings store and resolver | stands | `packages/server/src/settings-module/store.ts`, `modules.ts` (whole) |
| TSETS05 `settings.module.get/set/reset` | stands | `procedures/settings.ts` (whole), the metas: grant `customize`, tenant from the request only, `tenantEditable`, version rule |
| TSETS06 `staff.settingPresets.*` | stands | `packages/server-admin/src/gate.ts`, `staff-rules.ts`, `procedures/base.ts`, the staff metas (`plans.write`, `tenants.read`) |
| TSETS03 tables and `platform_api.module_setting_*` | not judged (migrations not read) | |
| TSETS08, TSETS09, plan review | not judged as steps | |

### T07D

| Step | Verdict | Read |
|---|---|---|
| T07DS03 `effectivePolicy` | **finding F2a** (the gap is beside it: defaults are not covered) | `packages/records/src/formula/classify.ts` 90-110, 205-230, 400-425 |
| T07DS07 `checkRules` as the system, refusal with the rule id only | **finding F2b** (who may write the rule) | `packages/records/src/store/computed.ts` 381-440; design part-07 2.24 |
| T07DS12 `formulas.*` | **finding F2a** (the screen refuses what the server accepts) | `procedures/formulas.ts` 1-240 |
| T07DS09 `records.computed` | stands (handler only) | `procedures/records.ts` 51-55; the store method was not read |
| T07DS15 final pass, `config.resolved` | not judged | |
| T07DS08, S10a, S10b (system writes of formula jobs) | not judged (isolation) | |

Counts: 106 owed lines in these tracks. 34 stand, of which 1 by a run and 3 with "except F1". 4 lines
carry a finding (T12DS04; T07DS03, T07DS07, T07DS12). 2 were done before or are known (T12CS01 to
S09 and S12; T08CS08). 66 were not judged.

## 2. Proven findings

### F1 (medium). A role with a condition over a field hidden from its maker is handed out

- **Where.** `packages/permissions/src/delegation.ts:178-257` (`covers`; line 83 and 216: an actor
  rule that allows without `when` holds every target rule) and `:299-330`
  (`coversChangedConditions`). Callers: `packages/config/src/delegation-check.ts:213-227`
  (`roleDelegationIssues`, publish and rollback) and `packages/server/src/delegation.ts:54-80`
  (`delegationOf`, `members.setRoles` and `members.invite`). The contract says the same
  (`docs/contracts/permissions.md` §2.14): nothing in it looks at the fields a condition names.
- **Scenario.** A member holds `config.edit.roles`, `config.publish` and `manageMembers`, reads deals
  without a condition, and the field `amount` is hidden from them. They add a role that reads deals
  `when amount >= 1000 EUR` and hides `amount` as well, publish it, and give it to a second account
  (an invitation to a second address of their own, or a colleague). That account lists deals and sees
  exactly the records that pass. By changing the number and publishing again the member reads every
  hidden amount to any precision. Their own filter on the field is refused (`unknown_field`).
- **Why it is a gap and not the design.** The same rule exists for every other way to act through a
  role: `conditionIssues` (`packages/server/src/workflows/publish-check.ts:231`, rule 2.26) refuses a
  service role whose condition names a field hidden from the holder, for workflows, API keys
  (`packages/server/src/api-keys/store.ts:188-191`) and webhooks (`procedures/webhooks.ts:164`), and
  `intersectPolicies` does it for previews. Only member roles are left out.
- **Proof.** `f1.test.ts`, 1 of 1 passes. Output: the maker's own `records.list` with a filter on
  `amount` answers 422 `unknown_field`; `builder.draftApply` 200; `builder.publish` 200 (version 2);
  `members.invite` with the role 200; `members.setRoles` 200; the second account's `records.list`
  gives `big` and `huge`, not `small`.
- **Smallest repair.** In `roleDelegationIssues` and `delegationOf` add the hidden-field rule that
  `conditionIssues` already holds: a rule of the target whose `when` (the named actions and `export`
  included) names a field hidden from the actor's effective policy is covered only when one actor
  role holds the equal rule as written. It is a change to the frozen contract `permissions.md` §2.14:
  record it in `docs/DECISIONS.md` and have it reviewed.

### F2a (high). A default formula copies a hidden field into a visible one; the screen refuses it, the server does not

- **Where.** `packages/server/src/procedures/builder.ts:187-230` (`publishCheck`) and the draft path
  (`builder.draftApply`, `packages/server/src/config-edit-rules.ts`): no check of a field's
  `defaultValue` formula against the fields hidden from the publisher.
  `packages/records/src/formula/classify.ts:205-230` (`effectivePolicy`) hides a computed field over a
  hidden input and a number pattern over a hidden field, but not a field whose default reads one. The
  default is computed as the system in `packages/records/src/store/computed.ts:386-440`.
  `packages/server/src/procedures/formulas.ts:195` (`formulas.check`) does take the hidden field out,
  so the editor is told `unknown_name` in the screen and may still publish the same formula.
- **Scenario.** A data editor (`config.edit.data`, `config.publish`, feature `records.formulas`) from
  whom `amount` is hidden adds a money field `x_copy` with `defaultValue: { formula: 'amount' }` and
  publishes. Every deal created afterwards by someone who may write `amount` carries the amount in
  `x_copy`, which the editor (and every other role that hides only `amount`) reads.
- **Proof.** `f2.test.ts`, case 1 passes. Output: `formulas.check` for `amount`, purpose `default`,
  answers `{ ok: false, issues: [{ code: 'unknown_name', name: 'amount' }] }`; `builder.draftApply`
  200; `builder.publish` 200; the admin creates a deal with amount 4242; the editor's `records.get`
  has no `amount` key and `x_copy = { amount: 4242, currency: 'EUR' }`.
- **Smallest repair.** In `publishCheck` (so that rollback and draft are covered by the same code)
  refuse, for each field or record type the publish changes, a `defaultValue`, `showWhen` or rule
  formula that names a field hidden from the publisher's effective policy, as the workflow check
  does with `missing_ref`. As a second line, let `effectivePolicy` hide a field whose default reads a
  hidden input, as it does for number patterns. `showWhen` was not run; it goes through the same
  unchecked path.

### F2b (medium). A record rule written by the editor answers yes or no about a hidden field

- **Where.** The same missing check as F2a, for `rules` of a record type; the rule runs as the system
  (`packages/records/src/store/computed.ts`, design part-07 2.24) and the refusal names the rule.
- **Scenario.** The same editor publishes the rule `ISBLANK(amount) OR amount < MONEY(50, "EUR")` on
  deals and then saves any deal they may update without changing it: `rule_failed` means the hidden
  amount is 50 or more. Repeating it with other numbers reads the amount. The design accepts that a
  rule runs as the system for the person who saves; it does not say the person who cannot see the
  field may write the rule. The portal closed the same thing as T20B-F21.
- **Proof.** `f2.test.ts`, case 2 passes. Output: `builder.draftApply` 200, `builder.publish` 200; the
  editor's `records.update` of the 70.00 deal answers 422 `rule_failed` with the rule id, of the
  10.00 deal 200.
- **Smallest repair.** The check of F2a covers it.

## 3. Suspicions, not proven

- **S1.** `workflows.runGet` shows the `branch` of a condition step to every holder of
  `config.edit.workflows` (`packages/server/src/procedures/workflows.ts:380-404`, `reducedOutput`).
  When an administrator published a workflow whose condition reads a field hidden from a lesser
  workflow editor, that editor learns one bit per run. The comment calls it what "any holder of the
  grant may see", so it looks decided. Not run.
- **S2.** A unique field with a default over another field, hidden from the creator, could tell the
  creator that a value exists. The probe `p3.test.ts` did not show it: all three creates answered
  200. Either uniqueness is not enforced for that shape or the probe was wrong; it was not followed
  further. Not a finding.
- **S3.** A support session's publish skips the workflow checks (`builder.ts:194-203`, `staff` when
  `actor.staffId` is set) while role delegation is still judged for the user. Read as the design
  (staff write template work); not run.

## 4. Not looked at

- T12E: all of company sign-on, SAML, OIDC, SCIM and their tests named "still open" in the owed lines.
- T12F except `signin-network.ts`: the address and range functions, the request check, session
  creation and the hand-off.
- T19A: the script runtime, the stand-in, the Cloudflare adapter and Workers, the script tables.
- T08E: tables, the step job, record steps, triggers, wait/notify/email steps, connector steps,
  schedules, incoming calls and hooks, retention, the leak and latency suites, template upgrades
  (T08ES18b), the escalation job.
- T12C: the sub-path export, `condition.ts` over split tables, `compileExpr` `in` lists.
- T12D: the role shape check and the `access.rules` gate, the resolved export answer, the matrices,
  the store side of `allows`, most of `access-explain.ts`, the invitation hook, unit and group
  clearing after a removal.
- T07D: the formula jobs writing as the system, the store side of `records.computed`,
  `config.resolved`, the matrix `part-07d.test.ts`.
- TSET: the migrations and `platform_api.module_setting_*`.
- The staff side beyond the gate, the rules table and the metas (tenant configuration by staff,
  support sessions end to end).
- Every browser suite, every existing test file as a test (except the one run for the closure), and
  the other T15V lines.
- Of the list in the brief: totals, sort, search and print were not probed with a run for hidden
  fields; they were read only as far as the callers named above.
