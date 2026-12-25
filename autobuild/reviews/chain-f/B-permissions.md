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

## 5. Second part (25 December 2026): the family of F2 and the lines not judged

Same rules as the first part. Two more findings were proven (F2c, F2d). The throw-away tests are
`fam.test.ts` and `uniq.test.ts`, copies in the same scratch folder; they are removed from the
repository. Existing tests were run one file at a time under the shared lock; section 5.4 lists each
with its result. Plan reviews were skipped, as ordered; the tables say so. Order 449 (in repair on
`claude/final-build-tui05`) is not reported again.

### 5.1 Every carrier of a formula or a condition in a configuration

`packages/config/src/contract.ts` has nine kinds of object. The table names every member of a body
that is a formula, a condition, a sort, a group, a measure, a template or an action, then the
carriers outside the configuration that the order named. "As whom" is whose rights the result is
computed with.

| # | Carrier (`contract.ts` line) | Written with | Computed as whom | Checked where, or open |
|---|---|---|---|---|
| 1 | `field.computed.formula` (145): own record, `via` paths, rollups; modes `save`, `read`, `job` | `config.edit.data` + `records.formulas` | the system | **Checked while it is computed**: `effectivePolicy` hides the field from everyone who lacks one input, on any type, to a fixpoint (`packages/records/src/formula/classify.ts:218-268`). Run: `fam.test.ts` (the editor does not get the field). **Open when the formula is removed: F2c.** |
| 2 | `field.defaultValue.formula` (147) | the same | the system, at a create | **Open: F2a** (first part). |
| 3 | `field.showWhen.formula` (149) | the same | the reader's browser only; the server never evaluates it (no use in `packages/records/src/store`) | Checked: `packages/config/src/resolve.ts:159-171` drops it for a reader who lacks an input; `procedures/formulas.ts:209-234` sends its plan only when every input is visible. Nothing to open on the server. |
| 4 | `record_type.rules[].check` (97-108) | the same | the system, at every save | **Open: F2b** (first part). It also reads through a reference, so the same holds for a type the editor may not read at all. |
| 5 | `field.autoNumber.pattern`, `dateFieldId`, `perFieldId` (134-143) | the same | the system | Checked while it is set: `classify.ts:98-110, 245-252`. Same lapse as F2c when the member is taken away (the numbers already given keep the year, month or day of the hidden date); not run. |
| 6 | `field.unique` (130), with a default | `config.edit.data` | the system | **Open: F2d.** |
| 7 | `record_type.labelFieldId` (95) | `config.edit.data` | the reader | Checked: `packages/records/src/store/labels.ts:24-33`, the label is `''` when the label field is hidden from the reader. Titles of notifications and approvals take the label from the reader's own store (`procedures/approvals.ts:9-15`). |
| 8 | `field.tags` (156), which decide what a role's tag rule hides | `config.edit.data` | n/a | Checked: `packages/config/src/delegation-check.ts:139-144, 202-205` (the publisher's roles are expanded with the union of the tags before and after, so taking a tag away opens nothing to them). |
| 9 | `role.rules` `when`, `via`, `actions` (241-261) | `config.edit.roles` | the holder of the role | **Open: F1** (first part). |
| 10 | `workflow` body: trigger filter, step conditions, formulas, texts, `runAs` | `config.edit.workflows` | the service role or the triggering person | Checked at publish and rollback: `workflows/publish-check.ts:640-800`. The hole of `workflows.check` is order 449. |
| 11 | `view`: `filter`, `sort`, `columns`, `groupBy`, `thenBy`, `measures` (315-332) | `config.edit.pages` | the reader: there is no server run of a view, the browser sends `records.list` or `records.totals` | Proven closed: `fam.test.ts` case (d), a sort, a group and a sum on the hidden field each answer 422 `unknown_field`; the filter in `f1.test.ts`. |
| 12 | `page`: block `settings` (lists, charts, report and dashboard blocks, print layouts), `visibleWhen` (224), `on` actions (198-207) | `config.edit.pages` | the reader's browser and the reader's own store | Checked: a report file and a print are made as the person who asks (`procedures/reports.ts:1-20`, `print/access.ts:39-57`); `resolveConfig` takes out the parts that name a field hidden from the reader. One thing left as suspicion S4. |
| 13 | `data_source`: `input` with `{{param:…}}` (370-389) | `config.edit.workflows`, the grant `connections.*` needs too | the connection | No record field is read. Same grant on both sides (`config-edit-rules.ts:45-46`, `api-contract/src/contract/connections.ts:14`). |
| 14 | `nav_item`, `theme` | | | No carrier. |
| 15 | Import mapping, by hand and scheduled | a member with the import right | the owner, with the rights they have at each firing | Checked: `import-schedules/definition.ts:86-110` (a hidden field is `unknown_field`, a read-only one `field_readonly`), `import-schedules/fire.ts:155-156`. |
| 16 | The role of an API key or a webhook | `manageMembers` / the webhook grant | the role | Checked: `serviceRoleIssues` (`api-keys/store.ts:188-191`, `procedures/webhooks.ts:158-166`). |
| 17 | Template workflows at an upgrade | staff | the role before | See T08ES18b in 5.3. |
| 18 | Search | n/a | the reader | Checked: `procedures/search.ts:1-7` (a hit counts only when its words are found again in the fields the reader sees). |

