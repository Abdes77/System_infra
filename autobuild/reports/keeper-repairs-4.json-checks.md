# JSON columns of schema platform without a type check (order 344)

Read-only research, 24 December 2026, on `claude/keeper-repairs-4-c` (ddad960c7). No source file changed.
Paths: `sa/` = `packages/server-admin/src/`, `srv/` = `packages/server/src/`, `db/` = `packages/db/src/`, `contract-admin` = `packages/api-contract-admin/src/contract.ts`.

> After the merge of main b069e2035 (pull request 213): the cause of points 2 and 3 below is repaired there. Every connection takes `JSON_TYPES` (`packages/db/src/json-types.ts`), `pnpm check` holds it (`json-types`), and the readers of both columns take an old string row too. What is left is the repair of the rows and then the checks. The text below is as it was written before.

## 1. In short

1. Of the 39 columns, 35 should get a check: 22 "object", 7 "array", 4 "NULL or object", 2 "NULL or array". One must get none (`module_setting_presets.value`). Three should wait until a writer fixes the shape (`experiments.forecast`, `script_operations.result`, `script_versions.refused_detail`).
2. **The cause is not repaired** here or on `origin/main` (fe0b917db): `poolOf` (`db/platform-api.ts:131-141`) and `connect` (`db/migrate.ts:119-122`) still open `postgres(...)` without json types. The repair is on the unmerged branch `origin/claude/keeper-repairs-1b-c`.
3. **Two live faults, by reading:** `plans.description` (`sa/procedures/plans.ts:204`) and `trial_offers.limits` (`sa/procedures/trials.ts:219-223` and `:232`) store a JSON string at each staff save that gives the value. The first makes the customer's plan list fail; the second silently drops the trial's limits.
4. The others that matter most: `tenant_overrides.limits` and `.features`, `isolation_checks.databases`, `rollouts.selector`, `tenant_operations.cursor` and `.result`, `template_versions.doc`. Their writers cast correctly today.
5. Order of work: merge and deploy the cause repair, repair the rows, then add the checks. A check added first turns the two silent writes into failed staff saves.

## 2. The 39 columns

How to read it:

- "NN" = not null. "Right cast" = `$n::text::jsonb`, or `$n::jsonb` through `storeConn` (`sa/config/store-conn.ts`), which rewrites it. Both store the right type.
- "String" = a JSON string that holds the JSON text. "Array" = an array where an object belongs.
- LOUD = an error somebody sees. SILENT = a wrong answer and no error. TOLERATED = the reader parses the string and answers correctly.
- Nullable and default come from the catalogue (SELECT). Writers, readers and effects come from reading, except where section 5 lists a SELECT.
- "Output check" = the answer's schema in the contract refuses the value, so the caller gets a server error.