Tenant configuration reaches the published state through `builder.publish` and `builder.rollback`
only (`procedures/builder.ts:384-417`), plus provisioning and staff upgrades; so one check in
`publishCheck` closes 2, 4, 5, 6 and the removal in 1.

### 5.2 Proven findings of the second part

#### F2c (high). Taking the formula off a computed field shows its stored values to the editor who could not see the input

- **Where.** `packages/records/src/formula/classify.ts:218-268`: `effectivePolicy` hides a computed
  field only while it has a formula. `packages/server/src/jobs/formula-reconcile.ts:1-7`: "a field
  that lost its formula loses its row, and its stored values stay". `computed` is not a permanent
  member (`packages/config/src/format/stack.ts:258-278`), and taking a formula away needs no feature
  (`packages/server/src/config-edit-rules.ts:150-157`). `publishCheck`
  (`procedures/builder.ts:186-230`) does not compare what the publisher sees before and after.
- **Scenario.** A data editor from whom `amount` is hidden adds the money field `x_calc` with
  `computed: { formula: 'amount' }` and publishes; the field is hidden from them, as it should be.
  The values are stored at every save (and by the recalculation job for the records that exist).
  The editor then updates the field to the same body without `computed` and publishes again. The
  field is now a plain field that reads nothing hidden, and the editor reads the amount of every
  record in it.
- **Proof.** `fam.test.ts`, case (c), passes. Output: both `draftApply` and `publish` answer 200;
  while computed, the editor's `records.get` has neither `amount` nor `x_calc`; after the second
  publish it has `x_calc = { amount: 4242, currency: 'EUR' }` and still no `amount`. Shown for a
  record saved after the first publish; the recalculation job for older records was not run.
- **Smallest repair.** In `publishCheck`, for a publisher who is not staff: build
  `effectivePolicy(holder.policy, schema)` for the schema before and after (as
  `workflowPublishIssues` already does) and refuse the publish when a field that exists on both sides
  is hidden before and not after. That also covers the number pattern of row 5. A formula that is
  changed, not removed, is safe already: the read path computes a field again while its state is
  `filling` (`packages/records/src/store/computed.ts:309-340`).

#### F2d (medium). An editor makes a field hidden from them unique and defaulted, and a create tells them whether a value exists

- **Where.** `packages/server/src/config-edit-rules.ts` and `procedures/builder.ts:350-373`: an
  operation on a field is judged by the grant of its kind only, never by whether the editor sees
  the field. The store applies a default to a field the creator may not write (design part-07, the
  matrix of 5) and answers `not_unique` with the field id (`packages/records/src/store/unique.ts:174, 204`).
- **Scenario.** A data editor from whom the text field `x_secret` is hidden updates it to
  `unique: true, defaultValue: { formula: 'name' }` and publishes. After the build of the keys they
  create a deal whose name is a guess: 422 `not_unique` at the hidden field means some record holds
  that value; 200 means none does. The formula names no hidden field, so the repair of F2a as worded
  in the first part does not cover it.
- **What is already accepted.** `docs/THREAT_MODEL.md` 583 accepts that a unique field a person may
  write tells them that a value exists. Here the person may neither see nor write the field and
  turned the mark on themself.
- **Proof.** `uniq.test.ts` passes. Output: the editor's `records.get` of the admin's record has no
  `x_secret`; `draftApply` 200; `publish` 200; the two jobs `records.unique.build` and
  `records.number.fill` run by hand as the platform runs them; the editor's create named `ALPHA-1`
  answers 422 `{ path: <the hidden field>, code: 'not_unique' }`, the create named `BETA-2` 200.
- **Smallest repair.** In `publishCheck`, refuse a change to `unique`, `defaultValue`, `computed`,
  `autoNumber` or `showWhen` of a field that is hidden from the publisher before the publish. With
  the repair of F2a (no formula of a changed object names a field hidden from the publisher) and of
  F2c (nothing hidden becomes visible) that is one rule set for the whole family.

### 5.3 The 66 lines that were not judged

**stands (run)** means: the code named was read and the existing test named ran green now.
**stands (test)** means: only the existing test ran green; the code behind it was not read by this
reviewer, or only skimmed. The second look on Fable that the T12E lines name had already read the
T12E source; what was open there was the test files.


**T12E**

| Step | Verdict | Read | Existing tests run now |
|---|---|---|---|
| T12ES03 | stands (test) |  | `db:signin-company.test.ts` 48 pass; `db:tenant-tables.test.ts` 8 pass; `server:isolation/client-functions.test.ts` 22 pass |
| T12ES04 | stands (test) |  | `server:secrets/tenant-secret.test.ts` 9 pass |
| T12ES05 | stands (test) |  | `server:sso/domains.test.ts` 24 pass; `server:email/union.test.ts` 18 pass; `api-contract:contract.test.ts` 19 pass |
| T12ES06a | stands (test) |  | `server:sso/connections.test.ts` 56 pass; `server:billing-stage/matrix.test.ts` 19 pass |
| T12ES06b | stands (test) |  | `server:auth/signin-methods.test.ts` 21 pass; `server:auth/signin-policy-sso.test.ts` 13 pass |
| T12ES07a | stands (run) | `sso/identity.ts` 1-16 (a new subject with a known address is linked only after the mailed code, so a holder of `manageMembers` cannot sign in as an admin through a connection of their own) | `server:sso/identity.test.ts` 23 pass; `server:sso/session.test.ts` 20 pass; `server:auth/emails.test.ts` 9 pass; `server:email/union.test.ts` 18 pass |
| T12ES07b | stands (test) |  | `server:auth/signin-options.test.ts` 8 pass; `server:request-path/route-limiter.test.ts` 19 pass; `server:sso/oidc-flow.test.ts` 34 pass |
| T12ES08 | stands (test) |  | `server:sso/saml-flow.test.ts` 31 pass |
| T12ES09 | stands (test) |  | `server:auth/signin-policy.test.ts` 47 pass; `server:procedures/signin.test.ts` 23 pass; `server:sso/policy.test.ts` 24 pass |
| T12ES10 | stands (test) |  | `server:sso/sso-takeover.test.ts` 20 pass; `server:sso/oidc-flow.test.ts` 34 pass; `server:sso/saml-flow.test.ts` 31 pass |
| T12ES11 | stands (run) | metas of `api-contract/src/contract/signin-sso.ts` 16-32 (`manageMembers`, the feature, a fresh sign-in) | `server:scim/tokens.test.ts` 12 pass; `api-contract:contract.test.ts` 19 pass; `server:billing-stage/matrix.test.ts` 19 pass |
| T12ES12a | stands (run, in part) | `scim/discovery.ts` 1-149 (what the server says of itself: fixed text, nothing of a tenant) | `server:scim/protocol.test.ts` 27 pass; `server:scim/protocol.slow.test.ts` not run; `server:request-path/route-limiter.test.ts` 19 pass |
| T12ES12b | stands (test) |  | `server:scim/deprovision.test.ts` 24 pass |
| T12ES13 | stands (run) | `scim/discovery.ts` 61-149 | `server:scim/directory-managed.test.ts` 10 pass; `server:scim/groups.test.ts` 12 pass; `server:scim/mapping.test.ts` 21 pass; `server:billing-stage/matrix.test.ts` 19 pass |
| T12ES14 | stands (test) |  | `server:isolation/sso.test.ts` 14 pass |
| T12ES16 | stands (run) | `scim/discovery.ts` 61-149 | `server:scim/harden.test.ts` 16 pass; `server:scim/protocol.test.ts` 27 pass; `server:sso/harden.test.ts` 22 pass |
| T12ES17 | stands (test, in part) |  | `server:sso/integration.test.ts` 12 pass; `server:adapters/fake-inbox.test.ts` not run |
| merge of main, 22 December | not judged | Note: the merge commit `5dfd6c665` is not in this checkout |  |
| plan review | skipped (a plan) |  |  |