| # | Column | Null, default | Writers | Readers | Shape | A wrong type does | Check | Rank |
|---|---|---|---|---|---|---|---|---|
| 1 | alerts.params | NN `{}` | `sa/fleet/alerts.ts:354` (right cast) | `sa/fleet/alerts.ts:322`; text in `sa/fleet/text.ts:38-57` | object | String TOLERATED. Array SILENT: the alert text has empty places | object | low |
| 2 | archive_runs.cursor | NN `{}` | `sa/lifecycle/archive.ts:340, 465, 487`; `db/archive-drop.ts:101, 105, 121, 240` (literals) | `sa/lifecycle/archive.ts:235-238`; `db/archive-drop.ts:89` (`cursor ? 'dropping'`) | object | SILENT: the copy starts again at the first tenant, and an open upload is forgotten. The mark "dropping" is not seen, so a drop that was already committed ends as `failed` | object | medium |
| 3 | archive_runs.expected | NN `{}` | `sa/lifecycle/archive.ts:340, 466, 488` (`expected \|\| ...`); `db/archive-drop.ts:240` | `db/archive-drop.ts:110-121`; `tools/rehearse/upgrade.mjs:1537, 1683` | object | LOUD in `pnpm db:parts`: an error, or `unexpected_rows` for an empty array. Nothing is dropped, because `db/dated-parts.ts:581-690` checks and counts again | object | medium |
| 4 | change_set_runs.issues | NULL, none | `sa/config/change-sets.ts:405` (storeConn; null becomes SQL NULL) | `sa/config/change-sets.ts:185` | NULL or array | String TOLERATED | NULL or array | low |
| 5 | deletion_certificates.retained | NN, none | `sa/lifecycle/delete.ts:731` (right cast) | `sa/lifecycle/delete.ts:587`; `sa/procedures/lifecycle.ts:400` | array | SILENT when a deletion resumes: 0 retained files in its result. LOUD on the certificate page (output check, `contract-admin:1671`) | array | medium |
| 6 | deletion_certificates.rows | NN, none | `sa/lifecycle/delete.ts:730` (right cast) | `sa/lifecycle/delete.ts:585`; `sa/procedures/lifecycle.ts:398`; `tools/perf/lifecycle-run.ts:273` | object | SILENT when a deletion resumes: the row total is a text of single characters. LOUD on the certificate page (output check, `contract-admin:1668`) | object | medium |
| 7 | deletion_certificates.stripe | NN `{}` | `sa/lifecycle/delete.ts:731` (right cast) | `sa/procedures/lifecycle.ts:401` | object | LOUD on the certificate page (output check, `contract-admin:1674`) | object | low |
| 8 | email_domains.records | NN `[]` | `platform_api.email_domain_set`, called at `db/platform-api.ts:878-879` (right cast) by `srv/email/daily.ts:137, 158` and `srv/email/domains.ts:252, 366`; `email_domain_add` uses the default | `platform_api.email_domains_of` and `email_domains_due`, `db/platform-api.ts:306`, `srv/email/domains.ts:125-139, 155` | array | String SILENT: the customer sees no DNS records to set, so the domain is never verified. Object LOUD: "not iterable" | array | medium |
| 9 | experiments.forecast | NULL, none | `srv/experiments/row.ts:126` (right cast) through `sa/experiments/store.ts:63, 137`; `srv/experiments/moves.ts:238` writes only null; `tools/kpi/experiments-child.ts:488` | `srv/experiments/row.ts` (testRowOf), passed on as `z.unknown()` (`contract-admin:2098`) | not decided | No reader looks inside it | wait | low |
| 10 | isolation_checks.databases | NN, none | `sa/fleet/isolation.ts:131` (right cast) | `sa/fleet/alert-rules.ts:209-213`; `sa/procedures/fleet.ts:199`; `tools/perf/fleet-tick-run.ts:157` | array | **SILENT**: the alert rule skips the newest check and uses the older one. A new isolation defect opens no critical alert. The staff page parses the string and looks right | array | **high** |
| 11 | knowledge_playbooks.brief | NN `{}` | `sa/playbooks/store.ts:147` (right cast) | `sa/playbooks/runner.ts:72`, `sa/playbooks/generate.ts:159-171, 372` | object | LOUD: `brief.segment` is undefined, so generation fails with a TypeError. An empty `{}` does the same, and a check does not catch that | object | low |
| 12 | knowledge_playbooks.document | NULL, none | `sa/playbooks/store.ts:175, 338` (right cast) | `sa/playbooks/store.ts:222`; `sa/procedures/playbooks.ts:81-98`; `platform_api.knowledge_playbook_published`, `db/platform-api.ts:1051`, `srv/knowledge/playbooks.ts:107-110` | NULL or object | LOUD at publishing (`playbook_invalid_document`). SILENT in a workspace if a published row is wrong: the placeholder is used. JSON null passes the present "not null" check | NULL or object | medium |
| 13 | knowledge_playbooks.sources | NN `[]` | `sa/playbooks/store.ts:175, 338` (right cast) | `sa/playbooks/store.ts:191, 460`; `sa/procedures/playbooks.ts:97` | array | SILENT: the list of sources is empty, and the next edit stores it empty | array | low |
| 14 | module_setting_presets.value | NN, none | `sa/procedures/setting-presets.ts:129` (right cast) | `sa/procedures/setting-presets.ts:76, 94`; `platform_api.module_setting_presets_of`, `db/platform-api.ts:1035`, `srv/settings-module/resolver.ts:137` | any JSON | The resolver validates again. A bad row is skipped with a `console.warn`, and the default applies | **none** | low |
| 15 | plans.description | NN `{}` | `sa/procedures/plans.ts:204` (**`$3::jsonb`: a string today**) | `sa/procedures/plans.ts:54-57, 85` (parses it); `platform_api.plans_public`, `db/platform-api.ts:457`, `srv/procedures/billing.ts:139` | object | **LOUD for the customer**: `billing.plans` fails its output check (`packages/api-contract/src/contract/billing.ts:68`). Staff see nothing wrong | object | **high, live** |
| 16 | rollout_targets.issues | NULL, none | `sa/fleet/rollouts/plan.ts:510` (jsonb_to_recordset; null becomes SQL NULL) | `sa/procedures/rollouts.ts:240, 289, 290` | NULL or array | String TOLERATED | NULL or array | low |
| 17 | rollout_targets.summary | NULL, none | same statement | same lines | NULL or object | String TOLERATED | NULL or object | low |
| 18 | rollouts.cursor | NN `{}` | `sa/fleet/rollouts/plan.ts:497-503`; `waves.ts:342, 361, 373`; `control.ts:94, 150-154, 281`; `tick.ts:133, 158` (same folder) | `plan.ts:585`; `waves.ts:77, 96`; `control.ts:139`; `tick.ts:171`; `sa/procedures/rollouts.ts:207` | object | LOUD at every tick: `jsonb_set` refuses a string and an array. The rollout stands still; start and resume fail too | object | medium |
| 19 | rollouts.selector | NN `{}` | `sa/fleet/rollouts/plan.ts:307` (right cast) | `sa/fleet/rollouts/plan.ts:143, 154, 589-600` | object | String encoded once: TOLERATED. **Array, or a string encoded twice: SILENT.** Every filter is empty, so the rollout is planned for all tenants, the excluded ones too | object | **high** |
| 20 | script_operations.cursor | NN `{}` | not found | not found (only `db/schema/platform.ts:467`) | object by default | nothing yet | object | low |
| 21 | script_operations.payload | NN `{}` | not found | not found (`db/schema/platform.ts:466`) | object by default | nothing yet | object | low |
| 22 | script_operations.result | NULL, none | not found | not found (`db/schema/platform.ts:468`) | not decided | nothing yet | wait | low |
| 23 | script_versions.connections | NN `[]` | not found | `platform_api.script_run_target` (`db/platform-api.ts:998-999`); `platform_api.scripts_of_tenant`. No caller of either found outside `packages/db` | array | SILENT: `scripts_of_tenant` answers "no outside hosts". Will decide outside access once scripts are built | array | medium |
| 24 | script_versions.diagnostics | NN `[]` | not found | not found | array (`docs/design/part-19.md:703`) | nothing yet | array | low |
| 25 | script_versions.limits | NN `{}` | not found | `platform_api.script_run_target`, passed on as it is | object | SILENT later: no limit key would be found | object | medium |
| 26 | script_versions.refused_detail | NULL, none | not found | not found | not decided (the design says "issues", `part-19.md:249`) | nothing yet | wait | low |
| 27 | staff_audit.detail | NULL, none | `sa/audit.ts:130` (right cast); `sa/config/template-store.ts:87` (storeConn); `tools/staff/owner.mjs:212` | `sa/experiments/staff-read.ts:24` (`detail->>'day'`); no other reader found | NULL or object | SILENT: one more audit row for each look at a test | NULL or object | low |
| 28 | template_versions.doc | NN, none | `sa/config/template-store.ts:243, 250` (storeConn), also used by `tools/seed/templates.mjs` | `sa/config/template-store.ts:52, 122, 125`; `sa/config/change-sets.ts:356`; `srv/provision.ts:79`; `platform_api.template_version` and `latest_template`, `db/platform-api.ts:358`, `packages/config/src/server/tenant-store.ts:127-130`; `srv/packs/schema.ts:17`; `sa/config/upgrade.ts:71`; `sa/procedures/upgrades.ts:93`; `sa/fleet/rollouts/plan.ts:613` | object | **LOUD, with a wide reach**: `parseConfigDoc` refuses it (`invalid_shape`, `packages/config/src/format/migrate.ts:32`), so the configuration of every workspace on that version fails to load. The staff store and provisioning parse a string, so staff do not see it | object | **high** |
| 29 | tenant_health.pins | NN `[]` | `sa/fleet/health.ts:114-126` (right cast); `tools/perf/fleet-seed.ts:327` | `sa/fleet/rollouts/plan.ts:487`; `sa/fleet/health.ts:324, 353`; `tools/perf/rollout-run.ts:205` | array | SILENT: the tenant is left out of a rollout until the next health pass writes the row again | array | medium |
| 30 | tenant_operations.cursor | NN `{}` | `sa/lifecycle/tick.ts:326` (right cast); `sa/lifecycle/export.ts:624` (`cursor - 'after'`) | `sa/lifecycle/delete.ts:326, 491, 799`; `sa/lifecycle/export.ts:237, 380, 619` | object | **SILENT**: a deletion starts again at `check` and forgets the retained files and purge counts, so its certificate can list too few. An export forgets its database branch; its cleanup then fails ("cannot delete from scalar"), so files and the branch stay | object | **high** |
| 31 | tenant_operations.progress | NN `{}` | `sa/lifecycle/tick.ts:326` (right cast); `delete.ts:770`; `sa/lifecycle/notice.ts:124-128` (`progress \|\| ...`) | `sa/lifecycle/delete.ts:459`; `sa/lifecycle/notice.ts:111`; `sa/procedures/delete.ts:92-99`; staff list (`contract-admin:1624`) | object | SILENT: an automatic deletion without a billing user waits for ever (the safe side). LOUD in the staff list (output check) | object | medium |
| 32 | tenant_operations.result | NULL, none | `sa/lifecycle/tick.ts:376` (right cast); `delete.ts:770`; `sa/lifecycle/export.ts:695` (`result \|\| ...`) | `sa/lifecycle/export.ts:676-692`; `sa/procedures/lifecycle.ts:272-285`; staff list (`contract-admin:1625`) | NULL or object | **SILENT**: the expiry job finds no key, so the export file with all data of a tenant is never removed, and the row is picked again at each run. The download link answers `export_expired` | NULL or object | **high** |
| 33 | tenant_overrides.features | NN `{}` | `sa/procedures/overrides.ts:278-280` (jsonb functions, no cast at risk); literals in `tools/seed/index.mjs:422-492`, `db/testing.ts:106` and test tools | `platform_api.tenant_runtime`; `sa/procedures/overrides.ts:61-64, 134` | object | **LOUD**: `jsonb_each` fails, so every request of that workspace fails | object | **high** |
| 34 | tenant_overrides.limits | NN `{}` | `sa/procedures/overrides.ts:298-300` (jsonb functions); `tools/kpi/limits-child.ts:78`, `experiments-child.ts:662` | `platform_api.tenant_runtime` (`p.limits \|\| o.limits`), `db/platform-api.ts:410`, then `packages/config/src/fair-use.ts:68-112`, `srv/limits/quota.ts:81-86`, `srv/email/limits.ts:26-36`, `srv/billing/index.ts:98-106`; `sa/procedures/overrides.ts:154` | object | **SILENT**: the result is an array, so all limits of the plan and of the override are lost. Records, storage and AI tokens have no quota, seats and outside mail no cap. The staff page still shows the right numbers | object | **high** |
| 35 | tenant_restore_runs.options | NN `{}` | `sa/restore/engine.ts:454` (right cast) | `sa/restore/engine.ts:166-171, 183`; `count.ts:664`; `access.ts:64`; `sa/procedures/tenant-restore.ts:166-173` | object | String TOLERATED. Array SILENT, on the safe side: removed access is not given back | object | medium |
| 36 | tenant_restore_runs.phase_cursor | NN `{}` | `sa/restore/engine.ts:710, 1068` (right cast) | `sa/restore/engine.ts:187, 594-604, 833-839, 918, 1020, 1058, 1070`; `stage.ts:199, 240`; `count.ts:269, 676`; `access.ts:127, 170`; `tools/tenant-restore/cli.ts:353` | object | String TOLERATED. Array SILENT: the phase starts again, and the saved access plan and the mark `failing` are lost | object | medium |
| 37 | tenant_restore_runs.report | NN `{}` | `sa/restore/engine.ts:710` (right cast) | `sa/restore/engine.ts:190, 410`; `count.ts:264-267, 655-661`; `sa/procedures/tenant-restore.ts:173` | object | LOUD on the safe side: the real run is refused with `access_review_required`. Array SILENT at `engine.ts:410` before that | object | medium |
| 38 | tenant_restore_runs.source_ref | NN `{}` | `sa/restore/engine.ts:711` (right cast) | `sa/restore/engine.ts:189, 744-757, 773, 1016` | object | String TOLERATED. Array SILENT: a second snapshot is opened and the first is not closed by the run | object | medium |
| 39 | trial_offers.limits | NN, default is an object with 4 limits | `sa/procedures/trials.ts:219-223, 232` (**`::jsonb`: a string today** when staff give limits) | `sa/procedures/trials.ts:66` (parses it); `platform_api.billing_state`, `db/platform-api.ts:444`, `srv/middleware/allowance.ts:44-55`, used by `srv/middleware/runtime.ts:60` and `srv/email/limits.ts` | object | **SILENT**: the string is spread into the keys "0", "1", "2" and so on, so no trial limit applies and the plan's limits stand (outside mail, AI tokens, storage, API rate). Staff see the right numbers | object | **high, live** |