**T19A**

| Step | Verdict | Read | Existing tests run now |
|---|---|---|---|
| T19AS02 | stands (run) | `script-sdk/runtime/core.mjs` 1-60, 250-315 (the natives are taken before any script code; the address checked is the address of the request sent; redirects refused; calls counted) | `script-sdk:runtime.test.ts` 34 pass; `script-sdk:entries.test.ts` 13 pass |
| T19AS06 | stands (run) | `script-sandbox/src/local.ts` 40-46, 150-230 (permission flag, read of the one folder, empty environment, kill on time and on output) | `script-sandbox:local.test.ts` 16 pass |
| T19AS08 | stands (run) | `tools/script-sandbox/cloudflare/outbound.mjs` (whole), `dispatch.mjs` 1-100 (300 s both ways, `crypto.subtle.verify`) | `tools:dispatch.test.ts` 39 pass; `tools:outbound.test.ts` 33 pass; `tools:signature.test.ts` 13 pass |
| T19AS10 | stands (run) | `db/migrations/platform/1901_script_api.sql` (definer functions, pinned search path, revoked from public, the tenant id is a parameter as in every `platform_api` function) | `db:platform-api-scripts.test.ts` 9 pass |
| T19AS07 | stands (test) |  | `script-sandbox:cloudflare.test.ts` 74 pass |
| T19AS09 | stands (run) | `db/migrations/tenant/1910_script_invocations.sql` (key starts with `tenant_id`, `tenant_fn.protect`) | `db:script-tables.test.ts` 42 pass |
| T19AS11 | stands (run) | `script-sdk/runtime/worker.mjs` was not read; `core.mjs` as above | `script-sdk:runtime.test.ts` 34 pass |

**T08E**

| Step | Verdict | Read | Existing tests run now |
|---|---|---|---|
| T08ES01 | stands | `db/migrations/tenant/0820` to `0824`: 9 tables, each with `tenant_id` first in its key and `tenant_fn.protect` |  |
| T08ES03 the step job | stands (test) |  | `server:workflows/harden.test.ts` 9 pass |
| T08ES04 record steps | stands (skimmed) | `workflows/steps/createRecord.ts:96`, `updateRecord.ts:75`: both write through the principal's own store; the rest of the two steps was not read |  |
| T08ES05 record triggers | stands (run) | `workflows/triggers.ts:260` reads history through the principal's store | `server:workflows/trigger-reads.test.ts` 13 pass |
| T08ES06 wait, notify, email | stands (skimmed) | `workflows/steps/notify.ts` 1-40, `email.ts` 1-36: a notification is drawn later for each recipient with their own rights; a mail is rendered as the principal, whom the publish check judged; the rest was not read |  |
| T08ES08 connector steps | not judged |  |  |
| T08ES09 schedules | not judged |  |  |
| T08ES10 incoming calls | stands (run) | `workflows/hook-signature.ts` 14-80 (`timingSafeEqual`, 300 s) | `server:workflows/hooks.test.ts` 14 pass |
| T08ES20 hook procedures | not judged |  |  |
| T08ES21 integrate | stands (test) |  | `server:workflows/permissions.test.ts` 30 pass; `server:procedures/workflows.test.ts` 14 pass |
| T08ES13 retention | not judged |  |  |
| T08ES14 leak, latency, whole flow | stands (test) |  | `server:workflows/leak.test.ts` 1 pass |
| T08ES15 harden | stands (test) |  | `server:workflows/harden.test.ts` 9 pass |
| T08ES18b template upgrades | stands (test) |  | `server-admin:upgrades/upgrade-check.test.ts` 16 pass |
| plan review | skipped (a plan) |  |  |
| (judged in part 1) S02, S07, S19, S11, S18 | stands (run) | as in section 1 | `server:workflows/principal.test.ts` 5 pass; `server:workflows/approvals.test.ts` 11 pass; `server:procedures/approvals.test.ts` 11 pass; `server:workflows/button-start.test.ts` 14 pass; `server:workflows/trigger-reads.test.ts` 13 pass; `server:workflows/publish-check.test.ts` 43 pass |

**T12F**

| Step | Verdict | Read | Existing tests run now |
|---|---|---|---|
| T12FS02 address and ranges | stands (run) | `network.ts` (whole), `middleware/client-ip.ts` (whole): an access decision takes only the entry the configured proxies wrote, never `x-real-ip`, never a cut value; an IPv4-mapped address is its IPv4 address | `server:network/ranges.test.ts` 102 pass |
| T12FS03 the check on requests | stands (run) | `middleware/network.ts` (whole) | `server:network/check.test.ts` 26 pass |
| T12FS04 sessions, hand-off | stands (test) |  | `server:network/sessions.test.ts` 12 pass |
| (judged in part 1) T12FS05 | stands (run) | as in section 1 | `server:network/procedures.test.ts` 8 pass |
| T12FS06 hardening | not judged |  |  |
| plan review | skipped (a plan) |  |  |

**T12C**

| Step | Verdict | Read | Existing tests run now |
|---|---|---|---|
| T12CS14a | stands | `permissions/package.json` exports, `permissions/src/contract.ts` (143 lines, types only: nothing of the server is reachable through it) |  |
| merge of main, `condition.ts` | stands (run) | `records/src/store/condition.ts` 82-241: a malformed `via` never allows; a rule with `via` and no `when` admits through its branches only; a branch needs its target readable under the same policy; every id is a parameter | `permissions:policy-via.test.ts` 23 pass |
| CI repair 575dc639, `in` lists | stands | `records/src/sql/compile.ts` 86-126: `= any(array)` over the same parameters in the same order, null entries dropped first, `is true` kept |  |

**T12D**

| Step | Verdict | Read | Existing tests run now |
|---|---|---|---|
| T12DS03a role shape, `access.rules` gate | stands (in part) | `server/src/config-edit-rules.ts` (whole, the feature rule); the shape schema of a role was not read |  |
| T12DS03c resolved export answer | stands | `config/src/resolve.ts` 86-154: a rule is sent as opaque when its condition reads a hidden field, has `via` or names a role variable |  |
| T12DS07a delegation matrix | stands (test) |  | `permissions:matrix/delegation.test.ts` 3721 pass |
| T12DS07b tags and actions matrices | stands (test) |  | `permissions:matrix/tags.test.ts` 898 pass; `permissions:matrix/actions.test.ts` 1956 pass |
| T12DS10 repairs while integrating | not judged | Note: no code is named |  |
| role, unit and group clearing | not judged |  | `server:procedures/org-removed-member.test.ts` not run |
| plan review | skipped (a plan) |  |  |
| (judged in part 1) S08, S05, S06 | stands | `access-explain.ts` now read for about half of its 763 lines | `server:procedures/access-explain.test.ts` not run; `server:procedures/members-delegation.test.ts` not run; `server:procedures/publish-delegation.test.ts` not run |

**T07D**

| Step | Verdict | Read | Existing tests run now |
|---|---|---|---|
| T07DS08 reconcile, recalc | **finding F2c** | `server/src/jobs/formula-reconcile.ts` 1-60 (a field that lost its formula keeps its stored values) |  |
| T07DS10a job values | not judged |  |  |
| T07DS10b recompute | not judged |  |  |
| T07DS15 final pass, `config.resolved` | stands (in part) | `config/src/resolve.ts` 86-171 only Note: the matrix was searched, not run; it has no case for a default over a hidden field or for `unique` (F2a, F2d) | `permissions:matrix/part-07d.test.ts` not run; `server:procedures/number-pattern-access.test.ts` not run |

**TSET**

| Step | Verdict | Read | Existing tests run now |
|---|---|---|---|
| TSETS03 tables and functions | stands | `db/migrations/tenant/3790_module_settings.sql`, `platform/3791_module_setting_presets.sql` | `db:module-settings-tables.test.ts` not run |
| TSETS08 hardening | not judged |  | `server:procedures/settings-module.test.ts` not run |
| TSETS09 whole track | not judged |  | `server-admin:settings-presets/setting-presets.test.ts` not run |
| plan review | skipped (a plan) |  |  |