## 3. Where a plain check would be wrong or needs care

- **module_setting_presets.value: no check.** A setting may be a text, a number, true or false. A string is a right value here, so no type check can tell a fault from a good row.
- **experiments.forecast, script_operations.result, script_versions.refused_detail: wait.** No writer fixes the shape yet. The step that builds the writer should add the check.
- **Nullable columns** (change_set_runs.issues, rollout_targets.issues and .summary, tenant_operations.result, knowledge_playbooks.document, staff_audit.detail): SQL NULL must stay allowed. A CHECK passes on NULL by itself; writing `col is null or ...` is clearer and is the habit here (`3300_record_type_moves.sql:45`). JSON null would be refused. I found no writer that stores JSON null in them.
- **staff_audit.detail:** the audit row may share the transaction of the staff change, so a check that fires also stops the change. That is the right side to fail on, but every writer needs a test first.
- **template_versions.doc:** the trigger `template_versions_published_guard` refuses every UPDATE and DELETE of a published row. A wrong published row cannot be mended by a plain `update`. If the count finds one, that needs its own decision.
- **Columns merged with `||`** (archive_runs.expected, tenant_operations.progress and .result, tenant_overrides.features and .limits): a wrong value turns into an array at the next merge. So look for "not an object", not only for "is a string".
- **A check does not see inside.** It does not catch `{}` where keys are needed (`knowledge_playbooks.brief`), nor wrong items in an array.
- **A check does not see function arguments.** `platform_api.email_domain_set` treats a patch that is no object as an empty patch and changes nothing, silently.

## 4. Proposal for a later migration (not written)

**What must hold first**

1. The repair of `poolOf` and `connect` (branch `keeper-repairs-1b-c`) is merged and deployed, and no old server still writes. Otherwise every plan save, and every trial save with limits, fails with 23514 (check violation).
2. The wrong rows are repaired. The plan names migration 5984 for the two live columns. I did not find that file on any branch fetched here; the newest platform migration is `4304`.
3. A `not valid` check still tests every new write. A wrong old row then refuses each later UPDATE, also of another column. So repair the rows before or in the same file.
4. Standby: `standby:migrate` migrates the standby before the primary (`docs/RUNBOOK.md:2605`). By reasoning, not tested: the standby would refuse a wrong row that the primary still sends, and copying would stop. This is one more reason for points 1 and 2.

**Find wrong rows first.** Run this for each of the 35 columns on every platform database:

```sql
select jsonb_typeof(description), count(*) from platform.plans group by 1;
```

Only the expected type may appear, and SQL NULL where it is allowed. Stop and look at anything else by hand.

**Repair**, for a string that holds the JSON text:

```sql
update platform.plans set description = (description #>> '{}')::jsonb
 where jsonb_typeof(description) = 'string';
```

Run it again until no string is left: a value encoded twice needs two passes. A string that is no JSON text raises an error and stops the file. An array made by `||` needs a repair by hand.