**T08C**

| Step | Verdict | Read | Existing tests run now |
|---|---|---|---|
| T08CS09 hardening | stands (test) |  | `server:workflows/publish-check.test.ts` 43 pass |

**T08D**

| Step | Verdict | Read | Existing tests run now |
|---|---|---|---|
| plan review | skipped (a plan) |  |  |

### 5.4 The existing tests that were run

62 existing test files were run in this part, one at a time under the lock: 62 green,
0 failing, 7895 test cases in all. Each is named in the tables above with its count.

Not run, though queued: 11 files. The shared lock was held twice by a full verify of a
repair branch (40 minutes the first time, still held when this was written) and by other reviewers;
two of the queues were stopped by the two-hour limit of a background run and started again from
where they stopped; the last waiters were stopped by the reviewer, so that the findings above reach
the repair in progress. They are:
- `packages/server/test/scim/protocol.slow.test.ts`
- `packages/server/test/adapters/fake-inbox.test.ts`
- `packages/server/test/procedures/access-explain.test.ts`
- `packages/server/test/procedures/members-delegation.test.ts`
- `packages/server/test/procedures/publish-delegation.test.ts`
- `packages/server/test/procedures/org-removed-member.test.ts`
- `packages/permissions/test/matrix/part-07d.test.ts`
- `packages/server/test/procedures/number-pattern-access.test.ts`
- `packages/server/test/procedures/settings-module.test.ts`
- `packages/db/test/module-settings-tables.test.ts`
- `packages/server-admin/test/settings-presets/setting-presets.test.ts`

The matrix `part-07d.test.ts` was searched, not run: its one default case is "a default applies to
a field the creator may not write" (line 602, a default over a visible field), and it has no case
with `unique`. So it does not cover F2a or F2d; other test files were not searched for such a case.

### 5.5 Suspicions, not proven (changes to section 3)

- **S2 is now the proven finding F2d.** The first probe answered 200 because the keys of a unique
  field are built by a job that the probe did not run.
- **S4 (new).** A page editor from whom a field is hidden can put a button on a page whose action is
  `updateRecord` with `values: { <a field they see>: { field: <the hidden field> } }`
  (`contract.ts` 198-207). The action runs in the browser of whoever clicks, with their rights; a
  person who sees the field and clicks copies it into the visible one. Nothing on the server judges
  the action against the publisher. It needs a person to click, and it happens in the browser, so no
  server run shows it. Not proven.
- **S5 (new).** The number pattern of row 5 has the same lapse as F2c: numbers given while the
  pattern was dated by a hidden date keep that date's year, month or day after the editor takes
  `dateFieldId` away. Read, not run; the repair of F2c covers it.
- S1 and S3 stand as written.

### 5.6 Still not looked at

- The lines marked "not judged" in 5.3 and every test file listed as not run in 5.4.
- T12E: the source was not read again (the earlier second look on Fable read it); only
  `sso/identity.ts` 1-16, `scim/discovery.ts` and the metas were read here. The merge commit
  `5dfd6c665` is not in this checkout.
- The test files themselves were run, not read: an assertion that was weakened to pass would not
  have been seen.
- T19A `worker.mjs` and `node.mjs`, most of `compile.ts` and `cloudflare.ts`.
- T08E: the wait step, connector steps, schedules, the hook procedures, retention.
- Every browser suite; the screens of the builder (what the formula editor offers was judged only
  through `formulas.check`).

### 5.7 Counts after both parts

- Owed lines in these tracks: 106.
- Part 1: 34 stand, 4 carry a finding, 2 known or done before, 66 not judged.
- Part 2, of those 66: 47 stand (15 read and test green, 21 by the test alone,
  2 with only part of their tests run so far, 9 by reading), 1 carries a finding
  (T07DS08, F2c), 6 are plan reviews and were skipped as ordered, 12 are still not judged.
- Proven findings in all: 5 (F1 medium, F2a high, F2b medium, F2c high, F2d medium). Suspicions not
  proven: 4 (S1, S3, S4, S5).