**Order**

1. First file: repair, then add all checks as `not valid`. Start with the high ones: trial_offers.limits, plans.description, tenant_overrides (2), isolation_checks.databases, rollouts.selector, tenant_operations.cursor and .result, template_versions.doc. Then the medium and low ones.
2. Second file: `validate constraint` for each. Each file is one transaction with a lock timeout (`db/migrate.ts:408-409`), so a separate file keeps the strong lock short.
3. Add the same checks to `db/schema/platform.ts` where the table is listed there (model: `:782`), and one test per column that a string is refused.

**Models:** `packages/db/migrations/platform/3000_database_registry.sql:26` adds exactly such a check (`databases_provider_ref_check`, `jsonb_typeof(provider_ref) = 'object'`) and is the one to copy. `3300_record_type_moves.sql:45` is the model for "NULL or object". For `not valid` and then `validate`, see `packages/db/migrations/tenant/3612_connector_calls_source_inbox.sql`; that one does both in one file, and no platform file uses `not valid` yet. All of this is additive.

## 5. What was run and what was only read

**Run (SELECT only, local PostgreSQL 16):**

- Catalogue of `erp_e2e` (at migration 4304): 39 json columns of schema platform without a `jsonb_typeof` check, their nullability, defaults, checks and triggers, and the bodies of the SQL functions.
- Types stored in the 39 columns of `erp_e2e`, `erp_test`, `erp_moved_platform` and `erp_multi_platform`: no wrong type found. Most columns there are empty, so this says little about the hosted databases. `erp_dev` and `erp_test_platform` have no such tables. **I did not look at any hosted database.**
- Behaviour with constant values: `object || string` gives an array; `jsonb_each` and `jsonb_set` fail on a string and on an array; `string - 'key'` fails; `string ->> 'key'` is NULL; the repair expression works once per encoding.
- The query of the isolation alert rule with two made-up checks: with the newer one stored as a string, the older clean one is chosen.
- Outside the database, in plain Node: spreading a JSON text gives the keys "0", "1" and so on.

**Only read:** every TypeScript writer and reader, every effect in the table that is not in the list above, both live faults, the output checks, and the repair branch. No server, test, build or migration was run. That `billing.plans` fails at the endpoint is also reported in `.tmp/casts.md`; I did not repeat it.

**Not found or not decided:** a writer for any of the seven script columns; a product caller of `script_run_target` and `scripts_of_tenant`; whether a repeated deletion can write a retained audit file again with fewer rows (`sa/lifecycle/retained.ts` keeps the first registered row, but I did not follow the file itself).
